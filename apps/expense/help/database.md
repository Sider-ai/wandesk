# expense · Business data

Expenses link to categories and expense reports through categoryId and reportId; statementLineId points to an imported bank transaction. receiptPath locates the receipt.

Amounts are in the currency’s major unit. Read calendar dates in the application’s local date; numeric createdAt and updatedAt are Unix milliseconds, and booleans are 1 or 0.

Use db_sql with database="expense" to access this application’s separate database without opening a window. Tables may not exist before first use. Check sqlite_master and PRAGMA table_info first. Quote all table names with double quotes.

| Table | Business columns (SQLite types follow names) |
|---|---|
| categories | name TEXT, color TEXT, icon TEXT |
| months | scalar (single value) or attributes (extended attributes) |
| expenses | date TEXT, merchant TEXT, amount REAL, currency TEXT, categoryId TEXT, paymentMethod TEXT, notes TEXT, tax REAL, receiptPath TEXT, receiptMime TEXT, receiptName TEXT, reportId TEXT, reconciled REAL, reconciledAt REAL, statementLineId TEXT, createdAt REAL |
| reports | name TEXT, title TEXT, status TEXT, createdAt REAL, submittedAt REAL |
| statements | date TEXT, description TEXT, amount REAL, currency TEXT, expenseId TEXT |
| items | name TEXT, description TEXT, amount REAL, qty REAL, price REAL |

recordId is the business identifier; records with their own id retain its original value. Locate child items without independent identifiers by parent record and positionIndex order. id and revision are used only for database rows and concurrency control. scopeKey distinguishes collections or partitions. Match children precisely using the same scopeKey and parentKey = parent row.rowKey; parentRecordId identifies the parent record.

- expenses.items → items

details stores other nested items; relationKey identifies the owning field, scalar holds a single value, and attributes holds extended scalar values. shape describes field types and order. partitions tracks partition versions and is excluded from business statistics.

~~~sql
SELECT currency,categoryId,SUM(amount) FROM expenses GROUP BY currency,categoryId
~~~

Cross-app analysis requires an explicit external identifier or a unique mapping verified by the user; do not infer links from matching names or local IDs. Aggregate amounts separately by currency. Before writing, verify related records, partition versions, and business rules. Query each database separately for cross-app analysis.
