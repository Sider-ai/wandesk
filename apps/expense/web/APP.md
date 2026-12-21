# Expense (`expense`)

## Unified Command Registry

Use `app_run(app_id="expense", code)` in an open window. L2 groups include project, category, expense, report, view.
- `app.commands()` returns the count and IDs by group. Pass a group or comma-separated groups for argument schemas, a keyword to search, or `"*"` for all schemas.
- `await app.exec(id, args)` returns `{ ok: true, id, ...result }`. The outer ID identifies the command. Unknown IDs throw with nearby suggestions.
- Use `project.overview` for a snapshot and `view.open` with `{ page: "home" }` to navigate.

For direct database access without a window, read [help/database.md](help/database.md) before using `db_sql` with `database="expense"`.

## L1 shortcuts

- `await app.overview()`, `listCategories()`, `addCategory(data)`, `await app.listExpenses()`, `addExpense(data)`, `updateExpense(id, patch)`, `deleteExpense(id)`.
- `listReports()`, `createReport(data)`, `updateReport(id, patch)`, `setReport(expenseIds, reportId)`, `transitionReport(id, to)` and `app.store`. Await all writes.

## Constants & Direct-Build Reference (Zero-Probe)

- Provide numeric `amount` in major units, rounded to two decimals. Defaults are today in YYYY-MM-DD format, USD, no category and no report. Pass `currency` explicitly for other currencies.
- Initial category IDs are `meals`, `travel`, `lodging`, `transport`, `office`, `software`, `entertainment` and `other`. Custom categories default to icon `tag` and slot 1.
- Reports start in `draft`. Use `report.assign` with `expenseIds` and `reportId` while editable. Set `reportId` to null to detach.
- `report.transition` moves one step at a time from `draft` to `submitted`, `approved`, then `reimbursed`. Only submitted reports can return to draft.
- Record an expense, attach it to a new draft and read totals by currency in one run.

```js
const { expense } = await app.exec('expense.add', { merchant: 'City Rail', amount: 42 });
const { report } = await app.exec('report.create', { title: 'Client visit' });
await app.exec('report.assign', { expenseIds: [expense.id], reportId: report.id });
return await app.exec('report.totals', { id: report.id });
```
