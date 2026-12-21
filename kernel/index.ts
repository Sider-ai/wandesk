import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { WebSocketServer } from "ws";
import { Cron } from "croner";
import { lookup } from "mime-types";
import {
  apps,
  appDir,
  fail,
  root,
  safe,
  settings,
  flow,
  activities,
  keyValue,
  schedules,
} from "./storage.js";
import { fileOp } from "./files.js";
import { database } from "./apps/database.js";
import { seed, updateApp } from "./apps/source.js";
import * as proc from "./apps/proc.js";
import { service, chat, activity, infer } from "./ai/model.js";
import { vision } from "./ai/vision.js";
import { connect, broadcast, sessionRoute } from "./ai/sessions.js";
seed();
const user = { id: "local", name: "Local", email: "local@localhost" };
const ui = path.join(root, "dist/ui");
const latest = (a: any, b: any) => b.created_at - a.created_at;
function me() {
  const hosted_apps = apps().map(({ server, ...app }) => app);
  const installed_apps = [
    "assistant",
    "settings",
    "task-manager",
    "store",
    "files",
    ...hosted_apps.map((a) => a.id),
  ].filter((id) => !settings.get("hidden:" + id));
  return {
    user,
    platform: "http://127.0.0.1:" + (server.address() as any).port,
    installed_apps,
    hosted_apps,
    miniapps: [],
    granted_apps: installed_apps,
    direct_uploads: true,
    recent: settings.get("recent", []),
    icon_orders: settings.get("order", { desktop: [], mobile: [] }),
  };
}
const jobs = new Map<string, Cron>();
function schedule(s: any) {
  jobs.get(s.id)?.stop();
  jobs.delete(s.id);
  if (!s.enabled) return;
  const job = new Cron(
    s.cron || new Date(s.run_at),
    { timezone: s.timezone },
    () => {
      void executeJob(s).catch(console.error);
    },
  );
  jobs.set(s.id, job);
}
function executeJob(s: any) {
  return activity(
    s.app_id || "assistant",
    s.title || s.prompt,
    async () => (await infer(s.prompt)).text,
    "schedule",
  );
}
for (const s of schedules.all())
  try {
    schedule(s);
  } catch (e) {
    console.error(e);
  }
