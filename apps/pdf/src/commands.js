export function createPdfCommands(ctx) {
  const defs = [];
  function add(id, summary, args, run) {
    defs.push({ id, group: id.split('.')[0], summary, args, run });
  }

  function overview() {
    const e = ctx.getEditor();
    return {
      open: Boolean(e),
      path: e?.path ?? null,
      name: e?.name ?? null,
      pageCount: e?.pageCount ?? 0,
      page: e?.page ?? null,
      zoom: e?.zoom ?? null,
      dirty: Boolean(e?.dirty),
      canUndo: Boolean(e?.canUndo),
      canRedo: Boolean(e?.canRedo),
    };
  }

  async function editor() {
    const e = ctx.getEditor();
    if (!e) throw new Error('No PDF is open. Call file.open first.');
    await e.ready;
    if (e !== ctx.getEditor()) throw new Error('The open PDF changed. Check file.overview.');
    return e;
  }

  function pageIndex(e, page) {
    if (!Number.isInteger(page) || page < 1 || page > e.pageCount)
      throw new Error('Use a page number from 1 to ' + e.pageCount + '.');
    return page - 1;
  }

  add(
    'file.overview',
    'Inspect path, page count, current page, zoom, dirty state and undo/redo availability.',
    {},
    overview,
  );
  add(
    'file.open',
    'Open a cloud PDF and wait for the initial view.',
    { path: 'absolute cloud path ending in .pdf' },
    async ({ path }) => {
      if (typeof path !== 'string' || !/^\/.*\.pdf$/i.test(path))
        throw new Error('Use a path such as /Documents/Report.pdf.');
      await ctx.openPath(path);
      await editor();
      return overview();
    },
  );
  add('file.save', 'Wait for saving to finish and check dirty state.', {}, async () => {
    const e = await editor();
    await e.save();
    return overview();
  });

  for (const direction of ['undo', 'redo']) {
    const undo = direction === 'undo';
    add(
      'edit.' + direction,
      undo ? 'Undo recent edits.' : 'Redo undone edits.',
      { steps: 'positive integer (default 1)' },
      async ({ steps = 1 }) => {
        if (!Number.isInteger(steps) || steps < 1)
          throw new Error('steps must be a positive integer.');
        const e = await editor();
        let count = 0;
        while (count < steps && (await e.history(direction))) count++;
        return {
          [undo ? 'undone' : 'redone']: count,
          canUndo: e.canUndo,
          canRedo: e.canRedo,
        };
      },
    );
  }

  add(
    'page.goto',
    'Navigate to a page by number.',
    { page: '1-based integer' },
    async ({ page }) => {
      const e = await editor();
      if (!(await e.navigate(pageIndex(e, page))))
        throw new Error('Page navigation was interrupted.');
      return { page: e.page, pageCount: e.pageCount };
    },
  );
  const page = '1-based integer (default current page)';
  add(
    'page.rotate',
    'Rotate a page clockwise in degrees.',
    { page, degrees: '90|-90|180|270 (default 90)' },
    async ({ page, degrees = 90 }) => {
      if (![90, -90, 180, 270].includes(degrees))
        throw new Error('Use degrees 90, -90, 180 or 270.');
      const e = await editor();
      const index = pageIndex(e, page ?? e.page);
      await e.rotatePage(index, degrees);
      return { page: index + 1, degrees };
    },
  );
  add(
    'view.zoom',
    'Set magnification (1 = 100%), fit width or fit the entire page.',
    { zoom: '0.25..4 | "fit" (width) | "page"' },
    async ({ zoom }) => {
      if (!['fit', 'page'].includes(zoom) && !(Number.isFinite(zoom) && zoom >= 0.25 && zoom <= 4))
        throw new Error('Use zoom 0.25..4, "fit" or "page".');
      const e = await editor();
      await e.setZoom(String(zoom));
      return { zoom: e.zoom };
    },
  );

  add(
    'annotate.note',
    'Add a sticky note at a PDF coordinate measured from the bottom left.',
    {
      page,
      x: 'number',
      y: 'number',
      text: 'string',
      color: '#RRGGBB?',
    },
    async ({ page, x, y, text, color }) => {
      if (![x, y].every(Number.isFinite) || typeof text !== 'string' || !text.trim())
        throw new Error('annotate.note requires numeric x, y and nonempty text.');
      if (color !== undefined && !/^#[\da-f]{6}$/i.test(color))
        throw new Error('Use #RRGGBB for color.');
      const e = await editor();
      const index = pageIndex(e, page ?? e.page);
      await e.addNote(index, { x, y, text, hex: color });
      return { page: index + 1 };
    },
  );
  add('form.list', 'List PDF fields, names, types and values.', {}, async () => {
    const e = await editor();
    return { fields: await e.listFields() };
  });
  add(
    'form.fill',
    'Fill named PDF fields in one history step.',
    { values: 'object mapping field names to values' },
    async ({ values }) => {
      if (
        !values ||
        typeof values !== 'object' ||
        Array.isArray(values) ||
        !Object.keys(values).length
      )
        throw new Error('Provide a nonempty values object. Use form.list for field names.');
      const e = await editor();
      await e.fillFields(values);
      return { fields: Object.keys(values) };
    },
  );

  const byId = new Map(defs.map((d) => [d.id, d]));

  function commands(query) {
    const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
    if (!q) {
      const grouped = new Map();
      for (const d of defs) {
        if (!grouped.has(d.group)) grouped.set(d.group, []);
        grouped.get(d.group).push(d.id);
      }
      return {
        total: defs.length,
        groups: [...grouped.entries()].map(([group, ids]) => ({
          group,
          count: ids.length,
          commands: ids,
        })),
        hint: 'Call app.commands("all"), app.commands("page,view,form"), or app.commands("<keyword>") for parameter schemas, then app.exec(id, args).',
      };
    }
    if (q === 'all' || q === '*') {
      return {
        query: q,
        count: defs.length,
        commands: defs.map(({ id, group, summary, args }) => ({
          id,
          group,
          summary,
          args,
        })),
      };
    }
    const multi = q.includes(',')
      ? q
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : null;
    if (multi && multi.every((g) => defs.some((d) => d.group === g))) {
      const set = new Set(multi);
      const list = defs.filter((d) => set.has(d.group));
      return {
        query: q,
        count: list.length,
        commands: list.map(({ id, group, summary, args }) => ({
          id,
          group,
          summary,
          args,
        })),
      };
    }
    const exactGroup = defs.filter((d) => d.group === q);
    const matches = exactGroup.length
      ? exactGroup
      : defs.filter(
          (d) =>
            d.id.toLowerCase().includes(q) ||
            d.group.toLowerCase().includes(q) ||
            d.summary.toLowerCase().includes(q) ||
            Object.keys(d.args).some((k) => k.toLowerCase().includes(q)),
        );
    return {
      query: q,
      count: matches.length,
      commands: matches.map(({ id, group, summary, args }) => ({
        id,
        group,
        summary,
        args,
      })),
    };
  }

  async function exec(id, args = {}) {
    const cmd = byId.get(id);
    if (!cmd) {
      const groups = [...new Set(defs.map((d) => d.group))].join(', ');
      const suggestions = defs
        .filter(
          (d) =>
            id && (d.id.includes(String(id).toLowerCase()) || d.group === String(id).split('.')[0]),
        )
        .slice(0, 6)
        .map((d) => d.id);
      throw new Error(
        `Unknown command "${id}". ${suggestions.length ? `Did you mean: ${suggestions.join(', ')}? ` : ''}Available groups: ${groups}. Call app.commands("<keyword>") to search.`,
      );
    }
    const result = await cmd.run(args || {});
    return {
      ok: true,
      id,
      ...(result && typeof result === 'object' ? result : { value: result }),
    };
  }

  return { commands, exec, defs, overview };
}
