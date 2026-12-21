import { createCommandRegistry } from '../shared/command-registry.js';
import { allPages, getPage, isTrashed, movePage, restorePage, updatePage } from './data/tree.js';
import { insertBlocks, listBlocks } from './data/page.js';
import { markdownToBlocks, blocksToMarkdown } from './data/markdown.js';
import { VIEW_TYPES, addView, deleteView, listProps, listRows, listViews } from './data/database.js';

export function createCommands(app) {
  const { ws, ui } = app;
  const scope = { spaceId: 'string? (personal)' };
  const target = { ...scope, pageId: 'string' };
  const overview = () => ({ status: ws.status(), unsaved: ws.hasUnsaved(), spaces: ws.allSpaces().map(
    ({ id, kind, role }) => ({ id, kind, role, personal: id === ws.personal.id }),
  ) });
  const saveToCloud = async () => {
    await ws.flushAll();
    return overview();
  };
  function resolve({ spaceId }, edit = false) {
    const space = spaceId == null ? ws.personal : ws.space(spaceId);
    if (!space?.tree) throw Error('Unknown or unavailable space');
    if (edit && !space.canEdit) throw Error('Read-only space');
    return space;
  }
  function read(space, id, edit = false) {
    const page = getPage(space.tree, id);
    if (!page || isTrashed(space.tree, id)) throw Error('Page missing or in trash');
    if (edit && page.locked) throw Error('Page locked');
    return page;
  }
  const registry = createCommandRegistry(add => {
    function page(id, summary, args, edit, run) {
      add(id, summary, { ...target, ...args }, options => {
        const space = resolve(options, edit);
        return run(space, read(space, options.pageId, edit), options);
      });
    }
    function database(id, summary, args, edit, run) {
      page(id, summary, args, edit, async (space, p, options) => {
        if (p.kind !== 'database') throw Error('Expected database page');
        return run(await space.doc(p.id), options, space);
      });
    }
    add('space.overview', 'Inspect spaces and sync status', {}, overview);
    add('space.list', 'List space IDs and roles', {}, () => ({ spaces: overview().spaces }));
    add('space.save', 'Flush open spaces and report sync status', {}, saveToCloud);
    add('page.list', 'List pages including nested pages', { ...scope, trash: 'boolean?' }, args => {
      const { tree } = resolve(args);
      return { pages: allPages(tree).filter(p => !!isTrashed(tree, p.id) === !!args.trash) };
    });
    add('page.search', 'Search titles and indexed content across spaces', { query: 'string', limit: 'number? (50)' },
      ({ query, limit }) => ({ matches: ws.search(query, { limit }).map(({ space, ...hit }) => ({ spaceId: space.id, ...hit })) }));
    add('page.create', 'Create root or nested page', { ...scope, parent: 'page ID?', title: 'string?', kind: 'page|database?' },
      async args => {
        const space = resolve(args, true);
        const { parent = null, title = '', kind = 'page' } = args;
        if (parent !== null) read(space, parent, true);
        if (!['page', 'database'].includes(kind)) throw Error('Invalid page kind');
        const pageId = await app.createPage(space, { parent, title, kind });
        return { pageId, page: getPage(space.tree, pageId) };
      });
    page('page.get', 'Read page metadata and blocks', {}, false, async (space, p) =>
      ({ page: p, blocks: listBlocks(await space.doc(p.id)) }));
    page('page.open', 'Open page in editor', {}, false, (space, p) => app.openPage(space, p.id));
    page('page.update', 'Rename page', { title: 'string' }, true, (space, p, { title }) => {
      if (typeof title !== 'string') throw Error('Expected title');
      updatePage(space.tree, p.id, { title }, ws.by);
      return { page: getPage(space.tree, p.id) };
    });
    page('page.append', 'Append Markdown blocks', { markdown: 'string' }, true, async (space, p, { markdown }) => {
      if (p.kind === 'database') throw Error('Use database.addRow');
      return { blockIds: insertBlocks(await space.doc(p.id), markdownToBlocks(markdown)) };
    });
    page('page.move', 'Reparent page or move to root', { parent: 'page ID or null' }, true, (space, p, { parent }) => {
      if (parent !== null) read(space, parent, true);
      if (p.row || !movePage(space.tree, p.id, parent)) throw Error('Invalid page move');
      return { page: getPage(space.tree, p.id) };
    });
    page('page.duplicate', 'Copy page and children', {}, true, async (space, p) => ({ pageId: await ws.duplicate(space, p.id) }));
    page('page.trash', 'Move page to trash', {}, true, (space, p) => ws.trash(space, p.id));
    add('page.restore', 'Restore trashed page', target, args => {
      const { tree } = resolve(args, true);
      if (!getPage(tree, args.pageId)?.trashed) throw Error('Page is not directly trashed');
      restorePage(tree, args.pageId);
      return { page: getPage(tree, args.pageId) };
    });
    database('database.get', 'Read database properties, rows and views', {}, false,
      doc => ({ props: listProps(doc), rows: listRows(doc), views: listViews(doc) }));
    database('database.addRow', 'Create a row and its page', { title: 'string?', values: 'object keyed by property ID?' }, true,
      async (doc, { pageId, title, values }, space) => ({ pageId: await ws.addRow(space, pageId, { title, values }) }));
    database('view.list', 'Read database views', {}, false, doc => ({ views: listViews(doc) }));
    database('view.add', 'Create database view', { type: Object.keys(VIEW_TYPES).join('|') + '?', name: 'string?' }, true,
      (doc, { type = 'table', name }) => {
        if (!Object.hasOwn(VIEW_TYPES, type)) throw Error('Unknown view type');
        return { viewId: addView(doc, { type, name }) };
      });
    database('view.delete', 'Remove view while retaining at least one', { viewId: 'string' }, true, (doc, { viewId }) => {
      if (!listViews(doc).some(v => v.id === viewId) || !deleteView(doc, viewId)) throw Error('Unknown or last view');
    });
    page('export.markdown', 'Return page body as Markdown', {}, false, async (space, p) => {
      if (p.kind === 'database') throw Error('Use database.get or export.page');
      return { markdown: blocksToMarkdown(listBlocks(await space.doc(p.id)), { pageTitle: id => ui.pageTitle(id, space) }) };
    });
    page('export.page', 'Export page or database through the UI', { format: 'md|html?' }, false,
      (space, p, { format = 'md' }) => {
        if (!['md', 'html'].includes(format)) throw Error('Invalid format');
        return ui.exportPage(space, p.id, format);
      });
  });
  return { overview, saveToCloud, ...registry };
}