async function api(
  url: URL,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  b: any,
  raw: Buffer,
  kernel: string,
) {
  const method = req.method!,
    get = method === "GET",
    del = method === "DELETE",
    p = url.pathname;
  const [, , area, route, id, op] = p.split("/");
  if (p === "/api/health") return { ok: true };
  if (p === "/api/me") return { ...user, installed_apps: me().installed_apps };
  if (area === "syscall") {
    const app = proc.identify(
      req.headers.authorization?.replace(/^Bearer /, "") ||
        String(req.headers["x-wandesk-app-token"] || ""),
    );
    if (route === "ai") return chat(b, app);
    if (route === "notify" || route === "notification")
      broadcast({
        type: "notification",
        app_id: app,
        text: b.text || b.message,
      });
    else if (route !== "activity") fail(404, "Unknown syscall");
    return activity(
      app,
      b.title || route,
      async () => b.text || b.message || "",
      "service",
    );
  }
  if (area !== "desktop") fail(404, "Not found");
  switch (route) {
    case "me":
      return me();
    case "workspace": {
      const key = "layout:" + (b.form || "desktop");
      if (get) return { ...me(), workspace: settings.get(key) };
      settings.put(key, b);
      return { ok: true };
    }
    case "icon-order": {
      const order = settings.get("order", { desktop: [], mobile: [] });
      if (!get) {
        order[b.form] = b.app_ids;
        settings.put("order", order);
      }
      return { ok: true, icon_orders: order };
    }
    case "recent": {
      let recent = settings.get("recent", []);
      if (!get)
        recent = settings.put(
          "recent",
          [
            { ...fileOp("stat", b), ...b, opened_at: Date.now() },
            ...recent.filter((r: any) => r.path !== b.path),
          ].slice(0, 100),
        );
      return { recent };
    }
    case "store":
      if (["install", "uninstall"].includes(id))
        settings.put("hidden:" + b.app_id, id === "uninstall");
      return { ...me(), apps: me().hosted_apps };
    case "kv":
      return keyValue(id, b);
    case "fs": {
      const v = fileOp(
        p.slice("/api/desktop/fs/".length),
        {
          ...b,
          expectedId: req.headers["x-file-id"] || b.expectedId,
          baseRevision: req.headers["x-file-revision"] || b.baseRevision,
        },
        Buffer.from(raw),
        method,
      );
      if (v.bytes) {
        res.writeHead(200, {
          "content-type": v.mime,
          "x-file-id": v.id,
          "x-file-revision": v.revision,
          "content-disposition": "attachment",
          "content-security-policy": "sandbox",
        });
        res.end(v.bytes);
        return;
      }
      return v;
    }
    case "apps": {
      if (op === "reset" || op === "rebuild") {
        if (method !== "POST") fail(405, "POST required");
        const result = await updateApp(id, op === "reset");
        broadcast({ type: "app_updated", app_id: id });
        return result;
      }
      const a = apps().find((a) => a.id === id);
      if (!a) fail(404, "Unknown app");
      if (op === "db") return database(id, b);
      if (op === "logs") return proc.status(id);
      if (op === "restart" && a.server) {
        proc.stop(id);
        await proc.ensure(id, a.server, kernel);
        return proc.status(id);
      }
      if (op === "fetch") {
        const u = new URL(b.url);
        if (
          !/^https?:$/.test(u.protocol) ||
          /localhost$|^127\.|^0\.|^\[|^169\.254\.|^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./i.test(
            u.hostname,
          )
        )
          fail(403, "Public URLs only");
        const r = await fetch(u, {
          method: b.method,
          body: b.body,
          headers: b.headers,
          redirect: "error",
          signal: AbortSignal.timeout(30000),
        });
        res.setHeader(
          "x-wandesk-response",
          encodeURIComponent(
            JSON.stringify({
              status: r.status,
              statusText: r.statusText,
              headers: Object.fromEntries(r.headers),
              url: r.url,
              redirected: r.redirected,
            }),
          ),
        );
        res.end(Buffer.from(await r.arrayBuffer()));
        return;
      }
      break;
    }
    case "services":
      if (id === "llm") return service(method, b, op === "test");
      break;
    case "sessions":
      return sessionRoute(id, op, b, method);
    case "ai":
      return chat(b, b.app_id);
    case "assistant":
      if (!get) settings.put("instructions", del ? "" : b.content);
      return {
        content: settings.get("instructions", ""),
        default_content: "",
        updated_at: null,
      };
    case "vision-operator":
      return vision(b);
    case "assistant-flow": {
      if (del) {
        for (const r of flow.all()) if (!id || r.id === id) flow.del(r.id);
        return { ok: true };
      }
      if (get)
        return id
          ? { item: flow.get(id) }
          : {
              items: flow
                .all()
                .sort(latest)
                .slice(0, +b.limit || 60),
            };
      const old = id
        ? flow.get(id)
        : {
            id: crypto.randomUUID(),
            task: String(b.task || "").slice(0, 2000),
            model: b.model || "",
            state: "running",
            apps: [],
            steps: [],
            reply: "",
            step_count: 0,
            credits: 0,
            seconds: 0,
            created_at: Date.now(),
          };
      if (!old || !old.task) fail(400, "Unknown or empty task");
      if (id)
        for (const k of [
          "state",
          "reply",
          "apps",
          "steps",
          "step_count",
          "seconds",
        ])
          if (k in b) old[k] = b[k];
      return { item: flow.put(old.id, old) };
    }
    case "tasks": {
      if (del) {
        for (const r of activities.all())
          if (id ? r.id === id : r.status !== "running") activities.del(r.id);
        return { ok: true };
      }
      if (id) return { task: activities.get(id) };
      const tasks = activities
        .all()
        .sort(latest)
        .filter((t) => !b.app_id || t.app_id === b.app_id);
      const count = (s: string) => tasks.filter((t) => t.status === s).length;
      return {
        tasks: tasks
          .filter((t) => !b.status || b.status === t.status)
          .slice(0, +b.limit || 200),
        summary: {
          total: tasks.length,
          running: count("running"),
          completed: count("completed"),
          failed: count("failed"),
          total_credits: 0,
        },
      };
    }
    case "schedule": {
      if (del) {
        jobs.get(id)?.stop();
        return schedules.del(id);
      }
      if (get)
        return id
          ? { schedule: schedules.get(id) }
          : { schedules: schedules.all() };
      if (op === "run") return executeJob(schedules.get(id));
      const s = {
        enabled: true,
        ...schedules.get(id || ""),
        ...b,
        id: id || crypto.randomUUID(),
      };
      schedule(s);
      return { schedule: schedules.put(s.id, s) };
    }
  }
  fail(404, "Unknown route");
}
function serve(
  base: string,
  file: string,
  res: http.ServerResponse,
  inject = false,
) {
  const f = safe(base, file || "index.html");
  if (!fs.statSync(f, { throwIfNoEntry: false })?.isFile())
    fail(404, "Asset not found");
  res.setHeader("content-type", lookup(f) || "application/octet-stream");
  if (inject) res.setHeader("cache-control", "no-store");
  if (inject && f.endsWith(".html")) {
    const html = fs.readFileSync(f, "utf8");
    res.end(
      html.includes("wandesk-sdk.js")
        ? html
        : html.replace(
            /^(\s*<!doctype[^>]*>)?/i,
            '$&<script src="/apps/wandesk-sdk.js"></script>',
          ),
    );
    return;
  }
  fs.createReadStream(f)
    .on("error", () => res.destroy())
    .pipe(res);
}
function originOK(req: http.IncomingMessage) {
  const host = req.headers.host,
    port = req.socket.localPort;
  if (!host || !["localhost:" + port, "127.0.0.1:" + port].includes(host))
    return false;
  return (
    (!req.headers.origin || req.headers.origin === "http://" + host) &&
    req.headers["sec-fetch-site"] !== "cross-site"
  );
}
const server = http.createServer(async (req, res) => {
  res.setHeader("x-content-type-options", "nosniff");
  try {
    const host = req.headers.host || "",
      url = new URL("http://" + host + (req.url || "/")),
      p = decodeURIComponent(url.pathname);
    const kernel = "http://127.0.0.1:" + req.socket.localPort;
    const app = host.match(/^([a-z0-9_-]+)\.localhost:\d+$/)?.[1];
    if (app) {
      const a = apps().find((a) => a.id === app);
      if (!a) fail(404, "Unknown app");
      if (/^\/apps\/(wandesk-(run|sdk)\.js|locales\/)/.test(p))
        return serve(ui, p, res);
      if (a.server && (a.server.mode === "proxy" || p.startsWith("/api/")))
        return await proc.proxy(app, a.server, kernel, req, res);
      if (!p.startsWith("/api/")) {
        const f = p.replace(/^\/apps\/[^/]+\//, "").replace(/^\//, "");
        const base = safe(appDir(app), "web");
        if (p.startsWith("/icons/") && !fs.existsSync(safe(base, f)))
          return serve(ui, p, res);
        return serve(base, f, res, true);
      }
      fail(404, "No backend");
    } else {
      if (!originOK(req)) fail(403, "Untrusted origin");
      res.setHeader("x-frame-options", "DENY");
      if (!p.startsWith("/api/"))
        return serve(ui, p === "/" ? "index.html" : p, res);
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 128 * 1024 * 1024) fail(413, "Too large");
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks),
      binary =
        p.endsWith("/fs/write") ||
        (p.includes("/fs/uploads/") && !p.endsWith("/commit"));
    const b = {
      ...Object.fromEntries(url.searchParams),
      ...(!binary && size ? JSON.parse(raw.toString()) : {}),
    };
    const result = await api(url, req, res, b, raw, kernel);
    if (!res.writableEnded) {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(result));
    }
  } catch (e: any) {
    if (res.headersSent) return res.destroy();
    res.writeHead(e.status || (e.code === "ENOENT" ? 404 : 400), {
      "content-type": "application/json",
    });
    res.end(
      JSON.stringify({
        error: e.message,
        ...(typeof e.code === "string" && e.code !== "ENOENT" ? { code: e.code } : {}),
      }),
    );
  }
});
const wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (req, socket, head) => {
  const u = new URL(req.url!, "http://localhost");
  if (!originOK(req) || u.pathname !== "/api/desktop/ws")
    return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) =>
    connect(ws, u.searchParams.get("client_id") || crypto.randomUUID()),
  );
});
process.on("exit", proc.shutdown);
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => process.exit());
server.listen(Number(process.env.WANDESK_PORT ?? 9600), "127.0.0.1", () =>
  console.log("Wandesk http://127.0.0.1:" + (server.address() as any).port),
);
