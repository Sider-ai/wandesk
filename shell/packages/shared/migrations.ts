// 通用 SQLite Durable Object 版本化迁移引擎（支持 Wandesk / Space / App DO 与自托管 SQLite）
//
// 设计原则：
// 1. 以 `_schema_migrations` 持久化版本表为唯一权威状态（兼容 Cloudflare DO SQLite，不依赖受限 PRAGMA）。
// 2. 新建库直接执行终态 bootstrap 并写入当前基线版本号，避免冷启动重放历史步骤。
// 3. 存量库按严格递增版本号逐个在独立原子事务中执行增量迁移；任一步骤失败整步回滚，不留半成品状态。
// 4. 拒绝静默降级：若存储版本高于当前代码支持的版本，直接报错防止旧版 Worker 破坏新版数据。

export interface MigrationSql {
  exec<T extends Record<string, SqlStorageValue> = Record<string, SqlStorageValue>>(
    query: string,
    ...bindings: unknown[]
  ): SqlStorageCursor<T>;
}

export interface MigrationStorage {
  sql: MigrationSql;
  transactionSync<T>(closure: () => T): T;
}

export interface SchemaHelpers {
  tableExists(table: string): boolean;
  columnExists(table: string, column: string): boolean;
  indexExists(index: string): boolean;
  listUserTables(): string[];
}

export interface SchemaMigration {
  version: number;
  name: string;
  up(sql: MigrationSql, helpers: SchemaHelpers): void;
}

export interface SchemaSpec {
  /** 仅用于新建空库或补齐新增表的终态建表逻辑（所有语句须为 CREATE ... IF NOT EXISTS）。 */
  bootstrap(sql: MigrationSql): void;
  /** 严格按 version = 1, 2, 3... 递增排列的增量迁移步骤。 */
  migrations: readonly SchemaMigration[];
}

export interface MigrationResult {
  fromVersion: number;
  toVersion: number;
  mode: "fresh" | "migrated" | "noop";
  applied: number[];
}

const MIGRATIONS_TABLE = "_schema_migrations";

const CREATE_MIGRATIONS_TABLE = `
  CREATE TABLE IF NOT EXISTS ${MIGRATIONS_TABLE} (
    version    INTEGER PRIMARY KEY,
    name       TEXT    NOT NULL,
    applied_at INTEGER NOT NULL
  );
`;

export function createSchemaHelpers(sql: MigrationSql): SchemaHelpers {
  return {
    tableExists(table: string) {
      return (
        sql
          .exec<{ name: string }>(
            "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
            table,
          )
          .toArray().length > 0
      );
    },
    columnExists(table: string, column: string) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(table)) {
        throw new Error(`Invalid table name: ${table}`);
      }
      return sql
        .exec<{ name: string }>(`PRAGMA table_info("${table}")`)
        .toArray()
        .some((col) => col.name === column);
    },
    indexExists(index: string) {
      return (
        sql
          .exec<{ name: string }>(
            "SELECT name FROM sqlite_master WHERE type='index' AND name=?",
            index,
          )
          .toArray().length > 0
      );
    },
    listUserTables() {
      return sql
        .exec<{ name: string }>(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name != ?",
          MIGRATIONS_TABLE,
        )
        .toArray()
        .map((row) => row.name);
    },
  };
}

function validateMigrations(migrations: readonly SchemaMigration[]) {
  const seenNames = new Set<string>();
  for (let i = 0; i < migrations.length; i += 1) {
    const m = migrations[i];
    const expected = i + 1;
    if (m.version !== expected) {
      throw new Error(
        `Schema migrations must be strictly sequential starting at 1; expected ${expected}, got ${m.version}`,
      );
    }
    if (!m.name.trim()) {
      throw new Error(`Schema migration v${m.version} is missing a name`);
    }
    if (seenNames.has(m.name)) {
      throw new Error(`Duplicate schema migration name: ${m.name}`);
    }
    seenNames.add(m.name);
  }
}

export function readSchemaVersion(sql: MigrationSql): number {
  const helpers = createSchemaHelpers(sql);
  if (!helpers.tableExists(MIGRATIONS_TABLE)) return 0;
  const row = sql
    .exec<{ v: number | null }>(`SELECT MAX(version) AS v FROM ${MIGRATIONS_TABLE}`)
    .toArray()[0];
  return Number(row?.v ?? 0);
}

export function runSchemaMigrations(
  storage: MigrationStorage,
  spec: SchemaSpec,
): MigrationResult {
  validateMigrations(spec.migrations);
  const targetVersion = spec.migrations.length;
  const sql = storage.sql;
  const helpers = createSchemaHelpers(sql);
  const currentVersion = readSchemaVersion(sql);

  if (currentVersion > targetVersion) {
    throw new Error(
      `DO schema version ${currentVersion} is newer than supported version ${targetVersion}; refusing to downgrade`,
    );
  }

  // 热路径：已是最新版本，直接返回
  if (currentVersion === targetVersion && targetVersion > 0) {
    return {
      fromVersion: currentVersion,
      toVersion: targetVersion,
      mode: "noop",
      applied: [],
    };
  }

  // 新建空库：单事务直接落终态 Schema 并记录当前基线版本
  if (currentVersion === 0 && helpers.listUserTables().length === 0) {
    storage.transactionSync(() => {
      spec.bootstrap(sql);
      sql.exec(CREATE_MIGRATIONS_TABLE);
      if (targetVersion > 0) {
        sql.exec(
          `INSERT INTO ${MIGRATIONS_TABLE}(version, name, applied_at) VALUES (?, ?, ?)`,
          targetVersion,
          "baseline",
          Date.now(),
        );
      }
    });
    return {
      fromVersion: 0,
      toVersion: targetVersion,
      mode: "fresh",
      applied: [],
    };
  }

  // 存量库：逐版本原子事务执行增量迁移
  const applied: number[] = [];
  for (const migration of spec.migrations) {
    if (migration.version <= currentVersion) continue;
    storage.transactionSync(() => {
      sql.exec(CREATE_MIGRATIONS_TABLE);
      migration.up(sql, helpers);
      sql.exec(
        `INSERT INTO ${MIGRATIONS_TABLE}(version, name, applied_at) VALUES (?, ?, ?)`,
        migration.version,
        migration.name,
        Date.now(),
      );
    });
    applied.push(migration.version);
  }

  // 迁移完成后补齐可能新增的终态表/索引（幂等 IF NOT EXISTS）
  storage.transactionSync(() => {
    spec.bootstrap(sql);
  });

  return {
    fromVersion: currentVersion,
    toVersion: targetVersion,
    mode: applied.length > 0 ? "migrated" : "noop",
    applied,
  };
}
