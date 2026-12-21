import { TOOLS } from "./app-tools.js";
import { P } from "./model.js";

const toolIds = {
  get_presentation: "file.outline",
  find_text: "edit.find",
  select: "edit.select",
  set_text: "edit.set_text",
  set_table_cells: "edit.set_table_cells",
  delete_objects: "edit.delete_objects",
  replace_text: "edit.replace",
  read_slide: "slide.read",
  add_slide: "slide.add",
  duplicate_slide: "slide.duplicate",
  move_slide: "slide.move",
  delete_slides: "slide.delete",
  set_slide_properties: "slide.properties",
  set_notes: "slide.notes",
  add_text: "insert.text",
  add_shape: "insert.shape",
  add_line: "insert.line",
  add_table: "insert.table",
  format_text: "format.text",
  style_objects: "format.objects",
  apply_theme: "format.theme",
  set_bounds: "arrange.bounds",
  reorder_objects: "arrange.reorder",
};

function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const c of a) {
    let diagonal = row[0]++;
    for (let i = 1; i <= b.length; i++) {
      const previous = row[i];
      row[i] = Math.min(
        previous + 1,
        row[i - 1] + 1,
        diagonal + Number(c !== b[i - 1]),
      );
      diagonal = previous;
    }
  }
  return row[b.length];
}

const frame = {
  slide: "1-based integer (default current)",
  x: "inches (default 1)",
  y: "inches (default 1)",
  w: "positive inches (default 6)",
  h: "positive inches (default 4)",
  name: "string?",
};

async function insertMedia(env, args, image) {
  const {
    slide = env.slideIndex() + 1,
    x = 1,
    y = 1,
    w = 6,
    h = 4,
    name,
  } = args;
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0)
    throw new Error("Use finite x, y and positive w, h in inches.");
  const pres = env.pres();
  const target = P.getSlides(pres)[slide - 1];
  if (!Number.isInteger(slide) || !target)
    throw new Error("Choose an existing slide (1-based).");
  const part = P.getSlidePartName(target);
  const bounds = {
    x: P.inches(x),
    y: P.inches(y),
    w: P.inches(w),
    h: P.inches(h),
    name,
  };
  const {
    path,
    fit,
    kind,
    categories,
    series,
    title,
    spec = { kind, categories, series, title },
  } = args;
  let bytes;
  if (image) {
    if (typeof path !== "string" || !path.startsWith("/"))
      throw new Error(
        'insert.image requires a cloud path such as "/Pictures/photo.png".',
      );
    if (fit !== undefined && !["contain", "fill"].includes(fit))
      throw new Error("Use fit 'contain' or 'fill'.");
    const file = await env.fs.read(path);
    bytes = new Uint8Array(file?.arrayBuffer ? await file.arrayBuffer() : file);
    if (!bytes.length) throw new Error("The image file is empty.");
  } else if (
    !spec?.kind ||
    !Array.isArray(spec.series) ||
    !spec.series.length
  ) {
    throw new Error(
      "insert.chart requires kind and a non-empty series array, directly or inside spec.",
    );
  }
  const { applied, result } = await env.edit((current) => {
    // The user may have changed decks or reordered slides during the cloud read.
    if (current !== pres)
      throw new Error("The presentation changed. Retry insertion.");
    const slides = P.getSlides(current);
    const index = slides.findIndex((s) => P.getSlidePartName(s) === part);
    if (index < 0) throw new Error("The target slide was removed.");
    const shape = image
      ? P.addSlideImage(slides[index], bytes, { ...bounds, fit })
      : P.addSlideChart(slides[index], { ...bounds, spec });
    return { slide: index + 1, shapeId: P.getShapeId(shape) };
  });
  if (!applied)
    throw new Error(
      "The editor declined the insertion. Check editing permissions.",
    );
  return { changed: true, ...result };
}

