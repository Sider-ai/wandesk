# Text markup and annotations

Highlight, underline, strike through, or add notes; save and exchange annotations.

## Confirm the annotation target

- Check `app.editor.name` against the file to be reviewed.
- Wait for pages to load with `await app.editor.ready` before selecting text.
- The Add comments panel offers Sticky note, Highlight text, Add text comment, and other actions.
- Text markup requires selectable text. Use a sticky note to mark a location on a scanned page without a text layer.
- Tools are subject to annotation permissions; check file permissions if the file is read-only.
- Use `await app.exec("annotate.note", {page: 1, x: 72, y: 144, text: "Review"})` for sticky notes. Coordinates are PDF points from the bottom left. Use the interface for text markup.

## Markup modes

- Highlight maps to highlight, writes the Highlight subtype, and defaults to an opacity of 0.32.
- Underline maps to underline, writes the Underline subtype, and has an opacity of 1.
- Strikethrough maps to strikeout, writes the StrikeOut subtype, and has an opacity of 1.
- These are mappings between interface modes and internal markup, not parameters for save.
- After selecting text, check the marked range; on multi-column pages, check for unintended selection across columns.
- Strikethrough changes only the markup appearance; the original text remains.
- Finish editing a sticky note after entering it, then check the comments panel.

## Exchange annotations

- Export comments (XFDF) under Share comments downloads an .xfdf file.
- Comment summary exports plain text with a filename ending in comments.txt.
- The Import comments… file picker accepts .xfdf, .xml, and .fdf files.
- The import size limit is 50 MiB. Check the original PDF version and page order before importing.
- The interface displays a message when there are no annotations to export.
- Before exporting, the editor waits for the current task to finish and commits drafts.
- `await app.editor.save()` saves the PDF file itself.

## Record status before reviewing

```js
const e = app.editor;
if (!e) throw Error("Please open the file to review first");
await e.ready;
return {name:e.name,dirty:e.dirty};
```

## Wait for saving after annotating

```js
const e = app.editor;
if (!e) throw Error("No file is open");
await e.ready;
if (e !== app.editor) throw Error("The file has changed");
await e.save();
return {name:e.name,pending:e.dirty};
```

## Check the result

1. Return to the annotated pages and check the text positions.
2. dirty includes pending sticky notes and save status; it cannot be used to count annotations.
3. Check the entries in the comments panel and the exported file.
4. Make sure there are no unsaved changes before reopening the file.

## Source files

- `src/main.js`
- `src/editor.js`
- `src/core/highlight.js`
- `src/core/annotation-xfdf.js`
- `src/text-selection.js`
