import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { request, type IncomingMessage, type ServerResponse } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { appDir, dataDir, safe, fail } from "../storage.js";
type Spec = {
  command: string[];
  cwd?: string;
  healthcheck?: string;
  idleTimeoutSec?: number;
  mode?: "api" | "proxy";
};
type Instance = {
  child: ChildProcess;
  token: string;
  port: number;
  active: number;
  last: number;
  timeout: number;
};
const running = new Map<string, Instance>(),
  pending = new Map<string, Promise<Instance>>(),
  logs = new Map<string, string[]>();
function port() {
  return new Promise<number>((resolve, reject) => {
    const s = createServer()
      .on("error", reject)
      .listen(0, "127.0.0.1", () => {
        const a = s.address();
        s.close(() =>
          a && typeof a === "object"
            ? resolve(a.port)
            : reject(Error("No port")),
        );
      });
  });
}
export function stop(id: string) {
  const p = running.get(id);
  running.delete(id);
  if (p) {
    p.child.kill();
    setTimeout(() => {
      if (p.child.exitCode === null && !p.child.signalCode)
        p.child.kill("SIGKILL");
    }, 1500).unref();
  }
}
export function shutdown() {
  for (const id of running.keys()) stop(id);
}
export function identify(token: string) {
  for (const [id, p] of running) if (p.token === token) return id;
  fail(401, "Invalid app token");
}
export function status(id: string) {
  return { pid: running.get(id)?.child.pid, logs: logs.get(id) || [] };
}
async function start(id: string, s: Spec, kernel: string) {
  if (
    !Array.isArray(s.command) ||
    !s.command.length ||
    s.command.some((v) => typeof v !== "string")
  )
    fail(400, "Invalid backend command");
  if (s.healthcheck && !/^\/[a-zA-Z0-9_./-]*$/.test(s.healthcheck))
    fail(400, "Invalid healthcheck");
  const n = await port(),
    token = crypto.randomUUID(),
    [cmd, ...args] = s.command;
  const log = (data: unknown) =>
    logs.set(
      id,
      [
        ...(logs.get(id) || []),
        String(data).slice(-4096).replaceAll(token, "***"),
      ].slice(-200),
    );
  const child = spawn(cmd, args, {
    cwd: safe(appDir(id), s.cwd || ""),
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PORT: String(n),
      WANDESK_APP_ID: id,
      WANDESK_KERNEL_URL: kernel,
      WANDESK_APP_TOKEN: token,
      WANDESK_DATA_DIR: dataDir(id),
    },
  });
  const p = {
    port: n,
    token,
    child,
    active: 0,
    last: Date.now(),
    timeout: (s.idleTimeoutSec ?? 300) * 1000,
  };
  running.set(id, p);
  child.stdout.on("data", log);
  child.stderr.on("data", log);
  child.on("error", log).on("close", (code, signal) => {
    log("exit " + (signal || code));
    if (running.get(id) === p) running.delete(id);
  });
  for (let i = 0; i < 100 && running.get(id) === p; i++) {
    try {
      const r = await fetch("http://127.0.0.1:" + n + (s.healthcheck || "/"), {
        signal: AbortSignal.timeout(500),
        redirect: "manual",
      });
      await r.body?.cancel();
      if (!s.healthcheck || r.ok) return p;
    } catch {}
    await sleep(70);
  }
  if (running.get(id) === p) stop(id);
  fail(502, "App startup failed: " + id);
}
export function ensure(id: string, s: Spec, kernel: string) {
  if (!pending.has(id))
    pending.set(
      id,
      (running.has(id)
        ? Promise.resolve(running.get(id)!)
        : start(id, s, kernel)
      ).finally(() => pending.delete(id)),
    );
  return pending.get(id)!;
}
setInterval(() => {
  for (const [id, p] of running)
    if (
      !pending.has(id) &&
      !p.active &&
      p.timeout > 0 &&
      Date.now() - p.last > p.timeout
    )
      stop(id);
}, 1000).unref();
export async function proxy(
  id: string,
  s: Spec,
  kernel: string,
  req: IncomingMessage,
  res: ServerResponse,
) {
  const p = await ensure(id, s, kernel);
  p.active++;
  res.once("close", () => {
    p.last = Date.now();
    p.active--;
  });
  const host = "127.0.0.1:" + p.port;
  const up = request(
    {
      host: "127.0.0.1",
      port: p.port,
      path: req.url,
      method: req.method,
      headers: { ...req.headers, host },
    },
    (r) => {
      res.writeHead(r.statusCode || 502, r.headers);
      r.on("error", () => res.destroy()).pipe(res);
    },
  );
  up.on("error", () => {
    if (running.get(id) === p) stop(id);
    if (!res.headersSent) res.writeHead(502);
    res.end("Backend disconnected");
  });
  res.on("close", () => up.destroy());
  req.pipe(up);
}
