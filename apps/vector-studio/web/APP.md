# Vector Studio (`vector-studio`)

Use `app_run` to build editable vector artwork from SVG, style selections and export the result.

## Unified Command Registry

- **L1 shortcuts** — `app.overview()` reports open documents, first artboard dimensions and layer counts. Use `await app.undo()`, `await app.redo()` and `await app.saveToCloud(path?)`. Saving writes SVG and overwrites the target.
- **L2 discovery** — `app.commands()` returns `{total, groups: {group: [ids]}}`. Pass a group, comma-separated groups, `all` or `*` for `{commands: [{id, group, summary, args}]}`. Keywords search IDs, groups, summaries and argument names.
- **L2 execution** — `await app.exec(id, args?)` returns `{ok: true, id, ...result}`. Unknown IDs throw with nearby suggestions.
- `canvas.artboards` returns positions and sizes. `layer.list` returns layer IDs. Use `select.all` before selection commands such as `arrange.group` or `format.paint`. Undo and redo require available history.
- Existing `app.newDocument(opts)`, `app.importSvg(svgText, opts)`, `app.addSvgNodes(svgText)`, `app.exportSvg(opts)` and `app.app` remain available.

## Constants & Direct-Build Reference (Zero-Probe)

- `file.new` defaults to one 612 x 792 pt artboard, one layer, RGB, 72 ppi and zero bleed. Artboards use `{x,y,w,h}`. Export indices start at 0.
- `file.importSvg` opens an editable document in px. Specify numeric width and height and a matching viewBox with the origin at the top left. `insert.svg` places additional artwork at the view center.
- Artwork types include `layer`, `group`, `path`, `compound`, `text`, `image` and `instance`. SVG shapes include rect, circle, ellipse, line, polygon, polyline and path.
- Native paint defaults to #ffffff fill, #000000 stroke, stroke width 1 and opacity 1. `format.paint` takes `#rrggbb` or null for fill and stroke, and opacity from 0 to 1. Use SVG attributes for explicit import styles.
- `view.tool` IDs include `selection`, `direct-selection`, `pen`, `rectangle`, `rounded-rectangle`, `ellipse`, `polygon`, `star` and `zoom`. `effect.set` replaces selected objects' effects with `blur`, `feather` (radius defaults to 4) or `none`.
- Build in one script by importing a complete SVG and saving once. Import creates the document. For markup in memory use `file.exportSvg` and read `svg`.

```js
const svgText = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400" viewBox="0 0 800 400">
  <rect width="800" height="400" fill="#0f172a"/>
  <circle cx="150" cy="200" r="70" fill="#38bdf8"/>
  <text x="260" y="218" font-size="54" fill="#ffffff">Launch Day</text>
</svg>`;
await app.exec('file.importSvg', { svgText, name: 'Launch' });
return await app.exec('file.saveToCloud', { path: 'VectorStudio/launch.svg' });
```
