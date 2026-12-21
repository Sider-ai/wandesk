# notes · Business data

notebooks, sections, and pages index notebooks, sections or section groups, and pages respectively. Sections can be recursive. library records ordering; trash is the recycle bin. Locked sections retain only ciphertext; content, versions, and attachments are stored in the file system.

created, modified, and deletedAt are ISO timestamps. level is the indentation level. Read calendar dates in the app’s local time zone. Numeric createdAt and updatedAt values are Unix milliseconds; booleans are 1 or 0.

Use db_sql with database="notes" to access this app’s separate database without opening a window. Tables may not exist before first use. Check sqlite_master and PRAGMA table_info first. Quote all table names with double quotes.

| Table | Business columns (SQLite type follows each name) |
|---|---|
| library | v REAL |
| notebooks | name TEXT, color TEXT, created TEXT, modified TEXT |
| sections | name TEXT, type TEXT, color TEXT, locked REAL, created TEXT, modified TEXT |
| pages | title TEXT, level REAL, created TEXT, modified TEXT |
| trash | kind TEXT, deletedAt TEXT, notebookId TEXT, sectionId TEXT, parentId TEXT |

recordId is the business identifier; records with their own id retain its original value. Locate child items without their own identifier by parent record and positionIndex order. id and revision are used only for database rows and concurrency control. scopeKey distinguishes collections or partitions. Match child items exactly using the same scopeKey and parentKey = the parent row’s rowKey; parentRecordId is the parent record identifier.

- notebooks.sections → sections
- sections.children → sections
- sections.pages → pages

details stores other nested items; relationKey identifies the owning field, scalar is a single value, and attributes holds extended scalar values. shape describes field types and order. partitions records partition versions and is excluded from business statistics.

~~~sql
SELECT title, modified FROM pages ORDER BY modified DESC LIMIT 20
~~~

Cross-app analysis requires an explicit external identifier or a unique mapping verified by the user; do not infer a match from identical names or local IDs. Aggregate amounts separately by currency. Before writing, check related records, partition versions, and business rules. Cross-app queries must read each database separately.
