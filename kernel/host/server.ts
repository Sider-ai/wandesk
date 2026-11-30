import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { pipeline } from "node:stream";
import { json, readJson } from "../api/http.js";
import { listApps } from "../apps/scan.js";
import { appIdForToken } from "../apps/token.js";
import { runtimeOrigin } from "../../runtime/supervisor.js";
import { handleUpgrade } from "../realtime.js";
import { spaceHost } from "./config.js";

const cookieName = "__Secure-wandesk_desktop";
const maxAge = 60 * 60;
const safeMethods = new Set(["GET", "HEAD"]);
const shellRoutes = new Set(["/api/apps", "/api/apps/url", "/api/settings"]);
const signingKey = randomBytes(32);
const sign = (value: string) => createHmac("sha256", signingKey).update(value).digest("base64url");
const cookies = (req: IncomingMessage) => (req.headers.cookie || "").split(";").map((value) => value.trim());
const sessionCookie = (req: IncomingMessage) => cookies(req).find((value) => value.startsWith(cookieName + "="));

function signedIn(req: IncomingMessage) {
  const cookie = sessionCookie(req)?.slice(cookieName.length + 1);
  const [expiry, nonce, proof] = cookie?.split(".") ?? [];
  if (!/^\d{10}$/.test(expiry ?? "") || Number(expiry) <= Date.now() / 1000 ||
      !/^[\w-]{24}$/.test(nonce ?? "") || !/^[\w-]{43}$/.test(proof ?? "")) return false;
  return timingSafeEqual(Buffer.from(proof), Buffer.from(sign(expiry + "." + nonce)));
}

function tokenForHost(host: string, domain: string) {
  const suffix = "." + domain;
  const label = host.endsWith(suffix) ? host.slice(0, -suffix.length) : "";
  return /^[a-f0-9]{32}$/.test(label) ? label : null;
}

function loginPage(res: ServerResponse, platform: string) {
  const nonce = randomBytes(18).toString("base64url");
  const framePolicy = "frame-ancestors " + platform;
  res.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": "default-src 'none'; script-src 'nonce-" + nonce +
      "'; style-src 'unsafe-inline'; connect-src 'self'; " + framePolicy,
  });
  res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Wandesk</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:15px system-ui;color:#282538;background:#f5f4f9}a{color:inherit}</style>
