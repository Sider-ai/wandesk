import {DatabaseSync,type SQLOutputValue as SqlStorageValue} from 'node:sqlite'
import {dataDir,fail,safe} from '../storage.js'
import type {Directory,Page} from '../../shell/packages/shared/apps/contracts.js'
class SqlStorage {
 constructor(readonly db:DatabaseSync){}
 get databaseSize(){return Number(this.db.prepare('select page_count*page_size as n from pragma_page_count, pragma_page_size').get()?.n)}
 exec<T=Record<string,SqlStorageValue>>(sql:string,...params:any[]){
 const rows=this.db.prepare(sql).all(...params)
 return {toArray:()=>rows as T[],one:()=>rows[0] as T,raw:()=>rows.map(r=>Object.values(r).map(v=>typeof v==="bigint"?Number(v):v instanceof Uint8Array?Buffer.from(v).toString("base64"):v))}
 }
}
export function database(id:string,b:any){
 const db=new DatabaseSync(safe(dataDir(id),'app.sqlite'))
 try{
 db.exec('PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE')
 const api=new Database(new SqlStorage(db))
 function execute(q:any){
 if(typeof q.sql!=='string'||!/^\s*(SELECT|WITH|INSERT|REPLACE|UPDATE|DELETE|CREATE (?:UNIQUE )?(TABLE|INDEX)|ALTER TABLE|DROP (TABLE|INDEX))\b/i.test(q.sql)||/[;\0]/.test(q.sql.trim().replace(/;$/,'')))fail(400,'Unsupported SQL')
 const rows=db.prepare(q.sql).all(...(q.params||[]))
 return {rows,...db.prepare('select changes() as changes,last_insert_rowid() as lastInsertRowid').get()}
 }
 const result=b.sql?execute(b):b.statements?{results:b.statements.map(execute)}:b.action==='scope'?{scope:id}:api.appDatabase(b)
 db.exec('COMMIT');return result
 }finally{db.close()}
}
type Table = ReturnType<Database["catalog"]>[number];
type RowQuery = {
  action?: string;
  search?: string;
  limit?: number;
  offset?: number;
  orderBy?: string;
  asc?: boolean;
  where?: Record<string, unknown>;
  sort?: number;
  id?: number;
  revision?: number;
  values?: (string | null)[];
};
type AppOperation = {
  action: string;
  table: string;
  id: number;
  revision: number;
  fields: Record<string, string>;
  indexes?: { fields: string[]; unique?: boolean }[];
  values: Record<string, unknown>;
  options?: RowQuery;
};
function label(input: unknown) {
  if (typeof input !== "string" || !input.trim() || input.trim().length > 64)
    fail(400, "名称须为 1 至 64 个字符");
  if (/[\x00-\x1f\x7f]/.test(input)) fail(400, "名称不能包含控制字符");
  return input.trim();
}
const types = { text: "TEXT", number: "REAL", date: "DATE" };
const fieldTypes = new Map(
  Object.entries(types).map(([key, value]) => [value, key]),
);
const quote = (name: string) => '"' + name.replaceAll('"', '""') + '"';

export class Database {
  readonly sql: SqlStorage;
  constructor(sql: SqlStorage) {
    this.sql = sql;
  }
  catalog(name: string | null) {
    return this.sql
      .exec<{ name: string; definition: string }>(
        `
      SELECT name, sql AS definition FROM sqlite_master
      WHERE type='table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*'
        AND (?1 IS NULL OR name=?1) ORDER BY name COLLATE NOCASE`,
        name,
      )
      .toArray()
      .map((entry) => {
        const columns = this.sql
          .exec<{
            name: string;
            type: string;
            pk: number;
            notnull: number;
            dflt_value: string;
          }>("PRAGMA table_info(" + quote(entry.name) + ")")
          .toArray();
        const [id, revision, ...data] = columns;
        const editable =
          id?.name === "id" &&
          id.pk === 1 &&
          id.type === "INTEGER" &&
          revision?.name === "revision" &&
          revision.type === "INTEGER" &&
          revision.notnull === 1 &&
          revision.dflt_value === "1" &&
          data.length > 0 &&
          data.every((c) => !c.pk && fieldTypes.has(c.type));
        const fields = (editable ? data : columns).map((c) => ({
          name: c.name,
          type: fieldTypes.get(c.type) ?? c.type,
        }));
        return { ...entry, editable, fields, columns };
      });
  }

