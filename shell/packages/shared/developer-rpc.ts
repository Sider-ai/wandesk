import type { WorkerEntrypoint } from "cloudflare:workers";
import type { Result } from "./rpc.ts";

export type AppPolicy = {
  id: string;
  client: string;
  name: string;
  developer: string;
  email: number;
  shared: number;
  origin: string | null;
  generation: number;
  publisher: string;
  union_allowed: number;
  builtin: number;
  backend: number;
  blocked: number;
};

export type RegistrationAction =
  | "overview"
  | "register"
  | "create"
  | "link"
  | "secret";

export type Registration = {
  id?: string;
  client?: string;
  origin?: string;
  email?: boolean;
  shared?: boolean;
  name?: string;
};

export declare class Registry extends WorkerEntrypoint {
  account(
    uid: string,
    op: RegistrationAction,
    input: Registration,
  ): Promise<Result<Record<string, unknown>>>;
  policy(client: string): Promise<Result<AppPolicy | null>>;
  verify(id: string, digest: string): Promise<Result<AppPolicy | null>>;
}
