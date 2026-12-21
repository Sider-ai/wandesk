function fail(status: number, message: string) {
  throw Object.assign(new Error(message), { status });
}

export function normalizePath(raw: unknown) {
  const str = String(raw || "/")
    .trim()
    .replace(/\\/g, "/");
  if (str.includes("\0")) fail(400, "Invalid path");
  const rawParts = str.split("/").filter(Boolean);
  const parts: string[] = [];
  for (const part of rawParts) {
    if (part === ".") continue;
    if (part === "..") fail(400, "Path traversal is not allowed");
    if (part === ".wandesk") fail(403, "Reserved path");
    parts.push(part);
  }
  return parts.length ? "/" + parts.join("/") : "/";
}
