# Charts and Data Series

Create charts from data ranges, then use chart IDs to change legends, dimensions, and series styles.

## Create a chart

- `await app.exec("chart.create", args)` uses data_range and type.
- data_range is an A1 address and must contain valid data.
- anchor_cell specifies the chart's upper-left corner and must be on the same worksheet as the data.
- If the anchor is omitted, the engine positions the chart to the right of the used data.
- title, x_title, and y_title set the chart title and horizontal and vertical axis titles, respectively.
- stacked is a boolean that can be enabled for column, bar, or area charts.

## Types and orientation

- Basic types include column, bar, line, area, pie, and donut.
- Other types include scatter, combo, histogram, waterfall, radar, and bubble.
- Hierarchical and statistical types include treemap, sunburst, boxWhisker, funnel, stock, and surface.
- series_in accepts columns or rows; if omitted, the orientation is inferred.
- first_column accepts categories, series, or auto.
- Sequential numbers such as years may be inferred as categories. Specify series when they should be plotted as data.

## Update a chart

- Pass a chart ID or unique title as chart to `await app.exec("chart.update", args)`.
- Use `sheet.details` or `file.workbook_info` to find the ID.
- width and height are in pixels, with minimums of 160 and 120, respectively.
- legend accepts bottom, top, right, or none.
- In each entry of the series_styles array, series is a name or a 1-based index.
- color uses #rrggbb; marker_size ranges from 2 to 72 pt, and line_width from 0.25 to 15 pt.
- An updated data range must remain on the original worksheet.

## Create a line chart from existing data

```js
await app.exec("chart.create",{data_range:"A1:C13",type:"line",
  title:"Monthly Trend",anchor_cell:"E2",series_in:"columns",first_column:"categories"});
return await app.exec("sheet.details",{sheet:app.overview().activeSheet});
```

## Adjust a chart by its unique title

```js
const series_styles = [{series:1,color:"#2563EB",line_width:2,marker_size:5}];
const r = await app.exec("chart.update",{chart:"Monthly Trend",legend:"bottom",width:640,height:360,series_styles});
return r.content;
```

## Check the result

1. Check the horizontal axis categories and series names.
2. Check that the chart does not cover the data.
3. If titles are duplicated, use the ID to avoid changing the wrong chart.
4. After saving the XLSX file, check the chart's position on the worksheet.

## Source files

- `src/commands.js`
- `src/lib/wandesk-app.js`
- `src/core/aitools.js`
- `src/core/charts.js`
- `src/core/workbook.js`
