import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { appPath, bundled, writable, fail, safe, root } from "../storage.js";
import { stop } from "./proc.js";

const busy = new Set<string>();
function publish(stage: string, target: string) {
  const backup = target + ".old-" + crypto.randomUUID();
  const exists = fs.existsSync(target);
  if (exists) fs.renameSync(target, backup);
  try {
    fs.renameSync(stage, target);
  } catch (e) {
    if (exists) fs.renameSync(backup, target);
    throw e;
  }
  if (exists)
    void fs.promises
      .rm(backup, { recursive: true, force: true })
      .catch(console.error);
}
function install(id: string, reset = false) {
  const dest = appPath(writable, id);
  if (!reset && fs.existsSync(dest)) return;
  const from = appPath(bundled, id);
  if (!fs.existsSync(safe(from, "app.json"))) fail(404, "No bundled version");
  const stage = fs.mkdtempSync(path.join(writable, ".install-"));
  try {
    fs.cpSync(from, stage, {
      recursive: true,
      filter: (f) => path.basename(f) !== "node_modules",
    });
    if (reset) {
      stop(id);
      publish(stage, dest);
    } else if (!fs.existsSync(dest)) fs.renameSync(stage, dest);
  } finally {
    fs.rmSync(stage, { force: true, recursive: true });
  }
}
export function seed() {
  for (const id of fs.readdirSync(bundled))
    if (/^[a-z0-9][a-z0-9_-]*$/.test(id)) {
      try {
        install(id);
      } catch (e) {
        console.warn("Could not install", id, e);
      }
    }
}
export async function updateApp(id: string, reset = false) {
  if (busy.has(id)) fail(409, "Application is being updated");
  const dir = appPath(writable, id);
  if (reset) {
    install(id, true);
    return { ok: true, path: dir };
  }
  install(id);
  const target = safe(dir, "web");
  const stage = fs.mkdtempSync(path.join(dir, ".build-"));
  busy.add(id);
  const start = Date.now();
  try {
    await promisify(execFile)(
      process.execPath,
      [path.join(import.meta.dirname, "compile.js"), root, dir, stage],
      { timeout: 90000, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } },
    );
    if (!fs.existsSync(safe(stage, "index.html"))) fail(400, "Missing entry");
    publish(stage, target);
    stop(id);
    return { ok: true, path: dir, ms: Date.now() - start };
  } finally {
    busy.delete(id);
    fs.rmSync(stage, { force: true, recursive: true });
  }
}
export function source(
  id: string,
  action: string,
  file = "",
  content?: string,
) {
  const dir = appPath(writable, id);
  if (!fs.existsSync(dir)) fail(404, "Unknown application");
  const f = safe(dir, file);
  if (action === "list") return fs.readdirSync(f);
  if (action === "read") return fs.readFileSync(f, "utf8");
  if (action === "write" && typeof content === "string") {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, content);
    return { ok: true };
  }
  fail(400, "Unknown source action");
}
