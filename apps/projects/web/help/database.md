# projects · Business data

The projects index corresponds to boards.recordId; tasks.parentRecordId points to the project. columnId references columns in the same project. Tasks with a non-null deletedAt are deleted.

There are no monetary amounts. Due dates are calendar dates. Read calendar dates in the app’s local time zone. Numeric createdAt and updatedAt values are Unix milliseconds; booleans are 1 or 0.

Use db_sql with database="projects" to access this app’s separate database without opening a window. Tables may not exist before first use. Check sqlite_master and PRAGMA table_info first. Quote all table names with double quotes.

| Table | Business columns (SQLite type follows each name) |
|---|---|
| projects | name TEXT, color TEXT, sample REAL, createdAt REAL |
| trash | name TEXT, color TEXT, deletedAt REAL |
| templates | name TEXT, createdAt REAL |
| boards | name TEXT, color TEXT, createdAt REAL, updatedAt REAL |
| tasks | title TEXT, columnId TEXT, description TEXT, due TEXT, dueDate TEXT, order REAL, done REAL, createdAt REAL, updatedAt REAL, deletedAt REAL |
| columns | name TEXT, title TEXT, order REAL, wipLimit REAL |
| labels | name TEXT, color TEXT |
| attachments | name TEXT, path TEXT, type TEXT, size REAL |
| comments | text TEXT, createdAt REAL |
| checklist | title TEXT, done REAL |

recordId is the business identifier; records with their own id retain its original value. Locate child items without their own identifier by parent record and positionIndex order. id and revision are used only for database rows and concurrency control. scopeKey distinguishes collections or partitions. Match child items exactly using the same scopeKey and parentKey = the parent row’s rowKey; parentRecordId is the parent record identifier.

- boards.tasks → tasks
- boards.columns → columns
- boards.labels → labels
- tasks.attachments → attachments
- tasks.comments → comments
- tasks.checklist → checklist

details stores other nested items; relationKey identifies the owning field, scalar is a single value, and attributes holds extended scalar values. shape describes field types and order. partitions records partition versions and is excluded from business statistics.

~~~sql
SELECT parentRecordId,columnId,count(*) FROM tasks WHERE deletedAt IS NULL GROUP BY parentRecordId,columnId
~~~

Cross-app analysis requires an explicit external identifier or a unique mapping verified by the user; do not infer a match from identical names or local IDs. Aggregate amounts separately by currency. Before writing, check related records, partition versions, and business rules. Cross-app queries must read each database separately.
