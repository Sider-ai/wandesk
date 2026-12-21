# Spreadsheets (`spreadsheet`)

Use `await app.exec(id, args)` inside asynchronous `app_run` code. Commands throw on failure. Read `content` for values and formula results.

## Constants & Direct-Build Reference (Zero-Probe)

- A new workbook starts with `Sheet1`. A1 addresses span columns A through XFD (16,384) and rows 1 through 1,048,576. Use `'May Sales'!B2` for names with spaces.
- `cells.write` accepts up to 10,000 cells per rectangular batch. `cells.read` accepts 2,500. Use numeric values for amounts and fractions for percentages.
- `format.cells` accepts `number_format` values `general`, `number`, `currency`, `percent`, `date`, `time`, `datetime`, `text`, `scientific`, or a custom code such as `#,##0.00`. Use `decimals` (0 to 10) and ISO `currency` codes.
- Set `bold`, `italic`, `underline`, `strikethrough`, and `wrap` with booleans. Use `font_size` (6 to 72 pt) and `#RRGGBB` or `none` for `font_color` and `fill_color`.
- `chart.create` types are `column`, `bar`, `line`, `area`, `pie`, `donut`, `scatter`, `combo`, `histogram`, `waterfall`, `radar`, `bubble`, `treemap`, `sunburst`, `boxWhisker`, `funnel`, `stock`, and `surface`.

In one `app_run`, rename the blank sheet, add any other final sheets with `sheet.manage` and `{action:"add", sheet:"Data"}`, write data, fill formulas, format, chart, and call `saveToCloud`. Skip test sheets. For existing workbooks, target the intended sheet by name.

## Monthly profit report in a new workbook

```js
await app.exec("sheet.manage", { action: "rename", sheet: "Sheet1", new_name: "Sales" });
await app.exec("cells.write", {
  start_cell: "Sales!A1",
  values: [["Month", "Revenue", "Cost", "Profit"], ["Jan", 800, 300],
           ["Feb", 950, 400], ["Mar", 1100, 420]]
});
await app.exec("cells.fill_formula", { range: "Sales!D2:D4", formula: "=B2-C2" });
await app.exec("format.cells", {
  range: "Sales!A1:D1", bold: true, fill_color: "#17365D", font_color: "#FFFFFF"
});
await app.exec("format.cells", {
  range: "Sales!B2:D4", number_format: "currency", currency: "USD", decimals: 2
});
await app.exec("format.column_width", { sheet: "Sales", columns: "A:D", width: 120 });
await app.exec("chart.create", {
  data_range: "Sales!A1:D4", type: "column", title: "Monthly sales and profit",
  anchor_cell: "Sales!F2", series_in: "columns", first_column: "categories"
});
return await app.saveToCloud("Sales.xlsx");
```

## Editing an existing workbook

- `app.overview()` gives the path, activeSheet, sheets, and history status. Use `await app.exec("cells.read", {range:"Sales!D2:D4"})` to verify calculated profit.
- `await app.saveToCloud()` uses the current XLSX path when available. `await app.exec("file.save", {path})` targets a specific path.
- `app.commands("cells,format")` lists schemas for those groups. Use `app.commands("all")` for the full registry. History shortcuts are `await app.undo()` and `await app.redo()`.

## Deep-Dive Topics (`app_help("spreadsheet", topic)`)

- [Cells and formulas](help/cells-formulas.md) (`cells-formulas`) Read and write two-dimensional data using A1 addresses, preserve identifiers, and fill formulas with relative references.
- [Cell formatting and dimensions](help/formatting.md) (`formatting`) Set fonts, number formats, borders, row heights, and column widths.
- [Worksheets and structured tables](help/sheets-tables.md) (`sheets-tables`) Switch sheets by name and turn contiguous data into a filterable table.
- [Charts and data series](help/charts.md) (`charts`) Create charts from data ranges and change legends, dimensions, and series styles by chart ID.
