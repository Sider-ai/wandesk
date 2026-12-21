import { fileURLToPath } from "node:url";
export { appEntryPath } from "./packages/shared/apps/entry.ts";
export const packagesDir = fileURLToPath(
  new URL("./packages/", import.meta.url),
);
