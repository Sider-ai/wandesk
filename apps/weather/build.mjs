import esbuild from "esbuild";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(here, "wandesk.app.json"), "utf8"));
const dist = path.join(here, "dist");
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(here, "src/main.tsx")],
  bundle: true,
  format: "esm",
  target: ["es2022"],
  jsx: "automatic",
  minify: true,
  legalComments: "none",
  loader: { ".png": "dataurl", ".jpg": "dataurl", ".svg": "dataurl" },
  outfile: path.join(dist, "app.js"),
  logLevel: "warning",
});

fs.writeFileSync(path.join(dist, "index.html"), `<!doctype html>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${manifest.name.en}</title>
<link rel="stylesheet" href="/app.css" />
<div id="root"></div>
<script type="module" src="/app.js"></script>
`);

const size = fs.readdirSync(dist).reduce((n, f) => n + fs.statSync(path.join(dist, f)).size, 0);
console.log(`${manifest.id}: dist/ ${Math.round(size / 1024)} KB`);
