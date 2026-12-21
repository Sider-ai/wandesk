/// <reference types="vite/client" />
export const methods = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;
export type Method = (typeof methods)[number];
export type HttpContext<E> = {
  request: Request;
  url: URL;
  env: E;
  params: Readonly<Record<string, string>>;
};
type Handler<C> = (context: C) => Response | Promise<Response>;
export type Route<C, A extends string> = {
  auth: A | Partial<Record<Method, A>>;
  patterns?: Record<string, RegExp>;
} & Partial<Record<Method, Handler<C>>>;

export function fileRoutes<C, A extends string>(
  files: Record<string, Route<C, A>>,
) {
  const seen = new Set<string>();
  const entries = Object.entries(files)
    .map(([file, module]) => {
      const names: string[] = [];
      const ranks: number[] = [];
      const parts = file
        .replace(/^\.\/routes\//, "")
        .replace(/\.ts$/, "")
        .split("/");
      if (parts.at(-1) === "index") parts.pop();
      const source = parts
        .map((part, i) => {
          const capture = /^\[(\.\.\.)?(\w+)\]$/.exec(part);
          if (!capture) {
            ranks.push(2);
            return part.replace(/[.*+?^\x24{}()|[\]\\]/g, "\\$&");
          }
          if (capture[1] && i !== parts.length - 1)
            throw new Error("Wildcard must be last: " + file);
          names.push(capture[2]);
          ranks.push(capture[1] ? 0 : 1);
          return capture[1] ? "(.*)" : "([^/]+)";
        })
        .join("/");
      if (seen.has(source)) throw new Error("Duplicate route: " + file);
      seen.add(source);
      const handlers = new Map<string, { auth: A; handler: Handler<C> }>();
      for (const method of methods) {
        const handler = module[method];
        if (!handler) continue;
        const auth =
          typeof module.auth === "string" ? module.auth : module.auth?.[method];
        if (!auth) throw new Error("Missing auth: " + file + " " + method);
        handlers.set(method, { auth, handler });
      }
      if (!handlers.size) throw new Error("No HTTP methods: " + file);
      return {
        pattern: new RegExp("^/" + source + "$"),
        names,
        rank: ranks.join(""),
        handlers,
        patterns: module.patterns,
      };
    })
    .sort((a, b) => (a.rank < b.rank ? 1 : a.rank > b.rank ? -1 : 0));
  return (method: string, path: string) => {
    for (const entry of entries) {
      const captures = entry.pattern.exec(path);
      if (!captures) continue;
      const params: Record<string, string> = Object.fromEntries(
        entry.names.map((name, i) => [name, captures[i + 1]]),
      );
      if (
        entry.names.some(
          (name) =>
            entry.patterns?.[name] && !entry.patterns[name].test(params[name]),
        )
      )
        continue;
      const handler = entry.handlers.get(method);
      return handler ? { ...handler, params } : null;
    }
    return null;
  };
}
