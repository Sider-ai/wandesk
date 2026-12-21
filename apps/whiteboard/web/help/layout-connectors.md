# Layout and connectors

Place nodes using canvas coordinates and calculate horizontal, vertical, and reverse arrows.

## Node geometry

- `await app.exec("insert.items", {items})` adds nodes in board coordinates.
- x and y use unscaled canvas pixels, positive to the right and down, rounded to integers.
- For ordinary objects, w and h are width and height, at least 40 × 24.
- Text defaults to 320 × 48; other non-arrow objects default to 220 × 140.
- When x is omitted, positions start at 120 with three columns per row, spaced 280 apart.
- When y is omitted, positions start at 120 and increase by 200 per row.
- Default positions when appending also depend on the current object count.

## Arrow geometry

- Use `await app.exec("insert.connector", {x, y, w, h, lineType, startCap, endCap})` or batch `type:"arrow"` items with the nodes.
- The start is (x, y); the end is (x + w, y + h).
- Batched arrows default to w = 120 and h = 0. The connector command requires both offsets. Use h = 0 for horizontal arrows and w = 0 for vertical arrows.
- Use negative w for leftward arrows and negative h for upward arrows. Zero-length arrows may be invisible.
- lineType is straight, elbow, or curved.
- startCap and endCap each accept none or arrow.
- text is an optional label. Check spacing between long labels and adjacent nodes.

## Move and redraw

- `await app.exec("edit.update_items", {updates})` supports changing arrow coordinates, line type, and endpoints.
- When specifying start and end points, subtract the start from the end to get w and h.
- Creating arrows by coordinates does not bind node IDs in the parameters; update arrows when moving nodes.
- `await app.exec("view.fit")` fits the content to the viewport.
- `app.current.items` provides lineType, startCap, and endCap.
- Positions returned by `file.overview` are sufficient to calculate endpoints, but do not include those three properties.

## Create a top-down flow

```js
const items = [
  {type:"rect",x:80,y:60,w:200,h:80,text:"Submit"},
  {type:"arrow",x:180,y:140,w:0,h:100,lineType:"straight",endCap:"arrow"},
  {type:"rect",x:80,y:240,w:200,h:80,text:"Review"}
];
await app.exec("file.create", {title:"Review", items});
await app.exec("view.fit");
return await app.saveToCloud();
```

## Read each line's endpoint

```js
if (!app.current) throw Error("Please open a board first");
const arrows = app.current.items.filter(i => i.type === "arrow");
return arrows.map(i => ({id:i.id,x:i.x+i.w,y:i.y+i.h,line:i.lineType}));
```

## Check the result

1. Align arrow endpoints with the midpoints of node edges.
2. Check label readability at different zoom levels.
3. Check that negative values for reverse arrows are preserved.
4. If content extends beyond the viewport, fit the view before deciding whether objects are missing.

## Source files

- `src/commands.js`
- `src/main.js`
- `src/geometry.js`
- `src/shapes.js`
