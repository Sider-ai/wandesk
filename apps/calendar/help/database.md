# calendar · Business data

Schedules and calendar tasks. events stores the master event for each series. Expand occurrences using recurrence rules, exclusion dates, and single-occurrence overrides; a direct count gives the number of series. guests is the invitation list.

start, end, and due are Unix milliseconds. Expand all-day events in the local time zone. There are no monetary amounts. Read calendar dates in the application’s local date; numeric createdAt and updatedAt are Unix milliseconds, and booleans are 1 or 0.

Use db_sql with database="calendar" to access this application’s separate database without opening a window. Tables may not exist before first use. Check sqlite_master and PRAGMA table_info first. Quote all table names with double quotes.

| Table | Business columns (SQLite types follow names) |
|---|---|
| events | title TEXT, description TEXT, location TEXT, start REAL, end REAL, allDay REAL, color TEXT, ooo REAL, declined REAL, createdAt REAL, updatedAt REAL |
| tasks | title TEXT, notes TEXT, due REAL, allDay REAL, done REAL, color TEXT, createdAt REAL, updatedAt REAL |
| guests | name TEXT, email TEXT, status TEXT |
| recurrence | freq TEXT, interval REAL, count REAL, until REAL |
| exdates | scalar (single value) or attributes (extended attributes) |

recordId is the business identifier; records with their own id retain its original value. Locate child items without independent identifiers by parent record and positionIndex order. id and revision are used only for database rows and concurrency control. scopeKey distinguishes collections or partitions. Match children precisely using the same scopeKey and parentKey = parent row.rowKey; parentRecordId identifies the parent record.

- events.guests → guests
- events.recurrence → recurrence
- events.exdates → exdates

details stores other nested items; relationKey identifies the owning field, scalar holds a single value, and attributes holds extended scalar values. shape describes field types and order. partitions tracks partition versions and is excluded from business statistics.

~~~sql
SELECT title,start,end FROM events ORDER BY start LIMIT 20
~~~

Cross-app analysis requires an explicit external identifier or a unique mapping verified by the user; do not infer links from matching names or local IDs. Aggregate amounts separately by currency. Before writing, verify related records, partition versions, and business rules. Query each database separately for cross-app analysis.
