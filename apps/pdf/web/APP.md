# PDF Editor (`pdf`)

Open cloud PDFs, navigate and rotate pages, add notes, and fill forms. Use `app_screenshot` to verify rendered pages.

Use `app` directly in asynchronous `app_run` code.

## Constants & Direct-Build Reference (Zero-Probe)

- Pages are 1-based and default to the current page for notes and rotation. PDF points (72 per inch) run right and up from the bottom-left origin. `x,y` position the note icon's top-left corner.
- The only annotation command is `annotate.note` with `{page?, x, y, text, color?}`. Supply nonempty text. The default sticky note color is `#f2c438`, overridable with `#RRGGBB`.
- UI defaults are highlight `#f2c438`, underline `#2d9d5c`, strikeout `#dc3c3c` and text comment `#e5322d`.
- In one `app_run`, await `file.open`, add notes by page and fill known fields with `form.fill` using `{values: {Name: "Alex"}}`. Await `file.save` and check the returned path and `dirty` flag.
- Use the UI for separate exports of page images (PNG/JPEG, default 144 dpi) or comments (XFDF/text). `file.save` takes no path or format.

## Unified Command Registry (Discover Any Feature)

PDF Editor exposes a 2-layer Command Registry (`group.action`) across six groups — `file`, `edit`, `page`, `view`, `annotate`, and `form`.

- `app.commands()` lists groups and command IDs.
- `app.commands(query)` returns parameter schemas for a group, several groups (`"page,view"`), a keyword (`"note"`), or `"all"`.
- `await app.exec(id, args)` runs a command. Page numbers start at 1. Zoom accepts factors from 0.25 to 4, `"fit"` for width, or `"page"` for the entire page.

**Rule** — Search `app.commands("<keyword>")` before claiming a feature is unsupported.

## Fast-Lane L1 Shortcuts

- `app.overview()` returns open status, path, name, page, pageCount, zoom, dirty, canUndo, and canRedo.
- `await app.openPath(path)` opens an absolute cloud path. `app.editor` is the live editor or null. Wait for `app.editor.ready` before inspecting a newly opened file.
- `await app.undo(steps?)` and `await app.redo(steps?)` use the editor's history.
- `await app.exec("form.list")` lists fields for `form.fill`. The PDF's permissions govern edits.
- `await app.editor.save()` waits for saving. Check `app.editor.dirty` afterward.

## Example (Annotate a Cloud PDF and Verify Saving)

```js
if (app.overview().dirty) throw Error("Resolve pending changes first.");
const path = "/Documents/Report.pdf";
const opened = await app.exec("file.open", { path });
if (opened.path !== path) throw Error("Check the open PDF.");
await app.exec("annotate.note", { page: 1, x: 72, y: 144, text: "Verify this figure." });
const saved = await app.exec("file.save");
if (saved.dirty) throw Error("Check the save prompt.");
return saved.path;
```

## Deep-Dive Topics (`app_help("pdf", topic)`)

- [Opening and organizing pages](help/pages.md) (`pages`) Open a cloud-drive PDF, check editor status, and rotate, duplicate, and extract pages in the page grid.
- [Text markup and annotations](help/annotations.md) (`annotations`) Highlight, underline, strike through, or add notes; save and exchange annotations.
- [Forms, saving, and export](help/forms-export.md) (`forms-export`) Distinguish filling, design, flattening, and image export; wait for drafts and saves to finish.
