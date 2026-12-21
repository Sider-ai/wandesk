# Worksheets and Structured Tables

Switch worksheets by name and convert a contiguous data range into a table with filters.

## Find a worksheet

- `app.overview()` returns activeSheet and sheets.
- Each entry in sheets has an id and name. Use the name for the `sheet` parameter.
- `app.wb.sheet(id)` reads a worksheet by its internal ID.
- `app.env.sheetId()` identifies the current worksheet in the UI; `app.aiEnv.sheetId()` identifies it for commands.
- Use `await app.exec("file.workbook_info")` to inspect the workbook structure.
- Use `await app.exec("sheet.details", {sheet})` to inspect rules and objects outside tables.

## Manage worksheets

- `await app.exec("sheet.manage", {action, sheet})` requires an explicit worksheet name.
- For add, sheet is the new worksheet name.
- Rename with `await app.exec("sheet.manage", {action:"rename", sheet, new_name})`.
- duplicate copies a worksheet; delete removes it. Check references and authorization before deleting.
- activate switches the current worksheet. Unhide a hidden worksheet in the UI first.
- Workbook structure protection prevents adding, renaming, duplicating, and deleting worksheets.
- `view.freeze_panes` accepts sheet, rows, and columns. Supply at least one of rows or columns as a nonnegative integer. Use 0 to unfreeze.

## Create a table

- `await app.exec("table.create", {range, name, totals_row})` operates on existing data.
- range is required. The first row becomes the header, so use unique, nonempty text headings.
- name is optional. Use letters, numbers, and underscores, and avoid duplicate names and cell addresses.
- totals_row is a boolean and defaults to false. Check the space below the table before enabling it.
- The table provides filters and alternating row colors, and formulas can reference it by name.
- Chart sheets do not have editable cells.

## Add and activate a worksheet

```js
const sheet = "Sales";
await app.exec("sheet.manage",{action:"add",sheet});
await app.exec("sheet.manage",{action:"activate",sheet});
return app.overview();
```

## Convert existing data into a table

```js
const range = "Sales!A1:D12";
await app.exec("table.create",{range,name:"SalesData",totals_row:false});
return await app.exec("file.workbook_info");
```

## Check the result

1. Check the actual worksheet name after creation and explicitly activate it if necessary.
2. Check that the first row of data was not mistaken for a header.
3. Confirm that the new table range does not overlap an existing table.
4. Include worksheet names in batch tasks where possible to avoid writing to the wrong location if the user switches worksheets.

## Source files

- `src/commands.js`
- `src/lib/wandesk-app.js`
- `src/core/aitools.js`
- `src/core/workbook.js`
