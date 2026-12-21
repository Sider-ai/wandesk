# Images and dimensions

Insert images from cloud storage or a URL, and convert between pt, centimeters, and EMU.

## Sources

- `await app.insertImage(source, opts)` inserts an image in the current editor.
- `source` can be a cloud storage path, such as `/Pictures/cover.png`.
- Relative paths gain a leading slash and are read from the cloud storage root.
- HTTP and HTTPS URLs use browser fetch; the response must succeed and permit cross-origin reads.
- `data:image/...` is decoded by fetch and must contain the complete data.
- If external links are restricted, use an existing image in cloud storage.

## High-level dimensions

- `opts` is optional and supports widthPt, heightPt, widthCm, heightCm, and alt.
- Choose a positive value independently for each dimension; pt takes precedence over cm.
- 1 pt equals 12700 EMU, and 1 cm equals 360000 EMU.
- If only width is provided, the bitmap aspect ratio is read; if that fails, height is calculated as 0.75 times the width.
- Providing only height does not trigger custom sizing.
- Providing both width and height sets both directly; inconsistent proportions may distort the image.
- alt is alternative text; format captions separately in the document body.

## Adjust an existing image

- `app.engine.setImageProperties(patch)` requires an image to be selected.
- `width` and `height` use integer EMU. When changing width, calculate height using the original aspect ratio.
- `alt` is text; flipH and flipV are booleans.
- `app.engine.model.selectedImage` exposes the selected image's original dimensions.
- Inline images cannot be moved to arbitrary coordinates using anchor.
- Preserved grouped drawings may prevent changes to their internal properties.

## Insert at text width

```js
const r = await app.insertImage("/Pictures/cover.png", {
  widthCm: 12, alt: "Cover"
});
return {width:r.widthPt, height:r.heightPt, count:r.images};
```

## Scale the selected image proportionally

```js
const e = app.engine;
const image = e.model.selectedImage;
if (!image?.width) throw Error("Select an image");
const width = 288 * 12700;
const height = Math.round(image.height * width / image.width);
return e.setImageProperties({width, height});
```

## Verify the result

1. Insertion failures throw an error; avoid blindly retrying and creating duplicates.
2. Returned widthPt and heightPt are rounded and may be null when no dimensions were provided.
3. images is the resource collection size; when reusing a resource, check its position in a screenshot.
4. For bulk image insertion in Markdown, use `![Description](/Pictures/cover.png)` and check the returned failedImages.
5. Wait for saving to finish before switching files.

## Source files

- `src/main.js`
- `src/engine/canvas-editor.js`
- `src/engine/model.js`
