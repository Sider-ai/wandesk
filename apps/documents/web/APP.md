# Documents (`documents`)

Edit Word (`.docx`) documents, import Markdown, format text and paragraphs, insert tables and images, and configure page layout. The document body is rendered on Canvas; use `app.getText()` to inspect text and `app_screenshot` to verify layout.

Use `app` directly in asynchronous `app_run` code.

## Constants & Direct-Build Reference (Zero-Probe)

- New documents default to Letter portrait (612 × 792 pt, 8.5 × 11 in). A4 is 595.3 × 841.9 pt (about 8.27 × 11.69 in). Saved page defaults can override the layout.
- Normal margins default to 1 in (72 pt) all around. Narrow uses 0.5 in (36 pt) all around. Wide uses 1 in top/bottom and 2 in (144 pt) left/right.
- Body text defaults to `Normal`, Noto Sans 12 pt. For Heading 1 through Heading 6, pass `styleId` values `Heading1` through `Heading6` to `format.style`. Imported styles may differ.
- In one `app_run`, write the complete Markdown with unique table markers, replace each with `insert.table`, format by match and await `app.saveToCloud()`. Skip probe paragraphs. `writeMarkdown` discards pending edits and overwrites the target, so use a clean editor and a new or approved path.

## Unified Command Registry (Discover Any Feature)

Documents exposes a 2-layer Command Registry (`group.action`) covering all editor capabilities across 7 groups: `file`, `edit`, `format`, `insert`, `table`, `layout`, `view`.

- `app.commands()` — List all command groups and IDs (compact directory).
- `app.commands(query)` — Pass a group name (e.g. `"format"`, `"table"`, `"layout"`) or keyword (e.g. `"indent"`, `"undo"`, `"margin"`, `"color"`) to get exact parameter schemas.
- `await app.exec(id, args)` — Execute any command with human units (`cm`, `pt`, `#RRGGBB` or color names), automatic undo-stack recording, and clear error hints.

**Rule:** Never claim a capability is unsupported without calling `app.commands("<keyword>")` first.

## Fast-Lane L1 Shortcuts

- `app.overview()` — Returns `kind`, `path`, `name`, `title`, `dirty`, `canUndo`, `canRedo`.
- `await app.formatText({ match?, all?, paragraph?, font?, size?, bold?, italic?, underline?, strike?, color?, highlight?, clear? })` — Format text by match, paragraph index, or current selection (accepts `"#DC2626"`, `"DC2626"`, or `"red"`).
- `await app.formatParagraph({ match?, paragraph?, all?, align?, lineSpacing?, spaceBeforePt?, spaceAfterPt?, indentLeftCm?, indentRightCm?, firstLineIndentCm?, clear? })` — Format paragraph alignment, spacing, and indents (positive `firstLineIndentCm` = first-line indent, negative = hanging indent).
- `await app.replaceText({ query, text, all?: true })` — Find and replace while preserving formatting and undo history.
- `await app.undo(steps?)` / `await app.redo(steps?)` — Undo or redo edits.
- `await app.writeMarkdown(markdown, path)` — Replace the entire document from Markdown and save to `.docx` (always pass a cloud `path` like `"/Documents/report.docx"`).
- `await app.exec("insert.table", { data: [[...]], match?, pageBreakBefore?, headerRows?, headerShading?, headerBold? })` — Insert and populate a formatted table in one call (use a placeholder token in Markdown + `match` to place rich tables cleanly).
- `await app.insertImage(source, { widthCm?, heightCm?, alt? })` — Insert an image from cloud storage or URL.
- `await app.saveToCloud(path?, { overwrite? })` — Flush autosave or save a copy to a new cloud path.

## Example (Build, Format and Save a New Report)

```js
if (app.overview().dirty) throw Error("Save pending edits first.");
await app.writeMarkdown("# Q1 Summary\n\nRevenue grew 8%.\n\nTABLEHERE", "/Documents/Q1.docx");
await app.exec("insert.table", {
  match: "TABLEHERE", data: [["Region", "Growth"], ["West", "8%"]],
  headerRows: 1, headerShading: "#DBEAFE"
});
await app.formatText({ match: "Revenue grew 8%.", bold: true, color: "#1D4ED8" });
await app.formatParagraph({ match: "Q1 Summary", align: "center", spaceAfterPt: 12 });
return await app.saveToCloud();
```

## Deep-Dive Topics (`app_help("documents", topic)`)

- [Character and paragraph formatting](help/formatting.md) (`formatting`) Low-level engine properties for fonts, colors, alignment, and line spacing.
- [Images and dimensions](help/images.md) (`images`) Cloud/URL image insertion and pt/cm/EMU conversions.
- [Named styles and lists](help/styles.md) (`styles`) Document style IDs, headings, and multilevel lists.
- [Tables and cells](help/tables.md) (`tables`) Table creation, column widths, repeating headers, and cell merging.
- [Paper, margins, and sections](help/page-setup.md) (`page-setup`) Orientation, columns, margins, and headers/footers.
- [Cloud saving and export](help/save-export.md) (`save-export`) Autosave state, Save As, Markdown import, and text replacement.
