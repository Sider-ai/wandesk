# Cells and Formulas

Read and write two-dimensional data using A1 addresses, preserve identifiers, and fill formulas with relative references.

## Addresses and Ranges

- Use `await app.exec(id, args)` in `app_run`. Command errors throw.
- `cells.read` accepts range, include_formulas, and include_formats.
- range can be A1, B2:D12, or a range with a sheet name, such as Sales!A1:C5.
- Enclose sheet names containing spaces in single quotes, for example, `'May Sales'!B2`.
- If the sheet name is omitted, the sheet identified by `app.aiEnv.sheetId()` is used.
- include_formulas defaults to true; include_formats defaults to false.
- Each read is limited to 2,500 cells. Read large tables in chunks.

## Writing Values

- `cells.write` requires start_cell and values; start_cell specifies the top-left cell.
- values must be a nonempty two-dimensional array, with each inner array representing a row.
- Each write is limited to 10,000 cells, calculated as the number of rows multiplied by the maximum row width.
- Use number for numeric values, true or false for Boolean values, and YYYY-MM-DD strings for dates.
- null leaves a cell unchanged; an empty string clears its contents. Existing formatting is preserved.
- Strings are parsed according to entry rules. Write identifiers with leading zeros as `"'00123"`.
- For existing workbooks, preserve unrelated cells.

## Formulas

- Strings beginning with an equals sign are entered as formulas.
- `cells.fill_formula` accepts range and formula, filling the range from the formula at the top-left cell.
- Relative references change with the row and column; use $A$1 for an absolute reference.
- When writing to a merged range, place the value only in the top-left cell.
- Avoid overwriting part of an array formula's results. Protected ranges may reject changes.
- Check `cells.read` result text in `content` for formula errors.

## Write to a Verified Blank Range

```js
const values = [["ID","Quantity","Unit Price"],["'00123",2,30],["'00124",3,18]];
await app.exec("cells.write",{start_cell:"A1",values});
return await app.exec("cells.read",{range:"A1:C3"});
```

## Calculate Amounts for Two Rows

```js
await app.exec("cells.fill_formula",{range:"D2:D3",formula:"=B2*C2"});
return await app.exec("cells.read",{range:"D2:D3",include_formulas:true});
```

## Verify the Result

1. Confirm that activeSheet is the expected sheet.
2. Check the relative references in the first and last formulas.
3. Check that identifiers have not been converted to numbers.
4. If a cloud file is needed, wait for `app.saveToCloud()` and verify path.

## Source Files

- `src/commands.js`
- `src/lib/wandesk-app.js`
- `src/core/aitools.js`
- `src/core/workbook.js`
- `src/lib/doc.js`
