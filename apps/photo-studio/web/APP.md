# Photo Studio (`photo-studio`)

Use `app_run` to create layered raster artwork, edit text and export images. Read canvas state through the API.

## Unified Command Registry

- **L1 shortcuts** — `await app.overview()` returns a text summary in `content`. Use `await app.undo()`, `await app.redo()` or `await app.saveToCloud(path?)` for a flattened PNG. Saving overwrites the target.
- **L2 discovery** — `app.commands()` returns `{total, groups: {group: [ids]}}`. Pass a group, comma-separated groups, `all` or `*` for `{commands: [{id, group, summary, args}]}`. Keywords search IDs, groups, summaries and argument names.
- **L2 execution** — `await app.exec(id, args?)` returns `{ok: true, id, ...result}`. Unknown IDs throw with nearby suggestions.
- `file.new` returns `document`. Insert commands return `layer`. Use `layer.id` for `layer.set`, `format.text`, `arrange.move` and `layer.remove`. Read all IDs from `layer.list` in `result`.
- `command.search` finds native editor commands. `command.run` accepts their ID and parameters and may open dialogs. `command.script` takes a ScriptHost method and positional argument array. The legacy editor, tool and script interfaces remain available.

## Constants & Direct-Build Reference (Zero-Probe)

- `file.new` defaults to Untitled, 1200 x 800 px, RGB, 72 ppi, white. Use integer sides from 1 to 8192 px and at most 24 million pixels. Background accepts `white`, `black`, `transparent` or `#rrggbb`.
- Use top-left pixel coordinates, `#rrggbb` colors and opacity 0 to 100 (default 100). `layer.create` kinds are `pixel` (default), `group`, `fill` and `text`. Arrange with `top`, `bottom`, `up` or `down`.
- `canvas.gradient` creates a pixel layer at 135 degrees from #0b1b3a to #1d4ed8. Custom stops use offsets from 0 to 1.
- `insert.rect` draws a pixel rectangle at (0, 0), canvas width by 16 px, radius 0, fill #38bdf8. Set a positive radius for rounded corners.
- `insert.text` defaults to 64 px, #ffffff and center alignment. Align with `left`, `center` or `right`. Each omitted coordinate centers the text bounds on that axis.
- `view.tool` examples include `move`, `crop`, `hand` and `zoom`. Select a pixel layer for `filter.gaussian-blur`, `filter.box-blur` or `filter.median`. Pass a radius in pixels.
- Build in one script by creating the canvas, drawing from background to foreground and saving once. For encoded bytes use `file.export` and read `result.data`.

```js
await app.exec('file.new', { name: 'Launch', width: 1200, height: 630 });
await app.exec('canvas.gradient');
await app.exec('insert.text', { text: 'Launch Day', bold: true });
await app.exec('insert.rect', { y: 614 });
return await app.exec('file.saveToCloud', { path: 'PhotoStudio/launch.png' });
```
