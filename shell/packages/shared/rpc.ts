import { fail, json, isHttpError } from "./http.ts";

export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; message: string; details?: object };
export async function rpc<T>(
  work: () => T | Promise<T>,
  fallback = "服务暂时不可用",
): Promise<Result<T>> {
  try {
    return { ok: true, data: await work() };
  } catch (e) {
    if (isHttpError(e))
      return {
        ok: false,
        status: e.status,
        message: e.message,
        details: e.details,
      };
    console.error(fallback, e instanceof Error ? e.name : "Unknown error");
    return { ok: false, status: 500, message: fallback };
  }
}
export function unwrap<T>(result: Result<T>): T {
  if (result.ok === false) fail(result.status, result.message, result.details);
  return result.data;
}
export async function respond<T>(work: Promise<Result<T>>, status = 200) {
  return json(unwrap(await work), status);
}