export function createPresentationCommands(ctx) {
  const defs = [];
  function add(id, summary, args, run) {
    defs.push({ id, group: id.split(".")[0], summary, args, run });
  }
  add(
    "file.overview",
    "Inspect slides, selection, save state and undo/redo availability.",
    {},
    ctx.overview,
  );
  add(
    "file.save",
    "Save a cloud PPTX by path or name.",
    { path: "string?", name: "string?" },
    ({ path, name }) => ctx.saveToCloud(path || name),
  );
  for (const action of ["undo", "redo"]) {
    add(
      "edit." + action,
      action === "undo" ? "Undo recent edits." : "Redo undone edits.",
      { steps: "positive integer (default 1)" },
      async ({ steps = 1 }) => {
        if (!Number.isInteger(steps) || steps < 1)
          throw new Error("steps must be a positive integer.");
        const count = await ctx[action](steps);
        return {
          [action === "undo" ? "undone" : "redone"]: count,
          ...ctx.historyState(),
        };
      },
    );
  }

  // Keep nested table, layout and object schemas in sync with app.tool.
  for (const {
    function: { name, description, parameters },
  } of TOOLS) {
    const args = Object.fromEntries(
      Object.entries(parameters.properties).map(([key, schema]) => [
        key,
        { ...schema, required: parameters.required.includes(key) },
      ]),
    );
    add(toolIds[name], description, args, async (input) => {
      const { ok, ...result } = await ctx.tool(name, input);
      if (!ok) throw new Error(result.content);
      return result;
    });
  }
  add(
    "insert.chart",
    "Insert an editable chart in inches as one undo step.",
    {
      ...frame,
      kind: "column|bar|line|pie|doughnut|area|scatter|radar|bubble",
      categories: "string[]",
      series: "{name, values: (number|null)[]}[]",
      title: "string?",
      spec: "Alternatively pass a native ChartSpec instead of top-level chart fields.",
    },
    (args) => insertMedia(ctx, args, false),
  );
  add(
    "insert.image",
    "Insert a cloud image in inches as one undo step.",
    {
      ...frame,
      path: "required cloud file path",
      fit: "contain|fill?",
    },
    (args) => insertMedia(ctx, args, true),
  );

  function choice(id, summary, key, options, run) {
    add(id, summary, { [key]: options.join("|") }, (args) => {
      if (!options.includes(args[key]))
        throw new Error(
          id + " requires " + key + " from " + options.join(", "),
        );
      return run(args[key]);
    });
  }
  const arrange = async (action, value) => {
    const changed = await ctx.arrange(action, value);
    if (changed === undefined)
      throw new Error(
        "Select suitable objects with edit.select before arrange." +
          action +
          ".",
      );
    return { changed, ids: ctx.selectionIds() };
  };
  choice(
    "arrange.align",
    "Align selected objects.",
    "edge",
    ["left", "hcenter", "right", "top", "vcenter", "bottom"],
    (edge) => arrange("align", edge),
  );
  choice(
    "arrange.distribute",
    "Space selected objects evenly.",
    "axis",
    ["x", "y"],
    (axis) => arrange("distribute", axis),
  );
  choice(
    "arrange.flip",
    "Flip selected shapes or pictures.",
    "axis",
    ["horizontal", "vertical"],
    (axis) => arrange("flip", axis),
  );
  choice(
    "arrange.rotate",
    "Rotate selected objects 90 degrees.",
    "direction",
    ["left", "right"],
    (direction) => arrange("rotate", direction),
  );
  add("arrange.group", "Group selected objects.", {}, () => arrange("group"));
  add("arrange.ungroup", "Ungroup selected groups.", {}, () =>
    arrange("ungroup"),
  );
  add("arrange.regroup", "Regroup the last ungrouped objects.", {}, () =>
    arrange("regroup"),
  );
  choice(
    "arrange.reference",
    "Set the reference for alignment and distribution.",
    "relativeTo",
    ["slide", "selection"],
    (relativeTo) => {
      ctx.setAlignToSlide(relativeTo === "slide");
      return { relativeTo };
    },
  );
  choice(
    "view.color",
    "Set the color preview mode.",
    "mode",
    ["color", "grayscale", "blackwhite"],
    (mode) => {
      ctx.setColorMode(mode);
      return { mode };
    },
  );
  choice(
    "view.present",
    "Start a slide show.",
    "from",
    ["beginning", "current"],
    async (from) => {
      await ctx.present({ from });
      return { from };
    },
  );
  const items = [
    "thumbnails",
    "notes",
    "formatPane",
    "selectionPane",
    "ruler",
    "gridlines",
    "guides",
  ];
  add(
    "view.show",
    "Show or hide thumbnails, notes, format or selection pane, ruler, gridlines or guides.",
    { item: items.join("|"), visible: "boolean" },
    ({ item, visible }) => {
      if (!items.includes(item) || typeof visible !== "boolean")
        throw new Error(
          "view.show requires an item from " +
            items.join(", ") +
            " and a boolean visible.",
        );
      return { item, visible: ctx.setVisible(item, visible) };
    },
  );
  choice(
    "view.mode",
    "Switch editor view.",
    "view",
    [
      "normal",
      "outline",
      "sorter",
      "notesPage",
      "reading",
      "slideMaster",
      "notesMaster",
      "handoutMaster",
    ],
    async (view) => {
      await ctx.setView(view);
      return { view };
    },
  );
  add(
    "view.zoom",
    "Fit to window, step in or out, or set zoom factor.",
    { zoom: "0.25..4|fit|in|out" },
    ({ zoom }) => {
      if (
        !["fit", "in", "out"].includes(zoom) &&
        !(Number.isFinite(zoom) && zoom >= 0.25 && zoom <= 4)
      )
        throw new Error(
          "view.zoom requires zoom from 0.25 to 4, 'fit', 'in' or 'out'.",
        );
      return ctx.zoom(zoom);
    },
  );

  const byId = new Map(defs.map((d) => [d.id, d]));
  const groups = [...new Set(defs.map((d) => d.group))];
  function commands(query) {
    const q = typeof query === "string" ? query.trim().toLowerCase() : "";
    if (!q)
      return {
        total: defs.length,
        groups: groups.map((group) => {
          const ids = defs.filter((d) => d.group === group).map((d) => d.id);
          return { group, count: ids.length, commands: ids };
        }),
        hint: 'Call app.commands("all"), app.commands("slide,insert") or app.commands("<keyword>") for schemas, then await app.exec(id, args).',
      };
    const wanted = q.split(",").map((s) => s.trim());
    const matches = defs.filter((d) => {
      if (q === "all" || q === "*") return true;
      if (wanted.length > 1 || groups.includes(q))
        return wanted.includes(d.group);
      return [d.id, d.group, d.summary, ...Object.keys(d.args)].some((s) =>
        s.toLowerCase().includes(q),
      );
    });
    return {
      query: q,
      count: matches.length,
      commands: matches.map(({ id, group, summary, args }) => ({
        id,
        group,
        summary,
        args: structuredClone(args),
      })),
    };
  }

  async function exec(id, args = {}) {
    const cmd = byId.get(id);
    if (!cmd) {
      const input = String(id).toLowerCase();
      const suggestions = defs
        .map((d) => ({ id: d.id, score: distance(input, d.id) }))
        .sort((a, b) => a.score - b.score)
        .slice(0, 3)
        .map((d) => d.id);
      throw new Error(
        `Unknown command "${id}". Did you mean ${suggestions.join(", ")}? Available groups: ${groups.join(", ")}. Search with app.commands("<keyword>").`,
      );
    }
    const result = await cmd.run(args || {});
    return { ok: true, id, ...result };
  }
  return { commands, exec, defs };
}
