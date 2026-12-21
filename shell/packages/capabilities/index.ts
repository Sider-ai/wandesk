import { directory } from "./contacts/directory.ts";
export const capabilities = { "contacts.directory": directory };
export type Capability = keyof typeof capabilities;