  createTable(name: string, schema: unknown, reuse = false) {
    const sql = this.sql;
    if (/^(sqlite_|_cf_)/i.test(name))
      fail(400, "表名不能以 sqlite_ 或 _cf_ 开头");
    if (!Array.isArray(schema) || !schema.length || schema.length > 80)
      fail(400, "请设置 1 至 80 个字段");
    const fields = schema.map((f) => {
      if (typeof f?.type !== "string" || !Object.hasOwn(types, f.type))
        fail(400, "字段类型无效");
      return { name: label(f.name), type: f.type };
    });
    const names = fields.map((f) => f.name.toLowerCase());
    if (names.includes("id") || names.includes("revision"))
      fail(400, "id 和 revision 已由系统使用");
    if (new Set(names).size !== names.length) fail(400, "字段名称重复");
    if (
      sql
        .exec("SELECT 1 FROM sqlite_master WHERE name=? COLLATE NOCASE", name)
        .toArray().length
    ) {
      if (reuse) {
        const existing = this.catalog(name)[0];
        if (
          existing?.editable &&
          fields.length === existing.fields.length &&
          fields.every((f) =>
            existing.fields.some((c) => c.name === f.name && c.type === f.type),
          )
        )
          return { created: false };
        fail(409, "数据表的字段与应用定义不一致");
      }
      fail(409, "名称已存在");
    }
    sql.exec(
      "CREATE TABLE " +
        quote(name) +
        "(id INTEGER PRIMARY KEY AUTOINCREMENT,revision INTEGER NOT NULL DEFAULT 1," +
        fields
          .map((f) => quote(f.name) + " " + types[f.type as keyof typeof types])
          .join(",") +
        ")",
    );
    return { created: true };
  }

  private tables = new Map<string, ReturnType<Database["catalog"]>[number]>();

  appDatabase(input: Record<string, unknown>) {
    if (input.action !== "transaction")
      return this.operation(input as AppOperation);
    const ops = input.operations;
    if (!Array.isArray(ops) || !ops.length || ops.length > 20000)
      fail(400, "请提供 1 至 20000 条数据库操作");
    return { results: ops.map((op) => this.operation(op)) };
  }

