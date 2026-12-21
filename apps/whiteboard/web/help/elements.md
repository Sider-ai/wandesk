# Boards and objects

Create, append, update, and delete objects; check IDs and the actual number written.

## Boards

- Use `await app.exec(id, args)` in `app_run`. Command errors throw.
- `await app.exec("file.list_boards")` returns currentId and boards. Use `await app.exec("file.open", {id})` with a board ID.
- `file.overview` returns open. If no board is open, it also returns a list of available boards.
- `file.create` accepts title and items, creates and opens a board, and uses Untitled board if no title is given.
- `insert.items` accepts items and creates a board if none is open.
- Both reject batches over 200 items. Append additional batches with `insert.items`.

## Object structure

- type supports note, rect, ellipse, text, and arrow. Unknown types that are not custom shapes become note.
- Rectangles can use shape to specify outlines such as diamond, terminator, cylinder, and parallelogram.
- A custom shape name can also be used directly as type; the engine converts it to rect and shape.
- color uses a six-digit hexadecimal color prefixed with #.
- fontSize is measured in canvas pixels, rounded to an integer, and limited to 10–72.
- Ordinary text is limited to 4000 string code units; arrow labels are limited to 200.
- Omit id to generate a unique identifier. When specifying one explicitly, avoid conflicts with existing objects.

## Update and delete

- `edit.update_items` accepts an updates array; each entry must have the id of an existing object.
- You can change x, y, w, h, text, fontSize, and color; rectangles can also change shape.
- Unknown IDs throw. Check updatedIds after an update.
- `await app.exec("edit.delete_items", {ids})` requires a nonempty ID array and returns boardId, removed, and totalItems.
- Delete only verified objects. Record the board ID first to avoid operating on a different board with the same name.

## Add a decision node to the open board

```js
return await app.exec("insert.items", {items: [
  {type:"diamond", x:340, y:60, w:180, h:120, text:"Approved?", color:"#FEF08A", fontSize:20}
]});
```

## Add a note to the current board and change its color

```js
if (!app.current) throw Error("Please open a board first");
const r = await app.exec("insert.items",{items:[{type:"note",x:80,y:80,text:"Delivery date"}]});
if (app.current.id !== r.boardId || !r.added.length) throw Error("Please check the board");
const id = r.added[0].id;
return await app.exec("edit.update_items",{updates:[{id,color:"#DBEAFE"}]});
```

## Check the result

1. Check itemCount or totalItems to verify the batch size.
2. Read objects back by their returned IDs and check text and colors.
3. The file.overview summary omits shape; read app.current.items to check outlines.
4. After writing succeeds, check cloud status.

## Source files

- `src/commands.js`
- `src/main.js`
- `src/shapes.js`
- `src/geometry.js`
