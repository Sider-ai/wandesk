import { uid } from './lib/ids.js';
import { escapeHtml } from './lib/dom.js';
import { sanitizeHtml } from './lib/sanitize.js';

function outlines({ text, html, outlines }) {
  const supplied = [text, html, outlines].filter((x) => x !== undefined);
  if (supplied.length > 1) throw new Error('Choose only one of text, html or outlines.');
  if (!supplied.length) return undefined;
  const blocks = outlines ?? [{ html: html ?? '<p>' + escapeHtml(text).replace(/\r?\n/g, '<br>') + '</p>' }];
  return blocks.map((block, i) => {
    if (typeof block?.html !== 'string') throw new Error('Each outline needs an html string.');
    const { x = 48, y = 140 + i * 160, w = 640 } = block;
    if (![x, y, w].every(Number.isFinite) || w <= 0) throw new Error('Use numeric x, y and a positive width w.');
    return { id: uid('o'), x, y, w, html: sanitizeHtml(block.html) };
  });
}

function hit({ notebook, section, meta, ...extra }) {
  return { notebookId: notebook.id, sectionId: section.id, ...meta, ...extra };
}

export function createNotesCommands(store, ui) {
  const defs = [];
  function add(id, summary, args, run) {
    defs.push({ id, group: id.split('.')[0], summary, args, run });
  }
  function notebook(id) {
    const result = store.notebook(id);
    if (!result) throw new Error('Unknown notebook id. Use folder.list.');
    return result;
  }
  function node(id) {
    const result = store.findNode(id);
    if (!result) throw new Error('Unknown section or group id. Use folder.list.');
    return result;
  }
  function section(id) {
    if (!store.section(id)) throw new Error('Choose a section id from folder.list.');
    if (store.isLocked(id)) throw new Error('Unlock the section in Notes first.');
    return store.section(id);
  }
  function page(id) {
    const found = store.findPage(id);
    if (!found) throw new Error('Unknown or locked page. Use note.list.');
    section(found.section.id);
    return found;
  }
  function destination({ notebookId, parentId }) {
    notebook(notebookId);
    if (parentId) {
      const parent = node(parentId);
      if (parent.node.type !== 'group' || parent.notebook.id !== notebookId)
        throw new Error('Choose a parent group in the destination notebook.');
    }
  }
  async function refresh() {
    const selected = store.findPage(ui.state.pageId);
    if (selected) {
      ui.state.notebookId = selected.notebook.id;
      ui.state.sectionId = selected.section.id;
    } else ui.state.pageId = null;
    await ui.ensureSelection();
    ui.renderNav();
    ui.updateTitle();
  }
  const target = { id: 'text' };
  const position = { notebookId: 'text', parentId: 'text?', index: 'index?' };
  const scope = { scope: 'all, notebook:<id>, section:<id> or page:<id>?' };
  const content = {
    title: 'string?',
    text: 'string?',
    html: 'string?',
    outlines: 'array of {html,x?,y?,w?}?',
    color: 'string?',
    rules: 'string?',
  };

  add('folder.list', 'List notebooks and their nested groups and sections.', { notebookId: 'text?' }, (a) => {
    function describe(n) {
      return n.type === 'group'
        ? { id: n.id, name: n.name, type: n.type, collapsed: n.collapsed, children: n.children.map(describe) }
        : {
            id: n.id,
            name: n.name,
            type: n.type,
            color: n.color,
            locked: store.isLocked(n.id),
            protected: !!n.locked,
            pages: n.pages.length,
          };
    }
    return {
      notebooks: (a.notebookId ? [notebook(a.notebookId)] : store.notebooks).map((n) => ({
        id: n.id,
        name: n.name,
        color: n.color,
        sections: n.sections.map(describe),
      })),
    };
  });
  add('folder.create_notebook', 'Create a notebook.', { name: 'text', color: 'string?' }, (a) => ({
    notebook: store.createNotebook(a.name, a),
  }));
  add('folder.create_group', 'Create a nested section group.', { ...position, name: 'text' }, (a) => {
    destination(a);
    return { group: store.createGroup(a.notebookId, a) };
  });
  add(
    'folder.create_section',
    'Create a section in a notebook or group.',
    { ...position, name: 'text', color: 'string?' },
    (a) => {
      destination(a);
      return { section: store.createSection(a.notebookId, a) };
    },
  );
  add(
    'folder.update',
    'Rename, recolor or collapse a container.',
    { ...target, name: 'text?', color: 'text?', collapsed: 'boolean?' },
    async ({ id, name, color, collapsed }) => {
      const nb = store.notebook(id);
      const group = !nb && node(id).node.type === 'group';
      if (!name && !color && collapsed === undefined) throw new Error('Supply name, color or collapsed.');
      if (group && color) throw new Error('Groups have no color.');
      if (!group && collapsed !== undefined) throw new Error('Only groups can collapse.');
      if (name) nb ? store.renameNotebook(id, name) : store.renameNode(id, name);
      if (color) nb ? store.setNotebookColor(id, color) : store.setSectionColor(id, color);
      if (group && collapsed !== undefined) store.toggleGroup(id, collapsed);
      await refresh();
      return { updated: id };
    },
  );
  add('folder.reorder', 'Move a notebook to a zero-based index.', { ...target, index: 'index' }, (a) => {
    store.moveNotebook(notebook(a.id).id, a.index);
    return { moved: a.id };
  });
  add('folder.move', 'Move a section or group.', { ...target, ...position }, async (a) => {
    destination(a);
    if (!store.moveNode(a.id, a)) throw new Error('Check the source id and avoid circular groups.');
    await refresh();
    return { moved: a.id };
  });
  add('folder.copy', 'Copy a section with its pages.', { ...target, ...position }, async (a) => {
    destination(a);
    section(a.id);
    return { section: await store.copySection(a.id, a) };
  });
  add('folder.delete', 'Move a notebook, section or group to Deleted Notes.', target, async ({ id }) => {
    const entry = store.notebook(id) ? store.deleteNotebook(id) : store.deleteNode(node(id).node.id);
    await refresh();
    return { trashId: entry.id };
  });
  add(
    'folder.protection',
    'Open the section password protection dialog to unlock or change protection.',
    target,
    ({ id }) => {
      if (!store.section(id)) throw new Error('Choose a section from folder.list.');
      ui.openSectionProtection(id);
      return { opened: id };
    },
  );
  add('folder.lock', 'Lock an unlocked protected section.', target, async ({ id }) => {
    if (!section(id).locked) throw new Error('Use folder.protection to set a password first.');
    await ui.lockSection(id);
    return { locked: store.isLocked(id) };
  });
  add('folder.open', 'Select a notebook or section.', target, async ({ id }) => {
    if (store.notebook(id)) ui.selectNotebook(id);
    else if (store.section(id)) await ui.selectSection(id, { unlock: false });
    else throw new Error('Choose a notebook or section from folder.list.');
    return { opened: id };
  });

  add('note.list', 'List accessible page metadata.', scope, (a) => ({
    notes: store.scopePages(a.scope).map(hit),
  }));
  add('note.recent', 'List recently modified pages.', { limit: 'index?' }, (a) => ({
    notes: store.recentPages(a.limit).map(hit),
  }));
  add('note.get', 'Read page content including rich text, outlines and ink.', target, async ({ id }) => {
    page(id);
    return { note: await store.loadPage(id), text: await store.textOf(id) };
  });
  add(
    'note.create',
    'Create a page using plain text, HTML or positioned outlines.',
    { sectionId: 'text', ...content, index: 'index?', level: 'index?' },
    (a) => {
      section(a.sectionId);
      if (a.level > 2) throw new Error('Use level 0, 1 or 2.');
      return { note: store.createPage(a.sectionId, { ...a, outlines: outlines(a) }) };
    },
  );
  add(
    'note.update',
    'Rename a page, replace its outlines or change page appearance.',
    { ...target, ...content },
    async ({ id, title, color, rules, ...body }) => {
      page(id);
      const blocks = outlines(body);
      if ([title, color, rules, blocks].every((v) => v === undefined))
        throw new Error('Supply a title, content, color or rules.');
      const note = await store.loadPage(id);
      if (blocks) note.outlines = blocks;
      if (color !== undefined) note.color = color || null;
      if (rules !== undefined) note.rules = rules || null;
      store.pageChanged(note, { title });
      if (ui.state.pageId === id) await ui.openPage(id);
      ui.renderNav();
      return { note: page(id).meta };
    },
  );
  add(
    'note.open',
    'Open and focus a page, optionally find text.',
    { ...target, find: 'text?' },
    async ({ id, find }) => {
      page(id);
      await ui.openPage(id, { focus: true, find });
      if (ui.editor.page?.id !== id) throw new Error('Could not open the page. Check connectivity.');
      return { opened: id };
    },
  );
  add(
    'note.copy',
    'Duplicate a page and its assets.',
    { ...target, sectionId: 'text?', index: 'index?' },
    async (a) => {
      page(a.id);
      if (a.sectionId) section(a.sectionId);
      return { note: await store.copyPage(a.id, a) };
    },
  );
  add(
    'note.move',
    'Move a page with its subpages or change indentation.',
    { ...target, sectionId: 'text?', index: 'index?', level: 'index?' },
    async (a) => {
      const current = page(a.id);
      if (a.sectionId) section(a.sectionId);
      if (a.level > 2) throw new Error('Use level 0, 1 or 2.');
      if (!a.sectionId && a.index === undefined) a.index = current.index;
      if (!store.movePage(a.id, a)) throw new Error('Check destination section and unlock it first.');
      await refresh();
      return { note: page(a.id).meta };
    },
  );
  add('note.collapse', 'Toggle subpage visibility.', target, ({ id }) => {
    const { meta } = page(id);
    store.togglePageCollapsed(id);
    return { collapsed: !!meta.collapsed };
  });
  add('note.delete', 'Move a page and any collapsed descendants to Deleted Notes.', target, async ({ id }) => {
    page(id);
    const entry = store.deletePage(id);
    await refresh();
    return { trashId: entry.id };
  });
  add('note.versions', 'List saved version timestamps.', target, async ({ id }) => {
    page(id);
    return { versions: (await store.versions(id)).map((v) => v.at) };
  });
  add('note.restore_version', 'Restore a version by timestamp.', { ...target, at: 'text' }, async ({ id, at }) => {
    if (page(id).section.locked) throw new Error('Protected pages do not keep versions.');
    if (!(await store.restoreVersion(id, at))) throw new Error('Choose a timestamp from note.versions.');
    ui.renderNav();
    return { restored: id };
  });
  add('note.flush', 'Save pending editor and database changes.', {}, async () => {
    await store.flush();
    if (store.hasUnsaved() || store.status === 'error')
      throw new Error('Changes remain unsaved. Check connectivity and retry.');
    return { status: store.status };
  });
  add('trash.list', 'List deleted items.', {}, () => ({
    items: store.trash.map(({ id, kind, deletedAt }) => ({ id, kind, deletedAt })),
  }));
  add('trash.restore', 'Recover an item from Deleted Notes.', target, async ({ id }) => {
    const restored = (await store.openTrash(id)) && store.restore(id);
    if (!restored) throw new Error('Check trash.list and unlock the original section.');
    await refresh();
    return { restored };
  });
  add(
    'trash.purge',
    'Permanently remove a deleted item.',
    { ...target, confirm: 'boolean' },
    async ({ id, confirm }) => {
      if (!confirm || !store.trash.some((t) => t.id === id))
        throw new Error('Supply an id from trash.list and confirm true.');
      await store.purge(id);
      return { purged: id };
    },
  );
  add(
    'search.find',
    'Search page titles and body text for all terms.',
    { ...scope, query: 'text', limit: 'index?' },
    async (a) => {
      const { results, total } = await store.search(a.query, { ...a, count: true });
      return { total, results: results.map(hit) };
    },
  );
  add('search.tags', 'Collect tagged paragraphs.', scope, async (a) => ({
    tags: (await store.collectTags(a.scope)).map(hit),
  }));
  add('view.overview', 'Read current navigation and sync status.', {}, () => {
    const { notebookId, sectionId, pageId, railView, fullPage } = ui.state;
    return { notebookId, sectionId, pageId, railView, fullPage, status: store.status };
  });
  add('view.show', 'Switch sidebar panels.', { view: 'notebooks|search|recent' }, (a) => {
    ui.setRailView(a.view, { focus: true });
  });

  // Use the live ribbon definitions, including their selection and permission checks.
  for (const action of ui.commands.values()) {
    if (!action.run && !action.menu) continue;
    const name = action.id.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase()).replace(/[^a-z0-9_]/g, '_');
    const args = ['highlight', 'fontColor'].includes(action.id) ? { color: 'string?' } : {};
    if (action.menu) {
      args.option = 'menu label or ? to list choices?';
      args.color = 'string?';
    }
    if (action.id === 'insertTable') Object.assign(args, { rows: 'index?', columns: 'index?' });
    add('editor.' + name, [action.label, action.desc].filter(Boolean).join(' — '), args, async (a) => {
      if (a.option !== undefined || !action.run) {
        ui.updateFormatState();
        if (action.enabled && !action.enabled(ui))
          throw new Error('Check the open page, caret or table selection.');
        if (action.id === 'insertTable' && (a.rows !== undefined || a.columns !== undefined)) {
          if (!a.rows || !a.columns || a.rows * a.columns > 10000)
            throw new Error('Supply positive rows and columns for up to 10000 cells.');
          ui.insertTable(a.rows, a.columns);
          return { rows: a.rows, columns: a.columns };
        }
        const items = action.menu(ui).filter((item) => item.run);
        const options = items.map(({ label, disabled, colors }) => ({ label, disabled: !!disabled, colors }));
        if (a.option === undefined || a.option === '?') return { options };
        const selected = items.find((item) => item.label === a.option);
        if (!selected || selected.disabled)
          throw new Error('Choose an enabled option from ' + items.map((i) => i.label).join(', '));
        if (selected.colors && !selected.colors.some((c) => (c.value ?? c) === a.color))
          throw new Error('Supply a color from the menu palette.');
        await selected.run(a.color);
        ui.updateFormatSoon?.();
      } else await ui.runCommand(action.id, a.color, true);
      return { action: action.id };
    });
  }

  const byId = new Map(defs.map((d) => [d.id, d]));
  const groups = [...new Set(defs.map((d) => d.group))];

  function commands(query) {
    const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
    if (!q)
      return {
        total: defs.length,
        groups: groups.map((group) => {
          const ids = defs.filter((d) => d.group === group).map((d) => d.id);
          return { group, count: ids.length, commands: ids };
        }),
        hint: 'Call app.commands("all"), app.commands("group,group") or app.commands("<keyword>") for schemas. ? marks optional fields. Then await app.exec(id, args).',
      };
    const names = q
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const matches =
      q === 'all' || q === '*'
        ? defs
        : names.every((name) => groups.includes(name))
          ? defs.filter((d) => names.includes(d.group))
          : defs.filter((d) => [d.id, d.summary, ...Object.keys(d.args)].some((s) => s.toLowerCase().includes(q)));
    return {
      query: q,
      count: matches.length,
      commands: matches.map(({ id, group, summary, args }) => ({ id, group, summary, args: { ...args } })),
    };
  }

  async function exec(id, args = {}) {
    const cmd = byId.get(id);
    if (!cmd) {
      const suggestions = commands(String(id).split('.')[0])
        .commands?.slice(0, 6)
        .map((d) => d.id);
      throw new Error(
        `Unknown command "${id}". Available groups: ${groups.join(', ')}. Try ${suggestions?.join(', ') || 'app.commands("all")'}.`,
      );
    }
    try {
      if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Pass an argument object.');
      const unexpected = Object.keys(args).filter((k) => !Object.hasOwn(cmd.args, k));
      if (unexpected.length)
        throw new Error(`Unknown fields: ${unexpected.join(', ')}. Check app.commands("${id}").`);
      for (const [key, type] of Object.entries(cmd.args)) {
        const value = args[key];
        if (value === undefined && type.endsWith('?')) continue;
        const kind = type.replace(/\?$/, '');
        if (
          value === undefined ||
          (kind === 'string' && typeof value !== 'string') ||
          (kind === 'text' && (typeof value !== 'string' || !value.trim())) ||
          (kind === 'boolean' && typeof value !== 'boolean') ||
          (kind === 'index' && (!Number.isInteger(value) || value < 0)) ||
          (kind.startsWith('array') && !Array.isArray(value)) ||
          (kind.includes('|') && !kind.split('|').includes(value))
        ) {
          throw new Error(`Expected ${key} (${kind}).`);
        }
      }
      if (cmd.group !== 'editor') ui.flushEditor();
      if (args.scope !== undefined && !/^(all|(notebook|section|page):[^:]+)$/.test(args.scope))
        throw new Error('Use all, notebook:<id>, section:<id> or page:<id>.');
      const result = await cmd.run(structuredClone(args));
      return { ok: true, id, ...structuredClone(result) };
    } catch (error) {
      throw new Error(`${id}: ${error.message || error}`, { cause: error });
    }
  }

  return { commands, exec, defs };
}
