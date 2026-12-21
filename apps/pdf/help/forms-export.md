# Forms, saving, and export

Distinguish filling, design, flattening, and image export; wait for drafts and saves to finish.

## Filling and design

- Use `await app.exec("form.list")` for unknown field names. Fill known fields together with `await app.exec("form.fill", {values: {Name: "Alex", City: "Paris"}})`.
- After opening a file, await `app.editor.ready`, then fill in the form controls on the page.
- Filling and field design permissions are separate; being able to enter values does not imply permission to change field structure.
- The design panel can add Text field, Check box, and Radio button.
- Other options include Dropdown, List box, Date field, Button, and Signature field.
- Buttons and signature fields cannot be used as ordinary text inputs.
- After automatic detection, check field types, positions, names, and Tab order.

## Saving

- `app.editor.dirty` covers form drafts, image adjustments, text and sticky note edits, and more.
- `await app.editor.save()` takes no arguments; if a save is in progress, it first waits for that operation.
- If changes remain, the save process waits for page operations and completes drafts.
- Normal autosave waits 1300 milliseconds; initialization, busy, saving, and similar states prevent scheduling.
- If saving the same revision fails, check the message and retry manually.
- Saving may require confirming a destination or saving a copy. After handling the dialog, check dirty again.
- Keep the editor object as the receiver when calling save; destructuring it would lose this.

## Output options

- To keep a fillable version, save the original PDF first, then flatten a copy.
- Flatten turns selected form fields or annotations into fixed page content.
- Flattened fields can no longer be filled in; check the state and selection.
- Page images can be exported as PNG or JPEG.
- Resolution options are 72, 144, and 300 dpi; the default is 144 dpi.
- Image output is for viewing; forms cannot be edited in it.
- The public save method accepts neither a file type nor a save-as path.

## Check the completed file

```js
const e = app.editor;
if (!e) throw Error("Please open the form");
await e.ready;
return {file:e.name,pending:e.dirty};
```

## Save and check for remaining changes

```js
const e = app.editor;
if (!e) throw Error("Please open a PDF first");
await e.ready;
if (app.editor !== e) throw Error("The current file has changed");
await e.save();
if (e.dirty) throw Error("Please check the save prompt");
return e.name;
```

## Check the result

1. Check entered values, checkbox states, and displayed dates.
2. Confirm the intended file was saved, especially if the original is not writable.
3. Check the flattening result on the copy and retain the original form.
4. Check the resolution, page count, and clarity of exported images.

## Source files

- `src/main.js`
- `src/editor.js`
- `src/form-layer.js`
- `src/core/form-draft.js`