<a href="${platform}" target="_blank" rel="noopener">在 Wandesk 打开空间</a>
<script nonce="${nonce}">
const platform = ${JSON.stringify(platform)};
if (parent !== window) {
  addEventListener("message", async ({ source, origin, data }) => {
    if (source !== parent || origin !== platform || data?.type !== "wandesk:init") return;
    const response = await fetch("/_desktop/session", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ticket: data.ticket }),
    });
    if (response.ok) location.reload();
  });
  parent.postMessage({ type: "wandesk:ready" }, platform);
}
</script></html>`);
}

function proxy(req: IncomingMessage, res: ServerResponse, target: string, app: boolean) {
  const headers = { ...req.headers };
  delete headers.authorization;
  delete headers["x-forwarded-for"];
  delete headers["x-forwarded-host"];
  delete headers["x-forwarded-proto"];
  const forwardedCookies = cookies(req).filter((value) => value && !value.startsWith(cookieName + "="));
  delete headers.cookie;
  if (app && forwardedCookies.length) headers.cookie = forwardedCookies.join("; ");
  const upstream = http.request(target, { method: req.method, path: req.url, headers }, (reply) => {
    const out = { ...reply.headers };
    const setCookies = out["set-cookie"]?.filter((value) => !value.trimStart().toLowerCase().startsWith(cookieName.toLowerCase() + "="));
    delete out["set-cookie"];
    if (app && setCookies?.length) out["set-cookie"] = setCookies;
    delete out["access-control-allow-origin"];
    delete out["access-control-allow-credentials"];
    const framePolicy = res.getHeader("content-security-policy") as string;
    const appPolicy = out["content-security-policy"];
    out["content-security-policy"] = appPolicy ? [framePolicy, ...[appPolicy].flat()] : framePolicy;
    out["referrer-policy"] = "no-referrer";
    out["x-content-type-options"] = "nosniff";
    out["cache-control"] = "private, no-store";
    res.writeHead(reply.statusCode || 502, out);
    pipeline(reply, res, () => {});
  });
  res.on("close", () => upstream.destroy());
  upstream.on("error", () => {
    if (!res.headersSent) json(res, 502, { error: "应用暂时不可用" });
    else res.destroy();
  });
  pipeline(req, upstream, () => {});
}

export async function startHostedDesktop(kernelPort: number) {
  if (!spaceHost) return;
  const space = spaceHost;
  const { verifyAccess } = await import(space.accessModule);
  const kernel = "http://127.0.0.1:" + kernelPort;
  const server = http.createServer(async (req, res) => {
    res.setHeader("cache-control", "private, no-store");
    res.setHeader("referrer-policy", "no-referrer");
    res.setHeader("x-content-type-options", "nosniff");
    try {
      if (!req.url?.startsWith("/") || req.url.startsWith("//")) return json(res, 400, {});
      const url = new URL(req.url, space.origin);
      const host = req.headers.host || "";
      const method = req.method || "GET";
      if (host === "127.0.0.1:" + space.port && url.pathname === "/_desktop/tls" && method === "GET") {
        const token = tokenForHost(url.searchParams.get("domain") || "", space.hostname);
        return json(res, token && appIdForToken(token, listApps().map(({ id }) => id)) ? 200 : 404, {});
      }
      const desktop = host === space.hostname;
      const app = tokenForHost(host, space.hostname);
      if (!desktop && !app) return json(res, 404, {});
      res.setHeader("content-security-policy", "frame-ancestors " + (desktop ? space.platform : space.platform + " " + space.origin));
      if (desktop && url.pathname === "/health" && method === "GET") {
        return json(res, runtimeOrigin() ? 200 : 503, { ok: !!runtimeOrigin() });
      }
      if (!safeMethods.has(method) && req.headers.origin !== "https://" + host) return json(res, 403, {});
      if (desktop && url.pathname === "/_desktop/session" && method === "POST") {
        const { ticket } = await readJson(req, 4096);
        await verifyAccess(ticket, space);
        const value = String(Math.floor(Date.now() / 1000) + maxAge) + "." + randomBytes(18).toString("base64url");
        res.setHeader("set-cookie", cookieName + "=" + value + "." + sign(value) +
          "; Domain=" + space.hostname + "; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=" + maxAge);
        return json(res, 200, { ok: true });
      }
      if (!signedIn(req)) {
        if (desktop && method === "GET" && url.pathname === "/") return loginPage(res, space.platform);
        return json(res, 401, { error: "请重新打开空间" });
      }
      if (app) {
        if (url.pathname.startsWith("/_wd/") && url.pathname !== "/_wd/sdk.js") return json(res, 404, {});
        const runtime = runtimeOrigin();
        if (!runtime) return json(res, 503, { error: "应用暂时不可用" });
        return proxy(req, res, runtime, true);
      }
      const pathname = url.pathname;
      const shellApi = shellRoutes.has(pathname) &&
        (method === "GET" || (method === "POST" && pathname === "/api/settings"));
      const shellAsset = safeMethods.has(method) &&
        (pathname === "/" || /^\/(?:assets|wallpapers)\/[\w./-]+$/.test(pathname) || /^\/[\w-]+\.(?:svg|ico|png|woff2)$/.test(pathname));
      if (!shellApi && !shellAsset) return json(res, 404, {});
      proxy(req, res, kernel, false);
    } catch (error) {
      if (!res.headersSent) json(res, (error as { status?: number }).status || 500, { error: "空间暂时不可用" });
      else res.end();
    }
  });
  server.on("upgrade", (req, socket) => {
    if (req.url !== "/" || req.headers.host !== space.hostname || req.headers.origin !== space.origin || !signedIn(req))
      return socket.destroy();
    handleUpgrade(req, socket);
  });
  server.listen(space.port, "127.0.0.1");
}
