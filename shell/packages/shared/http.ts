export const json = (data: unknown, status = 200, headers = {}) =>
  Response.json(data, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...headers,
    },
  });
export function fail(status: number, message: string, details = {}): never {
  throw Object.assign(new Error(message), { status, details });
}
export type HttpError = Error & { status: number; details?: object };
export function isHttpError(error: unknown): error is HttpError {
  return (
    error instanceof Error &&
    "status" in error &&
    typeof error.status === "number"
  );
}
export function errorResponse(cause: unknown, fallback: string) {
  const error = isHttpError(cause)
    ? cause
    : { status: 0, message: fallback, details: undefined };
  return json(
    error.status
      ? { error: error.message, ...error.details }
      : { error: fallback },
    error.status || 500,
  );
}
export async function readRawBytes(request: Request | Response, limit: number) {
  const n = Number(request.headers.get("content-length"));
  if (Number.isFinite(n) && n > limit) fail(413, "Request body too large");
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array(0);
  let size = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      fail(413, "Request body too large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}
export async function body(request: Request, limit = 120000) {
  const bytes = await readRawBytes(request, limit);
  if (bytes.byteLength === 0) return {};
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    fail(400, "Invalid request format");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    fail(400, "Invalid request format");
  }
  return parsed;
}
export function safeInt(
  raw: unknown,
  fallback: number,
  min: number,
  max: number,
) {
  if (raw === null || raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}
export function checkOrigin(request: Request, env: { ORIGIN: string }) {
  if (request.headers.get("origin") !== env.ORIGIN)
    fail(403, "Invalid request origin");
}
export async function checkRateLimit(
  env: { DB: D1Database },
  key: string,
  maximum: number,
  windowMs: number,
) {
  const now = Date.now(),
    bucket = Math.floor(now / windowMs);
  const r = await env.DB.prepare(
    "INSERT INTO rate_limits(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count",
  )
    .bind(`${key}:${bucket}`, now + windowMs)
    .first<{ count: number }>();
  if (!r || r.count > maximum)
    fail(429, "Too many requests, please try again later");
  return now;
}

export function readCookie(request: Request, name: string) {
  return request.headers
    .get("cookie")
    ?.split(";")
    .map((x) => x.trim())
    .find((x) => x.startsWith(name + "="))
    ?.slice(name.length + 1);
}
export function hostCookie(name: string, raw: string, seconds: number) {
  return `${name}=${raw}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${seconds}`;
}
