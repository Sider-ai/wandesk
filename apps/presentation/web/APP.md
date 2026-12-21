# Presentations (`presentation`)

Edit PowerPoint (`.pptx`) decks, arrange slide objects, and insert native charts and cloud images. Use `slide.read` to inspect object IDs and `app_screenshot` to check for overlap or text overflow.

Use `app` directly in asynchronous `app_run` code.

## Unified Command Registry (Discover Any Feature)

Commands use `group.action` across seven groups — `file`, `edit`, `slide`, `insert`, `format`, `arrange`, and `view`.

- `app.commands()` lists groups, counts, and command IDs.
- `app.commands("insert")` or `app.commands("slide,arrange")` returns summaries and argument schemas. Use `"all"` or `"*"` for every command.
- `app.commands("series")` searches IDs, groups, summaries, and argument names. Search before assuming a feature is unavailable.
- `await app.exec(id, args)` returns `{ ok: true, id, ...result }`. Unknown IDs suggest nearby commands. Tool results include `content` and `changed`.

Use 1-based slide numbers, inches for placement, points for font sizes, and six-digit hex colors. Run `edit.select` with `{ slide, ids }` before aligning or grouping objects.

## Canvas & Theme Constants (Zero-Probe Reference)

- **Default slide size**: 16:9 widescreen **`13.333 × 7.5 in`** (safe content area: `x: 0.6..12.7`, `y: 0.5..7.0`; `1 in = 914400 EMU`).
- **Built-in themes** (`await app.exec("format.theme", { theme })`):
  - `studio`: bg `#f5f3ee`, ink `#202420`, accent `#315c48`, muted `#62685e`, panel `#dce5da`
  - `cobalt`: bg `#f0f4fc`, ink `#15284b`, accent `#245ce0`, muted `#506581`, panel `#dbe5fa`
  - `clay`: bg `#fcf1eb`, ink `#44251f`, accent `#ad4930`, muted `#76594e`, panel `#efd8cc`
  - `midnight` (dark): bg `#18222b`, ink `#f1f5ee`, accent `#b9d8a0`, muted `#bcc8ca`, panel `#2c3b45`
- **Slide layouts** (`await app.exec("slide.add", { layout, position?, title?, body?, columns?, kicker?, footer?, notes? })`): `"title"`, `"content"`, `"section"`, `"columns"` (1–3 `{ heading, body? }`), `"blank"`.
- **Direct build workflow**: Pick a theme, build all slides + shapes/tables/charts in ONE `app_run` script, delete the initial blank slide if unused, call `await app.saveToCloud("/Documents/Deck.pptx")`, and verify once with `app_screenshot`. Do not build throwaway test slides to probe geometry.

## Fast-Lane L1 Shortcuts

- `app.overview()` reports the file path, save state, slide count, zero-based slide index, theme, snapshot, `canUndo`, and `canRedo`.
- `await app.addChart({ slide, kind, categories, series, x, y, w, h })` inserts an editable chart. You can also pass a native `spec`.
- `await app.addImage("/Pictures/photo.png", { slide, x, y, w, h, fit: "contain" })` reads a cloud image. Both media shortcuts default to the current slide, return `shapeId`, and record one undo step each.
- `await app.undo(steps?)` and `await app.redo(steps?)` return the actual step count and updated history flags.
- `await app.saveToCloud(nameOrPath?)` saves the PPTX and returns its cloud path.
- `app.P`, `app.pres`, and the zero-based `app.slides` array remain available for low-level operations.

## Example (Append a Chart Slide and Save)

```js
const slide = app.slides.length + 1;
await app.exec("slide.add", { position: slide, layout: "blank" });
await app.addChart({
  slide, kind: "column", title: "Revenue", categories: ["Q1", "Q2"],
  series: [{ name: "Revenue", values: [12, 18] }],
  x: 1, y: 1, w: 8, h: 5,
});
await app.exec("edit.select", { slide });
return await app.saveToCloud();
```

## Deep-Dive Topics (`app_help("presentation", topic)`)

- [Slide order and layouts](help/slides-layout.md) (`slides-layout`) Choose layouts and move slides.
- [Shapes, text, and tables](help/shapes-text.md) (`shapes-text`) Position objects and edit text by ID.
- [Images and native charts](help/media-charts.md) (`media-charts`) Inspect image bytes and chart series.
- [Themes, saving, and export](help/themes-export.md) (`themes-export`) Choose themes and export formats.
