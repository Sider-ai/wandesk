# Slide order and layouts

Choose a title, content, columns, or blank layout; insert and move slides; and verify slide numbers.

## Slide numbers

- `app.overview().slideIndex` is the zero-based index of the current slide.
- `app.P.getSlides(app.pres)` returns slides in their current order.
- `await app.exec("file.outline")` retrieves an overview of the presentation and its slide dimensions.
- In `await app.exec("slide.read", { slide })`, slide numbers start at 1; omit `slide` to read the current slide.
- `await app.exec("edit.select", { slide, ids })` navigates to a slide and can select objects.
- Recheck the order after adding or deleting slides to avoid using outdated slide numbers.

## Adding slides

- `await app.exec("slide.add", args)` takes `layout` and an optional `position`.
- position ranges from 1 to the current slide count plus 1; it defaults to after the current slide. The tool supports up to 300 slides.
- The title layout uses title and body for the main title and subtitle.
- The content layout uses title and body for the heading and body text; newlines separate paragraphs.
- Use section as a section divider; blank retains only the background.
- columns requires a columns array of 1 to 3 items, each with a heading and optional body.
- kicker is a short label above the title, footer is the footer, and notes are speaker notes.

## Managing slides

- `slide.duplicate` takes `slide` and an optional `position`, defaulting to immediately after the original.
- `slide.move` takes `slide` and the destination slide number `to`.
- `slide.delete` takes an array of slide numbers, `slides`; at least one slide must remain.
- `slide.notes` takes `slide` and a `notes` string.
- `slide.properties` targets slides using a `slides` array or `all: true`.
- `hidden` controls whether slides are skipped during the show; `background` is `#RRGGBB`.
- `transition` supports `none`, `fade`, `push`, and `zoom`.

## Append a two-column comparison

```js
const position = app.slides.length + 1;
const columns = [{ heading: "Last month", body: "Completed research" }, { heading: "This month", body: "Begin delivery" }];
const r = await app.exec("slide.add", { layout: "columns", position, title: "Progress", columns });
if (!r.ok) throw Error(r.content);
return await app.exec("slide.read", { slide: position });
```

## Add speaker notes to the current slide

```js
const slide = app.overview().slideIndex + 1;
const r = await app.exec("slide.notes", { slide, notes: "First explain the methodology, then review the two data sets." });
if (!r.ok) throw Error(r.content);
return await app.exec("slide.read", { slide });
```

## Verify the result

1. The tool returns ok, changed, and a string content.
2. Check the slide count and order before deciding whether to delete the original blank slide.
3. Check a screenshot for clipped long titles and column text.
4. Check notes and slideshow visibility in the current slide order.

## Source files

- `src/wandesk-app.js`
- `src/app-tools.js`
- `src/model.js`
- `src/main.js`
