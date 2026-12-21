# Shapes, text, and tables

Position objects in inches, set font sizes and outlines in points, and edit text by ID.

## Positioning

- `await app.exec("insert.text", { slide, text, x, y, w, h, size?, bold?, color?, align? })` adds a text box.
- The origin is at the top left; x increases to the right and y downward. Default 16:9 canvas is `13.333 × 7.5 in`.
- `app.P.getSlideSize(app.pres)` returns dimensions in EMU; 1 inch equals 914400 EMU.
- w and h must be at least 0.05 inches and at most three times the corresponding slide dimension.
- `insert.line` uses `x1, y1, x2, y2` for endpoints; `width` is in pt and `arrow` is a boolean.
- `slide.read` lists object IDs in `content`; pass the ID along with `slide` when editing.
- `setShapePosition(shape, x, y)` takes three positional arguments: shape, finite numeric x in EMU, and finite numeric y in EMU. Never pass an object for the coordinates.

## Shapes

- `await app.exec("insert.shape", args)` requires `shape, x, y, w, h`; `slide` and `text` are optional.
- Common shapes include `rect`, `roundRect`, `ellipse`, `triangle`, `rtTriangle`, and `diamond`.
- Other shapes include `pentagon`, `hexagon`, `octagon`, `star5`, `heart`, `cloud`, `plus`, and `wedgeRectCallout`.
- Arrows include `rightArrow`, `leftArrow`, `upArrow`, `downArrow`, `leftRightArrow`, and `chevron`.
- `fill` and `outline_color` accept `#RRGGBB` or `none`; `outline_width` is in pt.
- `insert.table` takes `rows` as a two-dimensional array of text (up to 60 rows × 20 columns); `header_row` defaults to `true`.

## Text

- `edit.set_text` takes `slide, id, text`; newlines create paragraphs. Use `edit.set_table_cells` for table text.
- `format.text` takes `slide`, an `ids` array, and formatting parameters.
- font is a font name of 1 to 64 characters; size is 1 to 400 pt, to 0.1 pt precision.
- color takes #RRGGBB; bold, italic, underline, and strikethrough are booleans.
- align accepts left, center, right, or justify.
- vertical_align accepts top, middle, or bottom; list accepts bullet, number, or none.
- Text does not automatically shrink to fit its box. Allow approximately the font size multiplied by 1.2 and divided by 72 inches per line.

## Place a title on the current slide

```js
const slide = app.overview().slideIndex + 1;
const r = await app.exec("insert.text", { slide, x: 0.7, y: 0.4, w: 8, h: 0.8, text: "Product roadmap", size: 32, bold: true });
if (!r.ok) throw Error(r.content);
return await app.exec("slide.read", { slide });
```

## Place a process node

```js
const slide = app.overview().slideIndex + 1;
const r = await app.exec("insert.shape", { slide, shape: "roundRect", text: "Delivery",
  x: 1, y: 2, w: 2.6, h: 1, fill: "#DDEAFE", outline_color: "#2255AA" });
if (!r.ok) throw Error(r.content);
return r.content;
```

## Verify the result

1. Check that the target area is clear.
2. Distinguish a single id from an ids array.
3. Check line breaks, centering, and font substitution.
4. Confirm in a screenshot that shapes do not obscure existing content.

## Source files

- `src/wandesk-app.js`
- `src/app-tools.js`
- `src/model.js`
