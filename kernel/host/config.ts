import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const file = process.env.WANDESK_SPACE_CONFIG;

export const spaceHost = file ? load(file) : null;

function load(file: string) {
  const space = JSON.parse(readFileSync(file, "utf8"));
  const origin = new URL(space.origin);
  const platform = new URL(space.platform);
  if (origin.protocol !== "https:" || platform.protocol !== "https:" || !space.space_id || !space.agent_id)
    throw new Error("Invalid hosted desktop configuration");
  const accessModule = process.env.WANDESK_SPACE_ACCESS_MODULE;
  if (!accessModule) throw new Error("WANDESK_SPACE_ACCESS_MODULE is required");
  return {
    ...space, origin: origin.origin as string, platform: platform.origin as string,
    hostname: origin.hostname, accessModule: pathToFileURL(accessModule).href,
    port: Number(process.env.WANDESK_SPACE_PORT || 8650),
  } as {
    origin: string; platform: string; hostname: string; accessModule: string; port: number;
    space_id: string; agent_id: string;
  };
}
