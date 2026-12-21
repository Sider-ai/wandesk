export type Access = {
  grant?: string;
  backend?: boolean;
  permissions?: {
    publisher?: string;
    email: boolean;
    union: boolean;
    origin?: string | null;
  };
  staff: boolean;
  profile: {
    username: string;
    uuid: string;
    picture?: string | null;
    email?: string;
    email_confirmed: boolean;
    unionid?: string;
  } | null;
};
export type LoginCode = { appid: string; code: string; expires_in: number };
export type LoginOptions = {
  scopes?: ("email" | "unionid")[];
  connect?: boolean;
};
export type AppProfile = NonNullable<Access["profile"]>;
export type Grant = {
  shared: number;
  app_id: string;
  email: number;
  created_at: number;
};
export type Field = { name: string; type: string };
export type Table = {
  name: string;
  editable: boolean;
  definition: string;
  count: number;
  fields: Field[];
  columns: { name: string; type: string; pk: number; notnull: number }[];
};
export type Row = {
  id?: number;
  revision?: number;
  values: (number | string | null)[];
};
export type Directory = { bytes: number; tables: Table[] };
export type Page = { rows: Row[]; total: number };
