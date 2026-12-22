// Run in a disposable child. Never load a project build script or Vite config in the kernel.
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const [root, dir, out] = process.argv.slice(2);
const id = path.basename(dir);
const src = path.join(dir, "src");
const appModules = path.join(dir, "node_modules");
const rootModules = path.join(root, "node_modules");
const modules = fs.existsSync(appModules) ? appModules : rootModules;
const nodePaths = [appModules, rootModules].filter((p) => fs.existsSync(p));

async function loadTool(pkgName) {
  for (const modDir of nodePaths) {
    const pkgJson = path.join(modDir, pkgName, "package.json");
    if (!fs.existsSync(pkgJson)) continue;
    try {
      const req = createRequire(path.join(modDir, "_resolve.js"));
      const resolved = req.resolve(pkgName);
      return await import(pathToFileURL(resolved).href);
    } catch {
      // Try next node_modules directory
    }
  }
  return null;
}

const read = (f) => fs.readFileSync(f, "utf8");
const copy = (from, to) =>
  fs.cpSync(from, path.join(out, to), { recursive: true, dereference: false });
const entry = path.join(dir, "index.html");
const simple = !fs.existsSync(entry);
let html = read(simple ? path.join(src, "index.html") : entry);

if (simple) {
  copy(src, ".");
  const esbuild = await loadTool("esbuild");
  if (esbuild) {
    for (const [, js] of html.matchAll(/<script>([\s\S]*?)<\/script>/gi))
      await esbuild.transform(js, { target: "es2022" });
  }
} else if (
  [
    "documents",
    "music-studio",
    "notes",
    "photo-studio",
    "presentation",
    "spreadsheet",
    "vector-studio",
    "whiteboard",
    "pdf",
  ].includes(id)
) {
  // Preserve Vite's module workers, glob imports and asset URLs for these editors.
  const viteMod = await loadTool("vite");
  if (!viteMod) {
    throw new Error(
      `Dependencies for "${id}" are not installed. Run "npm install" inside "${dir}" and try again.`,
    );
  }
  const bundle = viteMod.build;
  const project = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "wandesk-build-")),
  );
  try {
    fs.cpSync(dir, project, {
      recursive: true,
      filter: (f) =>
        !["web", "node_modules"].includes(path.basename(f)) &&
        !path.basename(f).startsWith(".build-"),
    });
    fs.symlinkSync(modules, path.join(project, "node_modules"), "junction");
    const input = ["index", "playground", "mirror"]
      .map((n) => path.join(project, n + ".html"))
      .filter((f) => fs.existsSync(f));
    await bundle({
      root: project,
      configFile: false,
      envFile: false,
      base: "/",
      logLevel: "error",
      css: { postcss: { plugins: [] } },
      resolve: { alias: { "@": path.join(project, "src") } },
      plugins: [
        {
          name: "pdf-worker",
          resolveId(name) {
            if (name === "virtual:pdf-worker-url") return "\0pdf-worker";
          },
          load(name) {
            if (name === "\0pdf-worker") {
              const ref = this.emitFile({
                type: "chunk",
                id: path.join(project, "src/pdf-worker.js"),
                preserveSignature: "strict",
              });
              return "export default import.meta.ROLLUP_FILE_URL_" + ref;
            }
          },
        },
      ],
      worker: { format: "es" },
      build: {
        target: "es2022",
        outDir: out,
        emptyOutDir: false,
        minify: "esbuild",
        rollupOptions: { input },
      },
    });
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
  html = read(path.join(out, "index.html"));
  if (id === "pdf")
    for (const name of ["ocr", "pdfjs"])
      copy(path.join(root, "apps/pdf/web", name), name);
  if (id === "whiteboard") {
    const pdfjsPkg = path.join(modules, "pdfjs-dist/package.json");
    if (fs.existsSync(pdfjsPkg)) {
      copy(
        path.join(modules, "pdfjs-dist/wasm"),
        "assets/pdfjs-" + JSON.parse(read(pdfjsPkg)).version,
      );
    }
  }
} else {
  const esbuild = await loadTool("esbuild");
  if (!esbuild) {
    throw new Error(
      `Dependencies for "${id}" are not installed. Run "npm install" inside "${dir}" and try again.`,
    );
  }
  const tag = html.match(
    /<script type="module" src="\.?\/(src\/[^"]+)"><\/script>/,
  );
  if (!tag) throw Error("Missing module entry");
  if (fs.existsSync(path.join(dir, "public")))
    copy(path.join(dir, "public"), ".");
  await esbuild.build({
    entryPoints: [path.join(dir, tag[1])],
    bundle: true,
    format: "esm",
    target: "es2022",
    jsx: "automatic",
    minify: true,
    alias: { "@": src },
    nodePaths,
    define: {
      "import.meta.env.BASE_URL": '"/"',
      "import.meta.env.PROD": "true",
      "import.meta.env.DEV": "false",
    },
    loader: {
      ".png": "file",
      ".svg": "file",
      ".jpg": "file",
      ".woff2": "file",
    },
    outfile: path.join(out, "app.js"),
  });
  html = html.replace(
    tag[0],
    (fs.existsSync(path.join(out, "app.css"))
      ? '<link rel="stylesheet" href="/app.css">'
      : "") + '<script type="module" src="/app.js"></script>',
  );
}
for (const name of ["locales", "help", "APP.md", "LICENSE", "wandesk.app.json"])
  if (fs.existsSync(path.join(dir, name))) copy(path.join(dir, name), name);
// Preserve prebuilt static assets (e.g. fonts/fixtures/icons/ocr) when packaged app omits duplicate public/.
if (!fs.existsSync(path.join(dir, "public")) && fs.existsSync(path.join(dir, "web"))) {
  const skip = new Set(["assets", "index.html", "app.js", "app.css", "locales", "help", "APP.md", "LICENSE", "wandesk.app.json"]);
  for (const name of fs.readdirSync(path.join(dir, "web"))) {
    if (skip.has(name) || fs.existsSync(path.join(out, name))) continue;
    copy(path.join(dir, "web", name), name);
  }
}
const guard =
  '<script>document.documentElement.dataset.view="app"</script><style>[data-view="home"] #home,#landing,.landing-page,.homepage-only{display:none!important}</style>';
if (!simple)
  html = /<head[^>]*>/i.test(html)
    ? html.replace(/<head[^>]*>/i, "$&" + guard)
    : html.replace(/^(\s*<!doctype[^>]*>)?/i, "$&" + guard);
fs.writeFileSync(path.join(out, "index.html"), html);
