# Cell Formatting and Dimensions

Set fonts, number formats, borders, row heights, and column widths.

## Format Parameters

- `await app.exec("format.cells", args)` requires args.range to be an A1 range.
- bold, italic, underline, strikethrough, and wrap accept Boolean values.
- font_size is in pt, from 6 to 72, rounded to the nearest 0.5 pt.
- font_color and fill_color use #rrggbb; pass none to restore the default text color or remove the fill.
- align accepts left, center, or right.
- vertical_align accepts top, middle, or bottom.
- borders accepts all, outer, inner, or none. Submit only the properties you want to change.

## Displaying Numbers

- number_format accepts general, number, currency, percent, date, time, datetime, text, or scientific.
- Custom format codes can be up to 255 characters long, for example `#,##0.00`.
- decimals specifies 0 to 10 decimal places for number, currency, or percent.
- currency uses an ISO currency code, such as USD, EUR, or JPY.
- To display 0.25 as 25%, keep the original value; do not multiply it by 100 first.
- Apply date formats to cells already parsed as dates.

## Row and Column Dimensions

- `await app.exec("format.column_width", {sheet, columns, width})` specifies columns.
- Use A or A:C for columns; width is 24 to 800 pixels or fit.
- `await app.exec("format.row_height", {sheet, rows, height})` specifies rows.
- Use a string such as 1 or 1:3 for rows; height is 18 to 400 pixels or fit.
- sheet is the sheet name and may be omitted. Automatic row height requires the target sheet to be currently displayed.
- For long text, set the column width and wrapping first, then fit the row height to the content.

## Format the Header and Amount Column

```js
await app.exec("format.cells",{range:"A1:D1",bold:true,fill_color:"#17365D",font_color:"#FFFFFF",align:"center"});
await app.exec("format.cells",{range:"D2:D10",number_format:"currency",currency:"USD",decimals:2});
return await app.exec("cells.read",{range:"A1:D3",include_formats:true});
```

## Adjust Column Width and Row Height

```js
await app.exec("format.column_width",{columns:"A:D",width:140});
return await app.exec("format.row_height",{rows:"1:3",height:"fit"});
```

## Verify the Result

1. Confirm that formatting affects only the target range.
2. Check values and display precision; calculate amounts using actual values.
3. Check a screenshot for narrow columns, long headings, and borders.
4. If the sheet is protected, first confirm which ranges are editable.

## Source Files

- `src/commands.js`
- `src/lib/wandesk-app.js`
- `src/core/aitools.js`
- `src/core/format.js`
- `src/core/workbook.js`
