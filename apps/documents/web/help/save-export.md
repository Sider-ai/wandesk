# Cloud saving and export

Check autosave status and distinguish saving a Word copy, importing a whole document, and replacing text.

## Autosave

- `app.overview()` provides information including path, name, and dirty.
- `app.doc.status` can be saved, unsaved, saving, error, or offline.
- After the first edit, a new document is automatically created in the app folder; existing writable documents are usually saved to their original path.
- The save delay is three times the duration of the last save, limited to 1500 to 30000 milliseconds.
- Continuous editing also has a scheduling limit. Saving may wait longer while offline or during IME composition.
- `await app.doc.flush()` waits for pending changes and version snapshots to be written; handle exceptions on failure.

## Save a copy and switch files

- `await app.saveAs(path, {overwrite = true} = {})` saves the current document and switches its bound path.
- Relative names are prefixed with /Documents/; .docx is appended if there is no extension.
- Overwriting is allowed by default; explicitly pass false to preserve an existing destination file.
- A successful result includes ok, path, name, size, and images; size is in bytes.
- `await app.openPath(path)` opens a file; `await app.reopen(path)` reloads it.
- Flush before switching, then retrieve app.doc and app.engine again.

## Import and text replacement

- `await app.writeMarkdown(markdown, path)` processes embedded images before writing.
- A .docx target is imported into the editor and immediately saved over the target. Previous edits may be lost.
- A .md target is written as text and reloaded. Do not rely on changing the extension to convert a file to PDF.
- `await app.readFile(path)` returns path and text, suitable for .md or .txt files.
- `await app.replaceInFile(replacements, path)` accepts a single object or an ordered array.
- Each item contains find, replace, and optional all. By default all exact matches are replaced; false replaces only the first.
- An empty find is skipped, and the file is not rewritten if content is unchanged.
- For PDF, use Print / Save as PDF in the interface.

## Wait for current edits to be saved

```js
const doc = app.doc;
if (!doc) throw Error("No document is open");
await doc.flush();
return {status:doc.status, ...app.overview()};
```

## Save a copy and verify its path

```js
const path = "/Documents/Monthly Report Copy.docx";
const r = await app.saveAs(path, {overwrite:false});
return {path:r.path, size:r.size, active:app.path};
```

## Verify the result

1. Check the destination name before saving to avoid overwriting.
2. Check that the returned path matches the current bound path.
3. Check failedImages for bulk imports, and changed and stats for text replacements.
4. If saving fails, keep the window and current edits open, then check again after reconnecting.

## Source files

- `src/main.js`
- `src/engine/canvas-editor.js`
- `src/lib/doc.js`
- `src/lib/cloud.js`
