import { afterEach, expect, test, vi } from "vitest";
import { createDeck, History, P } from "../src/model.js";
import { registerWandeskApp } from "../src/wandesk-app.js";
import { TOOLS } from "../src/app-tools.js";

afterEach(() => vi.unstubAllGlobals());

async function setup(overrides = {}) {
  let pres = createDeck();
  const history = new History();
  await history.reset(pres);
  const restore = (direction) => async (steps) => {
    let count = 0;
    while (count < steps) {
      const next = await history[direction]();
      if (!next) break;
      pres = next;
      count++;
    }
    return count;
  };
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7acAAAAASUVORK5CYII=",
    "base64",
  );
  const read = vi.fn(async () => new Blob([png]));
  let app;
  const expose = (factory) => {
    app = factory({ read });
  };
  vi.stubGlobal("window", { wandesk: { app: { expose } } });
  registerWandeskApp({
    pres: () => pres,
    theme: () => "studio",
    slideIndex: () => 0,
    selectionIds: () => [],
    historyState: () => ({
      canUndo: !!history.past.length,
      canRedo: !!history.future.length,
    }),
    undo: restore("undo"),
    redo: restore("redo"),
    async edit(fn) {
      const result = await fn(pres);
      await history.capture(pres);
      return { applied: true, result };
    },
    ...overrides,
  });
  return { app, read };
}

test("discovers all tools and preserves the native API", async () => {
  const { app } = await setup();
  const { groups, total } = app.commands();
  expect(groups.map((g) => g.group)).toEqual([
    "file",
    "edit",
    "slide",
    "insert",
    "format",
    "arrange",
    "view",
  ]);
  const all = app.commands("*").commands;
  expect(all).toHaveLength(total);
  expect(app.commands("all").commands).toEqual(all);
  for (const tool of TOOLS)
    expect(all.some((d) => d.summary === tool.function.description)).toBe(true);
  expect(app.commands("slide, INSERT").count).toBe(
    app.commands("slide").count + app.commands("insert").count,
  );
  expect(app.commands("match_case").commands.map((d) => d.id)).toContain(
    "edit.find",
  );
  await expect(app.exec("insert.chrt")).rejects.toThrow(
    /insert.chart.*Available groups/,
  );
  await expect(app.exec("slide.read", { slide: 99 })).rejects.toThrow();
  expect((await app.exec("slide.read")).content).toBe(
    (await app.tool("read_slide")).content,
  );
});

test("inserts native media in inches and restores both history steps", async () => {
  const { app, read } = await setup();
  const chart = await app.addChart({
    kind: "column",
    categories: ["A", "B"],
    series: [{ name: "Sales", values: [1, 2] }],
    x: 1.5,
  });
  const image = await app.addImage("/Pictures/photo.png", { w: 2, h: 2 });
  expect(read).toHaveBeenCalledWith("/Pictures/photo.png");
  expect(chart.id).toBe("insert.chart");
  expect(image.id).toBe("insert.image");
  expect(app.overview().canUndo).toBe(true);
  expect(await app.undo(2)).toMatchObject({
    undone: 2,
    canUndo: false,
    canRedo: true,
  });
  expect(P.getSlideShapes(app.slides[0])).toHaveLength(0);
  expect(await app.redo(2)).toMatchObject({
    redone: 2,
    canUndo: true,
    canRedo: false,
  });
  const restored = P.findShapeById(app.slides[0], chart.shapeId);
  expect(P.getShapeBounds(restored).x).toBe(P.inches(1.5));
  expect(P.getShapeChartKind(restored)).toBe("column");
  expect(
    P.getShapeImageBytes(P.findShapeById(app.slides[0], image.shapeId)).length,
  ).toBeGreaterThan(0);
});

test("waits for selection and validates editor actions before dispatch", async () => {
  const select = vi.fn(
    async () => new Promise((resolve) => setTimeout(resolve, 5)),
  );
  const arrange = vi.fn(async () => true);
  const zoom = vi.fn((level) => ({ zoom: level }));
  const { app } = await setup({ select, arrange, zoom });
  await app.exec("edit.select", { slide: 1 });
  expect(select.mock.settledResults[0].type).toBe("fulfilled");
  await expect(
    app.exec("arrange.align", { edge: "left" }),
  ).resolves.toMatchObject({ changed: true });
  expect(arrange).toHaveBeenCalledWith("align", "left");
  await expect(app.exec("view.zoom", { zoom: 10 })).rejects.toThrow();
  expect(zoom).not.toHaveBeenCalled();
  expect(await app.exec("view.zoom", { zoom: 1.25 })).toMatchObject({
    zoom: 1.25,
  });
});
