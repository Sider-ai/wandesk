# Opening and organizing pages

Open a cloud-drive PDF, check editor status, and rotate, duplicate, and extract pages in the page grid.

## Open

- `await app.openPath(path)` accepts a cloud-drive file path string, such as /Documents/Report.pdf.
- The entry point reads the file and passes it to the desktop open flow, returning ok, path, and name.
- Use the full filename; the opener identifies files by extension. A folder cannot be opened as a PDF.
- The PDF size limit is 100 MiB, and the internal page-count limit constant is 1000.
- PNG and JPEG files use the image import flow, with a limit of 20 MiB per image.
- Resolve unsaved changes in the current editor before opening a new file.

## Check status

- `app.editor` may be null; retrieve it again after each open.
- `await app.editor.ready` waits for loading; ready is a Promise property.
- `app.editor.name` returns the filename; the displayed title may come from document metadata.
- `app.editor.dirty` includes uncommitted drafts and saving status.
- The return value of an open request does not replace checking the actual filename and pages.
- Read `app.overview().pageCount` and `app.overview().page` after loading. Navigate with `await app.exec("page.goto", {page: 2})`.

## Organize pages

- Open Organize pages and check the target thumbnails first. With no selection, some operations apply to the current page.
- Rotate clockwise rotates 90° clockwise; Rotate counterclockwise rotates 90° counterclockwise.
- Duplicate pages places each copy after its original page and keeps the original pages selected.
- Delete pages requires at least one page to remain; check the selection before deleting.
- Extract pages removes duplicates and extracts pages in their original order; check the downloaded file separately.
- Page assembly and content copying are subject to separate permissions.
- Use `await app.exec("page.rotate", {page: 1, degrees: 90})` for clockwise rotation. Supported angles are 90 (default), -90, 180 and 270. Use the interface for deletion and extraction.

## Open and confirm the target file

```js
const path = "/Documents/Report.pdf";
if (app.editor?.dirty) throw Error("The current file has pending changes");
const r = await app.openPath(path);
const e = app.editor;
if (!e) throw Error("No editor is available");
await e.ready;
return {requested:r.name,opened:e.name};
```

## Save after organizing

```js
const e = app.editor;
if (!e) throw Error("No PDF is open");
await e.ready;
if (app.editor !== e) throw Error("The file has changed");
await e.save();
return {name:e.name,dirty:e.dirty};
```

## Check the result

1. Check the filename and first page to confirm the target.
2. Check page order and rotation against the thumbnails.
3. When extracting, check the downloaded file; the original document's dirty status does not indicate whether the download succeeded.
4. Respond to password or permission prompts in the interface first.

## Source files

- `src/main.js`
- `src/editor.js`
- `src/organize-view.js`
- `src/core/file-limits.js`
