# Named styles and lists

Apply headings, character styles, and multilevel lists using the document's actual style IDs.

## Read the current style sheet

- `app.engine.model.styles.definitions` stores definitions by style ID.
- Object keys are command arguments; display names may be localized.
- Definitions with `type` paragraph can be used for paragraphs.
- Definitions with `type` character can be used for characters.
- `app.engine.model.styles.defaultParagraph` gives the default paragraph style.
- Imported files may use custom IDs. Read the definitions again after switching files.

## Apply styles

- `app.engine.setParagraphStyle(id)` applies to selected paragraphs.
- New writing documents include `Normal` and `Heading1` through `Heading6`. For imported documents with custom IDs, request `app.exec("format.style", {listAvailable: true})`.
- Pass an empty string to restore the default paragraph style.
- `app.engine.setCharacterStyle(id)` applies to the character selection.
- `app.engine.createParagraphStyle(name, basedOn)` creates a style based on an existing paragraph style.
- `app.engine.createCharacterStyle(name, basedOn)` creates a style based on a character style.
- Direct formatting may override inherited appearance; check other paragraphs before changing a shared definition.

## Lists and levels

- `app.engine.toggleList(kind)` toggles list status for selected paragraphs.
- Use bullet for bulleted lists and number for numbered lists.
- `app.engine.changeListLevel(delta)` uses a relative level: pass 1 to move down one level or -1 to move up.
- Toggling again may remove the list. Check the current selection first.
- `app.engine.setParagraphFormat({outlineLevel: 0})` sets outline level 1.
- Outline values are integers from 0 to 9: 0 through 8 correspond to levels 1 through 9, and 9 means body text.
- Outline level and list indentation separately control the table of contents structure and numbering.

## List paragraph styles

```js
const s = app.engine.model.styles;
const ids = Object.keys(s.definitions).filter(id => s.definitions[id].type === "paragraph");
return {defaultId:s.defaultParagraph, ids};
```

## Set the current paragraph to a level 1 heading

```js
const e = app.engine;
const id = "Heading1";
if (e.model.styles.definitions[id]?.type !== "paragraph") throw Error("The document has no level 1 heading style");
e.setParagraphStyle(id);
return e.model.selectedParagraphs.map(p => p.styleId);
```

## Verify the result

1. Check every paragraph in the selection to avoid changing body text unintentionally.
2. Reapplying the same effective style may not produce a new change.
3. Changing the paragraph style resets input formatting; apply local emphasis afterward.
4. Check the outline and page appearance, then wait for saving.

## Source files

- `src/main.js`
- `src/engine/canvas-editor.js`
- `src/engine/model.js`
- `src/engine/document-themes.js`
- `src/views/editor.js`
