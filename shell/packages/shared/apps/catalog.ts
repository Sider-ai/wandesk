export type AppCategory =
  "office" | "creative" | "productivity" | "business" | "games" | "system";

export type AppRuntime = "native" | "iframe" | "miniapp";

export interface AppManifest {
  id: string;
  name: { zh: string; en: string; [language: string]: string };
  sub: { zh: string; en: string; [language: string]: string };
  personal?: boolean;
  database?: boolean;
  listed?: boolean;
  category: AppCategory;
  runtime: AppRuntime;
  extensions: string[];
  iconUrl?: string;
  version?: string;
  updatedAt?: number;
}

export {NATIVE_APPS} from "./native";
import {NATIVE_APPS} from "./native";
export const SYSTEM_APPS = NATIVE_APPS.map((app) => app.id);
export const SYSTEM_APP_IDS = new Set(SYSTEM_APPS);
