// A thin wrapper between the shell and the kernel. The shell only talks to the kernel, never directly to an app — apps live on workerd's own port.
export const api = async <T = any>(path: string, init?: RequestInit): Promise<T> => {
  const res = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers || {}) },
  });
  return res.json() as Promise<T>;
};

export const post = <T = any>(path: string, body: unknown) =>
  api<T>(path, { method: "POST", body: JSON.stringify(body) });

export type AppMeta = {
  id: string;
  name: string;
  icon: string;
  description?: string;
  baseUrl: string;
  mounts: { window?: string; panel?: string };
};

export const fetchApps = async (): Promise<AppMeta[]> => {
  const j = await api<{ apps?: AppMeta[] }>("/api/apps");
  return (j.apps || []).filter((app) => app.baseUrl);
};

export function appWindowUrl(app: AppMeta | undefined, entry: string): string | null {
  if (!app) return null;
  const base = new URL(app.baseUrl, window.location.href);
  const route = entry === "/" ? (app.mounts.window || app.mounts.panel || "/") : entry;
  const target = new URL(route.startsWith("/") ? "." + route : "./" + route, base);
  return target.origin === base.origin && target.pathname.startsWith(base.pathname) ? target.href : base.href;
}