  private operation(b: AppOperation) {
    const name = label(b?.table);
    const object = (v: unknown) =>
      v && typeof v === "object" && !Array.isArray(v);
    if (b.action === "createTable") {
      if (!object(b.fields)) fail(400, "请提供字段定义");
      const result = this.createTable(
        name,
        Object.entries(b.fields).map(([name, type]) => ({ name, type })),
        true,
      );
      const indexes = b.indexes ?? [];
      if (!Array.isArray(indexes) || indexes.length > 12) fail(400, "索引无效");
      for (const index of indexes) {
        const cols = index?.fields;
        if (
          !Array.isArray(cols) ||
          !cols.length ||
          cols.length > 6 ||
          cols.some(
            (c) =>
              typeof c !== "string" ||
              !Object.hasOwn(b.fields, c) ||
              label(c) !== c,
          )
        )
          fail(400, "索引字段无效");
        const unique = index.unique === true;
        const key = "idx:" + JSON.stringify([name, unique, ...cols]);
        this.sql.exec(
          "CREATE " +
            (unique ? "UNIQUE " : "") +
            "INDEX IF NOT EXISTS " +
            quote(key) +
            " ON " +
            quote(name) +
            "(" +
            cols.map(quote).join(",") +
            ")",
        );
      }
      return result;
    }
    const table = this.tables.get(name) ?? this.catalog(name)[0];
    if (!table) fail(404, "找不到数据表");
    if (!table.editable) fail(409, "数据表结构与应用不匹配");
    this.tables.set(name, table);
    const names = table.fields.map((f) => f.name);
    const record = ({
      id,
      revision,
      values,
    }: {
      id?: SqlStorageValue;
      revision?: SqlStorageValue;
      values: unknown[];
    }) =>
      Object.fromEntries([
        ["id", id],
        ["revision", revision],
        ...names.map((n, i) => [n, values[i]]),
      ]);
    if (b.action === "select") {
      const { search, offset, orderBy, asc, where, limit } = b.options ?? {};
      const sort = names.indexOf(orderBy ?? "");
      if (orderBy != null && orderBy !== "id" && sort < 0)
        fail(400, "排序字段不存在");
      const page = this.records(table, {
        action: "rows",
        search,
        where,
        limit,
        offset,
        sort,
        asc,
      });
      if (!("rows" in page) || !page.rows) fail(500, "查询结果无效");
      return { rows: page.rows.map(record), total: page.total };
    }
    const { id, revision } = b;
    if (
      b.action !== "insert" &&
      (!Number.isSafeInteger(id) || !Number.isSafeInteger(revision))
    )
      fail(400, "请提供记录编号和版本");
    if (b.action === "check") {
      if (
        !this.sql
          .exec(
            "SELECT 1 FROM " + quote(name) + " WHERE id=? AND revision=?",
            id,
            revision,
          )
          .toArray().length
      )
        fail(409, "记录已变化，请刷新后重试");
      return { ok: true };
    }
    if (b.action === "delete")
      return this.records(table, { action: "remove", id, revision });
    if (
      !["insert", "update"].includes(b.action) ||
      !object(b.values) ||
      !Object.keys(b.values).length
    )
      fail(400, "无效的写入操作");
    for (const [key, v] of Object.entries(b.values)) {
      if (!names.includes(key)) fail(400, "字段不存在");
      if (v !== null && typeof v !== "string" && !Number.isFinite(v))
        fail(400, "字段值必须是文本、数字或空值");
    }
    const update = b.action === "update";
    const fields = table.fields.filter((f) => Object.hasOwn(b.values, f.name));
    const values = fields.map((f) =>
      b.values[f.name] == null ? null : String(b.values[f.name]),
    );
    try {
      return record(
        this.save(table, fields, values, update ? id : null, revision, true),
      );
    } catch (e) {
      if (/unique constraint/i.test(e instanceof Error ? e.message : ""))
        fail(409, "记录已存在，请刷新后重试");
      throw e;
    }
  }

  execute(b: RowQuery & { name?: string; fields?: unknown; table?: string }) {
    const sql = this.sql;
    if (b.action === "list") {
      const tables = this.catalog(null).map((t) => ({
        ...t,
        count: sql
          .exec<{ n: number }>("SELECT count(*) AS n FROM " + quote(t.name))
          .one().n,
      }));
      return { tables, bytes: sql.databaseSize } satisfies Directory;
    }
    if (b.action === "createTable") {
      const name = label(b.name);
      this.createTable(name, b.fields);
      return { name };
    }
    const table = this.catalog(String(b.table))[0];
    if (!table) fail(404, "找不到数据表");
    return this.records(table, b);
  }

