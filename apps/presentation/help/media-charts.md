# Images and native charts

Read image bytes and series data through the presentation engine, and insert charts in an edit transaction.

## Model and transactions

- `app.P.getSlideShapes(slide)` lists slide objects; slide comes from app.slides.
- `app.P.getShapeId(shape)` and `app.P.getShapeKind(shape)` read the ID and kind.
- `await app.env.edit(work)` passes the current pres to the callback and returns applied, result, and step.
- Retrieve the target slide again inside the callback and return simple data such as IDs instead of the full model.
- `app.P.inches(value)` converts inches to EMU; 1 inch equals 914400 EMU.
- Use `app.addImage(path, { slide, x, y, w, h })` or `app.addChart({ slide, spec, x, y, w, h })` for automatic undo steps. These shortcuts use inches and 1-based slide numbers.

## Images

- `app.P.addSlideImage(slide, bytes, opts)` returns the new object.
- bytes is a Uint8Array; opts requires x, y, w, and h, all in EMU.
- Optional fields are name, format, and fit. fit supports fill or contain.
- format accepts png, jpeg, gif, bmp, tiff, webp, or svg. If omitted, the format is detected from the file header.
- `app.P.getShapeImageBytes(shape)` returns a Uint8Array or null.
- The image kind is picture. The function may also return null if the resource cannot be resolved in the package.

## Charts

- `app.P.addSlideChart(slide, {spec,x,y,w,h,name})` uses EMU; name is optional.
- spec contains kind, categories, and series, with an optional title.
- The kind type includes bar, column, line, pie, doughnut, area, scatter, radar, and bubble.
- Each series contains name and values. Values must be finite; use null for empty points.
- `app.P.getShapeChartKind(shape)` and `app.P.getShapeChartCategories(shape)` read the kind and categories.
- `app.P.getShapeChartSeriesNames(shape)` returns an array of series names or null.
- `app.P.getShapeChartSeriesValues(shape, seriesName)` retrieves values by series name.
- For scatter and bubble charts, values are the vertical-axis values; see series in `app.P.getShapeChartSpec(shape)` for horizontal-axis data.

## Get image sizes on the current slide

```js
const P = app.P;
const slide = app.slides[app.overview().slideIndex];
return P.getSlideShapes(slide).filter(s => P.getShapeKind(s) === "picture")
  .map(s => ({id:P.getShapeId(s),bytes:P.getShapeImageBytes(s)?.byteLength}));
```

## Insert a column chart on the current blank slide

```js
const P = app.P, i = app.overview().slideIndex;
const spec = {kind:"column",categories:["January","February"],series:[{name:"Revenue",values:[12,18]}]};
const r = await app.env.edit(pres => {
  const s = P.addSlideChart(P.getSlides(pres)[i],{spec,x:P.inches(1),y:P.inches(1),w:P.inches(7),h:P.inches(4)});
  return P.getShapeId(s);
});
return {applied:r.applied,id:r.result};
```

## Check the result

1. Check the current slide and available space.
2. Read values back by series name and check empty points and category order.
3. Check for stretched images, obscured legends, and axis titles.
4. After saving the PPTX, check that the chart is still editable.

## Source files

- `src/wandesk-app.js`
- `src/app-tools.js`
- `src/main.js`
- `src/charts/chart-tools.js`
- `src/../lib/pptx/src/api/fn/charts.ts`
- `src/../lib/pptx/src/api/fn/shape-authoring.ts`
