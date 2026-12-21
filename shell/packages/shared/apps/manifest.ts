import type { AppCategory } from "./catalog.ts";
type Localized = { zh: string; en: string; [locale: string]: string };
export interface WandeskAppManifest {
  id: string;
  name: Localized;
  sub: Localized;
  category: Exclude<AppCategory, "system">;
  database: boolean;
  extensions: string[];
  source: string;
  license: string;
  iconUrl?: string;
  personal?: boolean;
}
function localized(v: unknown): v is Localized {
  return (
    !!v &&
    typeof v === "object" &&
    "en" in v &&
    "zh" in v &&
    Object.values(v).every((text) => typeof text === "string")
  );
}
export function isManifest(v: unknown): v is WandeskAppManifest {
  if (!v || typeof v !== "object") return false;
  const m: Record<string, unknown> = Object.fromEntries(Object.entries(v));
  return (
    Object.keys(m).every((k) =>
      [
        "id",
        "name",
        "sub",
        "category",
        "database",
        "extensions",
        "source",
        "license",
        "iconUrl",
        "personal",
      ].includes(k),
    ) &&
    typeof m.id === "string" &&
    /^[a-z0-9][a-z0-9-]{0,62}$/.test(m.id) &&
    localized(m.name) &&
    !!m.name.zh.trim() &&
    !!m.name.en.trim() &&
    localized(m.sub) &&
    typeof m.category === "string" &&
    ["office", "creative", "productivity", "business", "games"].includes(
      m.category,
    ) &&
    typeof m.database === "boolean" &&
    Array.isArray(m.extensions) &&
    m.extensions.every((e) => typeof e === "string") &&
    typeof m.source === "string" &&
    !!m.source.trim() &&
    typeof m.license === "string" &&
    !!m.license.trim() &&
    (m.iconUrl === undefined || typeof m.iconUrl === "string") &&
    (m.personal === undefined || typeof m.personal === "boolean")
  );
}
