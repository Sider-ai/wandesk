# Tables and cells

Create a table at the cursor and control column widths, repeating headers, and merged areas.

## Insertion point

- `app.engine.insertTable(rows, columns)` inserts a table at the current cursor position.
- Both arguments are integers: 1 to 500 rows and 1 to 32 columns.
- The underlying `app.engine.model.insertTable(rows = 2, columns = 2, availableWidth)` accepts an available width.
- Prefer the editor entry point, which calculates the available width for nested tables from the parent cell.
- A nonempty text selection is rejected. Place the cursor first.
- `app.engine.model.tableContext` indicates whether the cursor is already in a table.

## Set widths

- `app.engine.setTableProperties(patch)` applies to the current table.
- layout supports fixed and autofit; alignment supports left, center, and right.
- columns is an array of positive integers, one width per column, in twips; 1 inch is 1440 twips.
- indent is an integer in twips, from -31680 to 31680.
- width is an object containing type and value; type is auto, nil, dxa, or pct.
- dxa uses positive integer twips; each pct unit represents 0.02%, so 5000 means 100%.
- `app.engine.fitTable(mode)` accepts contents or page.

## Table operations

- `app.engine.setTableHeaderRows(count)` repeats rows starting with the first; 0 clears the setting, and count cannot exceed the total row count.
- Vertical merges may expand the header range.
- `app.engine.setCellVerticalAlignment(value)` accepts top, center, bottom, or null to clear it.
- `app.engine.mergeCells()` merges the current cell selection; `app.engine.splitCell()` splits a cell.
- `app.engine.mergeCellBelow()` attempts to merge downward.
- `app.engine.insertTableRow()` and `app.engine.insertTableColumn()` operate within a table.
- `app.engine.tabCell(1)` moves to the next cell; at the last cell it may add a row.

## Create a three-column table

```js
const e = app.engine;
if (e.model.tableContext) throw Error("Place the cursor outside the table");
if (!e.insertTable(4, 3)) throw Error("Could not insert table");
return app.overview();
```

## Configure the current three-column table

```js
const e = app.engine;
const table = e.model.tableContext?.table;
if (table?.grid.length !== 3) throw Error("Select a three-column table");
if (!e.setTableProperties({layout:"fixed", columns:[2400,3600,2400]})) throw Error("Failed to set column widths");
e.setTableHeaderRows(1);
return table.rows.length;
```

## Verify the result

1. Check that the total width fits within the text area.
2. Check repeating headers across page breaks; headers are not automatically bold.
3. Before merging, ensure the selection contains no extra data.
4. When navigating with Tab, avoid adding an empty row at the last cell.

## Source files

- `src/main.js`
- `src/engine/canvas-editor.js`
- `src/engine/model.js`
- `src/engine/cell-alignment.js`
