# tasks · Business data

To-dos and lists. tasks.listId corresponds to lists. Archived completed records are in archive; deleted contains synchronization deletion markers.

due is a date, dueTime is local time, reminder is the number of minutes in advance, and completedAt is Unix milliseconds. Read calendar dates in the app’s local time zone. Numeric createdAt and updatedAt values are Unix milliseconds; booleans are 1 or 0.

Use db_sql with database="tasks" to access this app’s separate database without opening a window. Tables may not exist before first use. Check sqlite_master and PRAGMA table_info first. Quote all table names with double quotes.

| Table | Business columns (SQLite type follows each name) |
|---|---|
| envelopes | v REAL, rev REAL, epoch TEXT, epochAt REAL, at REAL, device TEXT |
| groups | scalar (single value) or attributes (extended properties) |
| lists | name TEXT, icon TEXT, slot REAL, order REAL, createdAt REAL, updatedAt REAL |
| tasks | title TEXT, listId TEXT, notes TEXT, due TEXT, dueTime TEXT, reminder REAL, priority REAL, done REAL, completedAt REAL, recurringOf TEXT, order REAL, createdAt REAL, updatedAt REAL |
| archive | title TEXT, listId TEXT, notes TEXT, due TEXT, dueTime TEXT, reminder REAL, priority REAL, done REAL, completedAt REAL, recurringOf TEXT, order REAL, createdAt REAL, updatedAt REAL |
| subtasks | title TEXT, done REAL |
| deleted | at REAL, deletedAt REAL |

recordId is the business identifier; records with their own id retain its original value. Locate child items without their own identifier by parent record and positionIndex order. id and revision are used only for database rows and concurrency control. scopeKey distinguishes collections or partitions. Match child items exactly using the same scopeKey and parentKey = the parent row’s rowKey; parentRecordId is the parent record identifier.

- envelopes.data → groups
- groups.lists → lists
- groups.tasks → tasks
- groups.deleted → deleted
- tasks.subtasks → subtasks
- archive.subtasks → subtasks

details stores other nested items; relationKey identifies the owning field, scalar is a single value, and attributes holds extended scalar values. shape describes field types and order. partitions records partition versions and is excluded from business statistics.

~~~sql
SELECT listId,count(*) FROM tasks WHERE done=0 GROUP BY listId
~~~

Cross-app analysis requires an explicit external identifier or a unique mapping verified by the user; do not infer a match from identical names or local IDs. Aggregate amounts separately by currency. Before writing, check related records, partition versions, and business rules. Cross-app queries must read each database separately.
