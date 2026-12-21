# Sync and export

Confirm cloud sync status and export images, PDFs, and editable files by board, selection, or frame.

## Save the current board

- `app.save({outlined = false} = {})` triggers a save but does not confirm that it was written to the cloud.
- `await app.saveToCloud(title)` optionally accepts a new title; confirm the current board first.
- A nonempty title is trimmed and truncated to 120 string code units.
- `await app.exec("file.save", {title})` calls the same save entry point.
- `file.save` returns the board ID in `boardId`, while `app.saveToCloud()` returns it in `id`. Both report title, cloudSynced, and itemCount.
- saveToCloud throws if no board is open; cloudSynced may be false if cloud drive is not connected.

## Export scope

- Use Export board in the interface to export files.
- board includes the entire board; distant objects may expand its bounds.
- selection requires objects to be selected first; region requires an export region to be defined first.
- frames exports by frame; check the order and scope.
- PNG and JPEG produce bitmaps with a maximum side length of 16384 pixels.
- SVG retains selectable text and embedded images; multiple frames are arranged vertically.
- JSON can be reimported; XLSX and CSV are for tabular data.

## PDF options

- Choose Letter, Legal, Tabloid, A4, A3, or fit to content for the page size.
- Orientation can be automatic, landscape, or portrait.
- Scale options include readable detail, one page per region, or 25%, 50%, 75%, 100%, 150%, and 200%.
- Margins narrow, normal, and wide are 18, 28, and 48 pt respectively.
- raster preserves the board's pixel appearance; vector supports text selection, though font substitution may affect spacing.
- Large regions may span pages; check the estimated page count and page breaks first.

## Confirm board scope before export

```js
const b = await app.exec("file.overview");
if (!b.open) throw Error("Please open a board first");
if (b.itemCount) await app.exec("view.fit");
return {boardId:b.boardId,title:b.title,count:b.itemCount};
```

## Keep the original title and check sync

```js
const id = app.current?.id;
if (!id) throw Error("No board is open");
const saved = await app.saveToCloud();
if (id !== saved.id || !saved.cloudSynced) throw Error("Please check the cloud board");
return saved;
```

## Check the result

1. Check the board ID and title to avoid confusing boards with the same name.
2. Confirm the export scope includes connectors, labels, and necessary context.
3. Zoom in to check PDF edges, font sizes, and pagination.
4. Keep the board or JSON if further editing is needed.

## Source files

- `src/commands.js`
- `src/main.js`
- `src/features.js`
- `src/export.js`
- `src/export-sheet.js`
