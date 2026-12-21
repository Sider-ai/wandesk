# Themes, saving, and export

Choose a supported theme and select the appropriate cloud PPTX, PDF, or image output.

## Choose a theme

- `app.THEMES` is an object keyed by theme ID.
- `app.overview().theme` returns the current theme.
- `await app.exec("format.theme", { theme })` accepts `studio`, `cobalt`, `clay`, or `midnight`.
- Pass the key with matching case. Read the display name from the corresponding entry's name.
- Themes apply to the whole presentation. Check existing backgrounds and brand colors before applying one across multiple slides.
- Reapplying the same theme may return changed as false.

## Save to the cloud

- `await app.saveToCloud(nameOrPath)` waits for edits to finish and serializes the presentation as PPTX.
- If the argument is omitted, the current name and bound path are used.
- If only a filename is supplied, the name is cleaned and the cloud file service determines the path.
- For a path containing a slash, the .pptx extension is appended if missing.
- `await app.exec("file.save", { path, name })` prefers a nonempty path.
- On success, it returns ok, path, and name, and writes the path back to the current file.
- Autosave is normally attempted after 1400 ms without edits; it may be delayed when offline or during conflicts.

## Export options

- `app.overview().saved` requires the current revision to be saved and have a path.
- Use saveToCloud to deliver an editable source file.
- To export a PDF, select PDF document in the file export interface.
- Choose slides, notes pages, handouts, or an outline according to the audience.
- For bitmap images, select PNG pictures and check the actual slide range.
- The high-level tools have no PDF export action; passing a .pdf path still appends .pptx.

## List available themes

```js
const current = app.overview().theme;
const themes = Object.entries(app.THEMES).map(([key,t]) => ({key,name:t.name}));
return {current,themes};
```

## Apply a theme and save the current file

```js
const r = await app.exec("format.theme", { theme: "cobalt" });
if (!r.ok) throw Error(r.content);
const file = await app.saveToCloud();
return { file, saved: app.overview().saved };
```

## Check the result

1. Check text contrast on dark slides after changing colors.
2. Before saving, confirm that the current file can be updated.
3. Compare the returned path with the path in overview.
4. If further edits were made during saving, check saved again.

## Source files

- `src/wandesk-app.js`
- `src/app-tools.js`
- `src/main.js`
- `src/model.js`
- `src/export/file-tools.js`
