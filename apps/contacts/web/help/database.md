# contacts · Business data

Address book. Each contact can have multiple email addresses, phone numbers, and addresses. Cross-app links require explicit identifiers, such as email addresses, verified to be unique on both sides.

There are no monetary amounts. Birthdays use the original calendar date. Read calendar dates in the application’s local date; numeric createdAt and updatedAt are Unix milliseconds, and booleans are 1 or 0.

Use db_sql with database="contacts" to access this application’s separate database without opening a window. Tables may not exist before first use. Check sqlite_master and PRAGMA table_info first. Quote all table names with double quotes.

| Table | Business columns (SQLite types follow names) |
|---|---|
| contacts | firstName TEXT, lastName TEXT, nickname TEXT, company TEXT, jobTitle TEXT, birthday TEXT, notes TEXT, photoPath TEXT, favorite REAL, createdAt REAL, updatedAt REAL |
| emails | label TEXT, value TEXT |
| phones | label TEXT, value TEXT |
| addresses | label TEXT, country TEXT, street TEXT, street2 TEXT, city TEXT, state TEXT, postalCode TEXT, poBox TEXT |
| urls | label TEXT, value TEXT |

recordId is the business identifier; records with their own id retain its original value. Locate child items without independent identifiers by parent record and positionIndex order. id and revision are used only for database rows and concurrency control. scopeKey distinguishes collections or partitions. Match children precisely using the same scopeKey and parentKey = parent row.rowKey; parentRecordId identifies the parent record.

- contacts.emails → emails
- contacts.phones → phones
- contacts.addresses → addresses
- contacts.urls → urls

details stores other nested items; relationKey identifies the owning field, scalar holds a single value, and attributes holds extended scalar values. shape describes field types and order. partitions tracks partition versions and is excluded from business statistics.

~~~sql
SELECT c.recordId,c.company,e.value FROM contacts c JOIN emails e ON c.rowKey=e.parentKey AND c.scopeKey=e.scopeKey
~~~

Cross-app analysis requires an explicit external identifier or a unique mapping verified by the user; do not infer links from matching names or local IDs. Aggregate amounts separately by currency. Before writing, verify related records, partition versions, and business rules. Query each database separately for cross-app analysis.