  records(table: Table, b: RowQuery) {
    const sql = this.sql;
    const name = quote(table.name);
    const fields = table.fields;
    const cols = fields.map((f) => quote(f.name));
    if (b.action === "rows") {
      const projection =
        (table.editable ? "id,revision," : "") + cols.join(",");
      const primary = table.editable ? "id" : cols[0];
      const term = String(b.search || "").slice(0, 100);
      const clauses: string[] = [];
      const params: (string | number | null)[] = [];
      if (term) {
        clauses.push(
          "(" +
            cols
              .map((c) => "instr(lower(" + c + "),lower(?1))>0")
              .join(" OR ") +
            ")",
        );
        params.push(term);
      }
      const operators = new Map(
        Object.entries({
          eq: "IS",
          ne: "IS NOT",
          lt: "<",
          lte: "<=",
          gt: ">",
          gte: ">=",
        }),
      );
      for (const [field, test] of Object.entries(b.where ?? {})) {
        if (!["id", "revision", ...fields.map((f) => f.name)].includes(field))
          fail(400, "筛选字段不存在");
        const checks: [string, unknown][] =
          test && typeof test === "object"
            ? Object.entries(test)
            : [["eq", test]];
        for (const [op, value] of checks) {
          if (
            !operators.has(op) ||
            (value !== null &&
              typeof value !== "string" &&
              !Number.isFinite(value))
          )
            fail(400, "筛选条件无效");
          clauses.push(quote(field) + " " + operators.get(op) + " ?");
          params.push(value as string | number | null);
        }
      }
      if (params.length > 98) fail(400, "筛选条件过多");
      const where = clauses.length ? " WHERE " + clauses.join(" AND ") : "";
      const limit = b.limit ?? 40;
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000)
        fail(400, "每页可读取 1 至 1000 条记录");
      const order =
        b.sort !== undefined && cols[b.sort] && Number.isInteger(b.sort)
          ? cols[b.sort]
          : primary;
      const offset =
        b.offset !== undefined && Number.isSafeInteger(b.offset) && b.offset > 0
          ? b.offset
          : 0;
      const cursor = sql
        .exec(
          "SELECT " +
            projection +
            " FROM " +
            name +
            where +
            " ORDER BY " +
            order +
            (b.asc ? " ASC" : " DESC") +
            "," +
            primary +
            " DESC LIMIT ? OFFSET ?",
          ...params,
          limit,
          offset,
        )
        .raw();
      const rows = Array.from(cursor, (row) => {
        const values = row;
        return table.editable
          ? {
              id: Number(values[0]),
              revision: Number(values[1]),
              values: values.slice(2),
            }
          : { values };
      });
      return {
        rows,
        total: sql
          .exec<{ n: number }>(
            "SELECT count(*) AS n FROM " + name + where,
            ...params,
          )
          .one().n,
      } satisfies Page;
    }
    if (b.action === "remove" || b.action === "save") {
      if (!table.editable) fail(403, "此表只允许查看");
      if (b.action === "save")
        return this.save(table, fields, b.values, b.id, b.revision);
      if (
        !sql
          .exec(
            "DELETE FROM " + name + " WHERE id=? AND revision=? RETURNING id",
            Number(b.id),
            Number(b.revision),
          )
          .toArray().length
      )
        fail(409, "记录已变化，请刷新后重试");
      return { ok: true };
    }
    fail(400, "未知操作");
  }

  save(
    table: Table,
    fields: Table["fields"],
    input: (string | null)[] | undefined,
    id: number | null | undefined,
    revision: number | undefined,
    app = false,
  ) {
    const values = fields.map((f, i) => {
      const v = input?.[i];
      if (app && v === null) return null;
      const max = app ? 1500000 : 2000;
      if (typeof v !== "string" || v.length > max)
        fail(400, "每个字段最多 " + max + " 个字符");
      if (v === "" && (!app || f.type !== "text")) return null;
      if (f.type === "number" && !Number.isFinite(Number(v)))
        fail(400, "请输入有效数字");
      if (f.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(v))
        fail(400, "请输入日期");
      return f.type === "number" ? Number(v) : v;
    });
    const name = quote(table.name);
    const cols = fields.map((f) => quote(f.name));
    let statement;
    if (id == null) {
      statement =
        "INSERT INTO " +
        name +
        " (" +
        cols.join(",") +
        ") VALUES (" +
        cols.map(() => "?").join(",") +
        ")";
    } else {
      statement =
        "UPDATE " +
        name +
        " SET " +
        cols.map((c) => c + "=?").join(",") +
        ",revision=revision+1 WHERE id=? AND revision=?";
      values.push(Number(id), Number(revision));
    }
    const [row] = Array.from(
      this.sql
        .exec(
          statement +
            " RETURNING id,revision," +
            table.fields.map((f) => quote(f.name)).join(","),
          ...values,
        )
        .raw(),
    );
    if (!row) fail(409, "记录已变化，请刷新后重试");
    const data = row.slice(2);
    if (data.every((v) => v === null)) fail(400, "请至少填写一个字段");
    return { id: row[0], revision: row[1], values: data };
  }
}
