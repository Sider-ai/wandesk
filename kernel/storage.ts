import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";
export const root = path.resolve(
  import.meta.dirname,
  path.basename(path.dirname(import.meta.dirname)) === "dist" ? "../.." : "..",
);
export const home = path.resolve(
  process.env.WANDESK_HOME || path.join(os.homedir(), ".wandesk"),
);
export function fail(status: number, message: string, code?: string): never {
  throw Object.assign(Error(message), { status, ...(code ? { code } : {}) });
}
export function directory(p: string) {
  fs.mkdirSync(p, { recursive: true, mode: 0o700 });
  return p;
}
export function safe(base: string, file: string) {
  let p = base;
  for (const part of file.split("/")) {
    if (!part || part === ".") continue;
    if (part === ".." || /[\\:\0]/.test(part) || /[. ]$/.test(part))
      fail(400, "Unsafe path");
    p = path.join(p, part);
    if (fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink())
      fail(403, "Symbolic link");
  }
  return p;
}
export const db = new DatabaseSync(path.join(directory(home), "kernel.sqlite"));
db.exec("PRAGMA journal_mode=WAL");
export class Store {
  constructor(private name: string) {
    db.exec(
      "CREATE TABLE IF NOT EXISTS " +
        name +
        "(id TEXT PRIMARY KEY,value TEXT NOT NULL)",
    );
  }
  get(id: string, fallback: any = null): any {
    const r = db
      .prepare("SELECT value FROM " + this.name + " WHERE id=?")
      .get(id);
    return r ? JSON.parse(String(r.value)) : fallback;
  }
  put(id: string, v: any) {
    db.prepare("INSERT OR REPLACE INTO " + this.name + " VALUES(?,?)").run(
      id,
      JSON.stringify(v),
    );
    return v;
  }
  del(id: string) {
    db.prepare("DELETE FROM " + this.name + " WHERE id=?").run(id);
    return { ok: true };
  }
  entries(prefix = "") {
    return db
      .prepare(
        "SELECT * FROM " + this.name + " WHERE instr(id,?)=1 ORDER BY id",
      )
      .all(prefix)
      .map((r) => ({
        key: String(r.id).slice(prefix.length),
        value: JSON.parse(String(r.value)),
      }));
  }
  all(): any[] {
    return this.entries().map((r) => r.value);
  }
}
export const settings = new Store("settings"),
  flow = new Store("assistant_flow_items"),
  activities = new Store("activities"),
  sessions = new Store("sessions"),
  messages = new Store("messages"),
  schedules = new Store("schedules"),
  kv = new Store("kv");
export const bundled = path.join(root, "apps");
export const writable = directory(safe(home, "apps"));
export function appPath(base: string, id: string) {
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(id) || typeof id !== "string")
    fail(400, "Invalid app id");
  return safe(base, id);
}
export function appDir(id: string) {
  const dest = appPath(writable, id);
  return fs.existsSync(dest) ? dest : appPath(bundled, id);
}
export function apps() {
  const ids = new Set([
    ...fs.readdirSync(bundled),
    ...fs.readdirSync(writable),
  ]);
  return [...ids].flatMap((id) => {
    try {
      const m = JSON.parse(
        fs.readFileSync(safe(appDir(id), "app.json"), "utf8"),
      );
      const label = (v: any, fallback: string) =>
        typeof v === "string"
          ? { en: v }
          : v &&
              typeof v === "object" &&
              Object.values(v).every((x) => typeof x === "string")
            ? v
            : { en: fallback };
      return [
        {
          id,
          name: label(m.name, id),
          sub: label(
            m.sub,
            typeof m.description === "string" ? m.description : "",
          ),
          runtime: "iframe",
          extensions: Array.isArray(m.extensions)
            ? m.extensions.filter((v: any) => typeof v === "string")
            : [],
          category:
            typeof m.category === "string" ? m.category : "productivity",
          iconUrl: "/icons/" + id + ".webp",
          database: !!m.database,
          personal: !!m.personal,
          server: m.server,
        },
      ];
    } catch {
      return [];
    }
  });
}
export function dataDir(id: string) {
  if (!apps().some((a) => a.id === id)) fail(404, "Unknown application");
  return directory(safe(home, "data/" + id));
}
export function keyValue(action: string, b: any) {
  const prefix = JSON.stringify([b.appId || "", b.scope || "default"]) + ":",
    key = prefix + b.key;
  switch (action) {
    case "get":
      return b.keys
        ? { values: b.keys.map((k: string) => kv.get(prefix + k)) }
        : { value: kv.get(key) };
    case "set":
      kv.put(key, b.value);
      return { ok: true };
    case "del":
      return kv.del(key);
    case "flush":
      for (const r of kv.entries(prefix)) kv.del(prefix + r.key);
      return { ok: true };
    case "list": {
      const a = kv
        .entries(prefix)
        .filter((r) => r.key.startsWith(b.prefix || ""));
      if (+b.reverse) a.reverse();
      const i = Number(b.cursor) || 0,
        n = i + (Number(b.limit) || 1000);
      return {
        items: a.slice(i, n).map((r) => (+b.values ? r : r.key)),
        cursor: n < a.length ? String(n) : null,
      };
    }
    case "incr": {
      const d = b.delta ?? 1,
        v = kv.get(key, typeof d === "number" ? 0 : {}),
        s = b.subtract ? -1 : 1;
      if (typeof d === "object")
        for (const k of Object.keys(d)) v[k] = (v[k] || 0) + s * d[k];
      return { value: kv.put(key, typeof d === "number" ? v + s * d : v) };
    }
    default:
      fail(404, "Unknown KV operation");
  }
}
