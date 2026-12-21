# Paper, margins, and sections

Set page orientation, columns, and header and footer distances, and find page numbering options.

## Page geometry

- `app.engine.setPageSettings(patch, options)` changes page settings.
- `app.engine.model.sectionPageSettings` reads the current section's settings.
- width, height, top, right, bottom, and left are all integer twips.
- 1 pt is 20 twips; 1 inch is 1440 twips.
- A4 portrait is 11906 × 16838, Letter is 12240 × 15840, and Legal is 12240 × 20160.
- orientation is portrait or landscape; for landscape, also specify landscape width and height.
- gutter reserves space for binding.

## Scope

- The underlying signature is `app.engine.model.setPageSettings(patch, {scope, section, breakType = "nextPage"} = {})`.
- When scope is document, settings apply to the entire document; when section, they apply to the specified section or sections touched by the selection.
- section indices start at 0. `app.engine.sectionOfPage()` returns the section number of the page containing the cursor.
- forward applies from the current position onward; selection applies only to a nonempty selection.
- The latter two scopes may insert section breaks. Use `app.engine.insertPageBreak()` for an ordinary page break.
- The default is document for a single section and section for multiple sections.

## Columns, headers, and footers

- Pass null for columns to restore a single column. Equal-width columns require count, equalWidth, space, and separator.
- count ranges from 1 to 45, space is a nonnegative integer in twips, and separator is a boolean.
- For unequal widths, entries must have count items, each with a positive integer width and a nonnegative integer space.
- header and footer are distances from the paper edge, each defaulting to 720 twips.
- `app.engine.setStoryOptions({section, firstPageDifferent, evenAndOdd, pageNumbering} = {})` updates header and footer settings in the editing session.
- firstPageDifferent applies per section; evenAndOdd applies to the document.
- pageNumbering controls the format and starting value of existing PAGE fields; it cannot insert a field from scratch.
- This method updates only the session; use the corresponding editor commands to persist page numbers and header content.

## Change the current section to A4 portrait

```js
const e = app.engine;
const ok = e.setPageSettings({width:11906,height:16838,orientation:"portrait",
  left:1440,right:1440,top:1440,bottom:1440}, {scope:"section",section:e.sectionOfPage()});
return {ok, width:e.model.sectionPageSettings.width};
```

## Set two columns throughout the document

```js
const e = app.engine;
const columns = {count:2, equalWidth:true, space:720, separator:false};
if (!e.setPageSettings({columns}, {scope:"document"})) throw Error("Failed to set columns");
return e.model.sectionPageSettings.columns;
```

## Verify the result

1. Spot-check page orientation at the beginning and end of each section.
2. Ensure margins and column spacing leave enough room for body text.
3. Check that page numbers on the first page and odd and even pages match expectations.
4. Save and reopen the document to check section breaks and page count.

## Source files

- `src/main.js`
- `src/engine/canvas-editor.js`
- `src/engine/model.js`
- `src/engine/page-settings.js`
- `src/engine/section-columns.js`
