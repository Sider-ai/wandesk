# Character and paragraph formatting

Set fonts, sizes, colors, alignment, and line spacing for selections or subsequent input.

## Editing entry points

- `app.engine.setRunFormat(patch)` changes character properties of the current selection.
- First ensure `app.engine` exists and both readOnly and viewOnly are false.
- `app.engine.model.range` gives the start and end of the selection.
- Equal endpoints indicate a cursor; changing input formatting does not reformat existing text throughout the document.
- `app.engine.execute(action, onFailure, options, quiet = false)` commits IME composition, reflows content, and sends change notifications.
- Editing model objects directly bypasses the editing session.

## Character properties

- `fontSize` is in pt, from 1 to 1638 in increments of 0.5.
- `bold`, `italic`, and `underline` are booleans.
- `color` uses six-digit RGB, such as `"1D4ED8"`; automatic color is `"auto"`.
- `fontAscii` and `fontHAnsi` specify the ASCII and high ANSI fonts, respectively.
- `fontEastAsia` specifies the East Asian font; `fontCs` specifies the complex script font.
- The built-in font is `Noto Sans`. Other fonts depend on the environment; check fallback rendering for missing glyphs.
- Font names must contain 1 to 253 printable characters.

## Paragraphs

- `app.engine.setParagraphAlignment(side)` supports left, center, right, both, distribute, and thaiDistribute.
- Use both for justified alignment. Set paragraph direction with `app.engine.setParagraphDirection(rtl)`.
- `app.engine.setParagraphLineSpacing(value)` accepts an object containing lineRule and lineSpacing.
- auto accepts 0 to 5 times the line height; it is rounded to 1/240 of a line only when encoded.
- exact sets a fixed line height, and atLeast sets a minimum; both accept 0 to 600 pt in increments of 0.05.
- Pass null to clear direct line spacing and restore inheritance.
- Prefer atLeast for paragraphs containing images to avoid clipping from fixed line height.

## Emphasize selected text

```js
const e = app.engine;
if (!e || e.readOnly || e.viewOnly) throw Error("Open an editable document");
const [a,b] = e.model.range;
if (a === b) throw Error("Select some text first");
e.setRunFormat({fontSize: 14, bold: true, color: "1D4ED8"});
return app.overview();
```

## Format body paragraphs

```js
const e = app.engine;
e.setParagraphAlignment("both");
const ok = e.setParagraphLineSpacing({lineRule:"auto", lineSpacing:1.5});
return {ok, range:e.model.range};
```

## Verify the result

1. Check whether the range crosses a paragraph end.
2. Some editor wrapper methods return no value; use the toolbar and a screenshot to confirm the font size.
3. Formatting does not change plain text, so text equality cannot confirm that formatting took effect.
4. Wait for `app.doc.flush()` when you need to confirm persistence.

## Source files

- `src/main.js`
- `src/engine/canvas-editor.js`
- `src/engine/model.js`
- `src/engine/formatting.js`
- `src/engine/font-families.js`
- `src/engine/line-spacing.js`
