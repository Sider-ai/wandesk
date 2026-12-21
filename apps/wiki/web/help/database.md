# wiki · Business data

pages is a read-only index generated from the Yjs directory; parent points to a recordId in the same table. Page content, database view content, comments, history, and media remain in files. When filtering the recycle bin, also exclude deleted ancestors. Offline edits update the index after synchronization.

created, updated, and trashed are Unix milliseconds. row marks database rows. Read calendar dates in the app’s local time zone. Numeric createdAt and updatedAt values are Unix milliseconds; booleans are 1 or 0.

Use db_sql with database="wiki" to access this app’s separate database without opening a window. Tables may not exist before first use. Check sqlite_master and PRAGMA table_info first. Quote all table names with double quotes.

| Table | Business columns (SQLite type follows each name) |
|---|---|
| pages | title TEXT, parent TEXT, order TEXT, kind TEXT, row REAL, created REAL, createdBy TEXT, updated REAL, updatedBy TEXT, trashed REAL, trashedBy TEXT, locked REAL |

recordId is the business identifier; records with their own id retain its original value. Locate child items without their own identifier by parent record and positionIndex order. id and revision are used only for database rows and concurrency control. scopeKey distinguishes collections or partitions. Match child items exactly using the same scopeKey and parentKey = the parent row’s rowKey; parentRecordId is the parent record identifier.


details stores other nested items; relationKey identifies the owning field, scalar is a single value, and attributes holds extended scalar values. shape describes field types and order. partitions records partition versions and is excluded from business statistics.

~~~sql
SELECT title, kind FROM pages WHERE parent IS NULL AND trashed IS NULL ORDER BY "order"
~~~

Cross-app analysis requires an explicit external identifier or a unique mapping verified by the user; do not infer a match from identical names or local IDs. Aggregate amounts separately by currency. Before writing, check related records, partition versions, and business rules. Cross-app queries must read each database separately.
