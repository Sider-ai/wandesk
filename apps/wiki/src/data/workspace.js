/**
 * Everything the signed-in person can open: their private pages, the shared
 * spaces they own or joined, and small per-person lists (favorites, recent
 * pages, joined spaces) kept in wandesk.kv. Page content never goes in kv.
 */
import { Y, makeDoc, local } from './ydoc.js';
import { Emitter } from '../lib/emitter.js';
import { PersonalSpace } from './personal.js';
import { memoryCache } from './cache.js';
import { addPage, getPage, allPages, deletePage, descendants, ancestors, isTrashed, displayTitle, trashPage, updatePage } from './tree.js';
import { insertBlocks, pageText } from './page.js';
import { initDatabase, addView, listProps, addRow, ensureOption, updateView, listViews, listRows, deleteRows } from './database.js';
import { exportSubtree, importSubtree, cloneSubtree, cloneDocContent } from './transfer.js';
import { templateById } from './templates.js';
import { debounce } from '../lib/dom.js';

const KEYS = { favorites: 'wiki-space:favorites', recents: 'wiki-space:recents' };
const MAX_RECENTS = 30;

export class Workspace extends Emitter {
  /**
   * @param backend  storage for private pages (see backend.js)
   * @param kv       small settings store ({ get, set })
   */
  constructor({ backend, kv, cache = memoryCache(), user = null }) {
    super();
    this.user = user;
    this.kv = kv;
    this.cache = cache;
    this.personal = new PersonalSpace({ backend, cache, user });
    this.spaces = new Map([['personal', this.personal]]);
    this.favorites = [];
    this.recents = [];
    this.index = new Map();
    this.saveRecents = debounce(() => this.kv.set(KEYS.recents, this.recents).catch(() => {}), 1500);
    this.wire(this.personal);
  }

  get by() {
    return this.user?.username || null;
  }

  async start() {
    const fresh = await this.personal.open();
    const [favorites, recents, index] = await Promise.all([
      this.kv.get(KEYS.favorites).catch(() => null),
      this.kv.get(KEYS.recents).catch(() => null),
      this.cache.get(this.indexKey()).catch(() => null),
    ]);
    this.favorites = Array.isArray(favorites) ? favorites : [];
    this.recents = Array.isArray(recents) ? recents : [];
    if (index && typeof index === 'object') for (const [k, v] of Object.entries(index)) this.index.set(k, v);
    return { fresh };
  }

  indexKey() {
    return `${this.user?.uuid || this.user?.username || 'me'}/index`;
  }

  wire(space) {
    space.on('status', () => this.emit('status', this.status()));
    space.on('role', () => this.emit('spaces'));
    space.on('meta', () => this.emit('spaces'));
    space.on('presence', (roster) => this.emit('presence', space, roster));
    space.on('refused', (err) => this.emit('error', err.message || 'A change could not be saved.'));
    space.on('reset', (id) => this.emit('reset', space, id));
  }

  /** Overall save status across spaces. */
  status() {
    const all = [...this.spaces.values()].map((s) => s.status);
    for (const s of ['error', 'offline', 'saving']) if (all.includes(s)) return s;
    return 'saved';
  }

  allSpaces() {
    return [...this.spaces.values()];
  }

  space(id) {
    return this.spaces.get(id) || null;
  }

  /** Finds a page in any open space. */
  locate(pageId) {
    for (const space of this.spaces.values()) {
      if (space.tree && getPage(space.tree, pageId)) return space;
    }
    return null;
  }

  /** Creates a page (optionally from a template). Returns its id. */
  async createPage(space, { parent = null, title = '', kind = 'page', template = null, after = null, icon = null } = {}) {
    if (template) return this.createFromTemplate(space, template, { parent, title, after });
    const id = addPage(space.tree, { parent, title, kind, icon, after, by: this.by });
    if (kind === 'database') {
      const doc = await space.doc(id);
      initDatabase(doc, { props: [{ name: 'Tags', type: 'multi' }] });
    }
    return id;
  }

  async createFromTemplate(space, templateId, { parent = null, title = '', after = null } = {}) {
    const tpl = templateById(templateId);
    if (!tpl) return this.createPage(space, { parent, title, after });
    const kind = tpl.database ? 'database' : 'page';
    const id = addPage(space.tree, { parent, title: title || tpl.name, icon: tpl.icon, kind, after, by: this.by });
    const doc = await space.doc(id);
    if (tpl.database) {
      const spec = tpl.database;
      initDatabase(doc, { props: spec.props.map(({ options, ...p }) => p), view: spec.views[0] });
      const props = listProps(doc);
      for (const p of spec.props) {
        if (!Array.isArray(p.options)) continue;
        const prop = props.find((x) => x.name === p.name);
        for (const o of p.options) ensureOption(doc, prop.id, o);
      }
      for (const v of spec.views.slice(1)) addView(doc, { type: v });
      const status = listProps(doc).find((p) => p.type === 'status');
      for (const r of spec.rows) {
        const values = {};
        if (status && r.status !== undefined) values[status.id] = status.options[r.status]?.id;
        const rowId = addRow(doc, { values });
        addPage(space.tree, { id: rowId, parent: id, title: r.title, row: true, by: this.by });
      }
      // Boards group by status.
      for (const v of listViews(doc)) if (v.type === 'board' && !v.groupBy && status) updateView(doc, v.id, { groupBy: status.id });
    } else {
      insertBlocks(doc, tpl.blocks());
    }
    return id;
  }

  /** Adds a database row and its page. */
  async addRow(space, dbId, { values = {}, title = '', after = null } = {}) {
    const doc = await space.doc(dbId);
    const id = addRow(doc, { values, after });
    addPage(space.tree, { id, parent: dbId, title, row: true, by: this.by });
    return id;
  }

  /* ---------- trash ---------- */

  trash(space, pageId) {
    trashPage(space.tree, pageId, this.by);
    this.favorites = this.favorites.filter((f) => !(f.space === space.id && descendants(space.tree, pageId).includes(f.page)));
    this.kv.set(KEYS.favorites, this.favorites).catch(() => {});
    this.emit('favorites');
  }

  async deleteForever(space, pageId) {
    const page = getPage(space.tree, pageId);
    // A row also leaves its database.
    if (page?.row && page.parent) deleteRows(await space.doc(page.parent), [pageId]);
    const ids = deletePage(space.tree, pageId);
    await space.deleteDocs(ids);
    for (const id of ids) this.index.delete(`${space.id}|${id}`);
    this.recents = this.recents.filter((r) => !(r.space === space.id && ids.includes(r.page)));
    this.saveRecents();
  }

  /* ---------- favorites and recents ---------- */

  isFavorite(space, pageId) {
    return this.favorites.some((f) => f.space === space.id && f.page === pageId);
  }

  async toggleFavorite(space, pageId) {
    if (this.isFavorite(space, pageId)) this.favorites = this.favorites.filter((f) => !(f.space === space.id && f.page === pageId));
    else this.favorites = [...this.favorites, { space: space.id, page: pageId }];
    this.emit('favorites');
    await this.kv.set(KEYS.favorites, this.favorites).catch(() => {});
  }

  moveFavorite(from, to) {
    const list = [...this.favorites];
    const [item] = list.splice(from, 1);
    list.splice(to, 0, item);
    this.favorites = list;
    this.emit('favorites');
    this.kv.set(KEYS.favorites, this.favorites).catch(() => {});
  }

  visited(space, pageId) {
    this.recents = [{ space: space.id, page: pageId, at: Date.now() }, ...this.recents.filter((r) => !(r.space === space.id && r.page === pageId))].slice(0, MAX_RECENTS);
    this.saveRecents();
  }

  /** Recent pages that still exist. */
  recentPages() {
    return this.recents
      .map((r) => {
        const space = this.space(r.space);
        const page = space?.tree && getPage(space.tree, r.page);
        return page && !isTrashed(space.tree, r.page) ? { space, page, at: r.at } : null;
      })
      .filter(Boolean);
  }

  /* ---------- search ---------- */

  noteText(space, pageId, doc) {
    const key = `${space.id}|${pageId}`;
    const text = pageText(doc, { limit: 20000 }).slice(0, 20000);
    if (this.index.get(key)?.text === text) return;
    this.index.set(key, { text, at: Date.now() });
    clearTimeout(this.indexTimer);
    this.indexTimer = setTimeout(() => this.cache.set(this.indexKey(), Object.fromEntries(this.index)).catch(() => {}), 2000);
  }

  /** Reads pages that are not indexed yet, slowly, so search covers them. */
  async indexInBackground(signal) {
    for (const space of this.spaces.values()) {
      for (const p of allPages(space.tree || new Y.Doc())) {
        if (signal?.aborted) return;
        const key = `${space.id}|${p.id}`;
        if (this.index.has(key) || p.kind === 'database') continue;
        try {
          const doc = await space.doc(p.id);
          this.noteText(space, p.id, doc);
        } catch {
          /* try again another time */
        }
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }

  /** Pages matching a query, best first: title matches, then text matches. */
  search(query, { limit = 50 } = {}) {
    const q = query.trim().toLowerCase();
    const results = [];
    for (const space of this.spaces.values()) {
      if (!space.tree) continue;
      for (const page of allPages(space.tree)) {
        if (isTrashed(space.tree, page.id)) continue;
        const title = displayTitle(page);
        const lower = title.toLowerCase();
        let score = 0;
        let snippet = '';
        if (!q) score = page.updated || 1;
        else if (lower === q) score = 4e15;
        else if (lower.startsWith(q)) score = 3e15;
        else if (lower.includes(q)) score = 2e15;
        else {
          const text = this.index.get(`${space.id}|${page.id}`)?.text || '';
          const i = text.toLowerCase().indexOf(q);
          if (i >= 0) {
            score = 1e15;
            const start = Math.max(0, i - 40);
            snippet = `${start ? '...' : ''}${text.slice(start, i + q.length + 80).replace(/\s+/g, ' ')}`;
          }
        }
        if (!score) continue;
        results.push({ space, page, title, snippet, score: score + (page.updated || 0) / 1e3, path: ancestors(space.tree, page.id).slice(0, -1).map(displayTitle) });
      }
    }
    return results.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  /* ---------- copy and move ---------- */

  async duplicate(space, pageId) {
    const page = getPage(space.tree, pageId);
    if (page?.row) return this.duplicateRow(space, pageId);
    return cloneSubtree(space, pageId, { by: this.by });
  }

  /** A copy of a database row, with its values and content, right below it. */
  async duplicateRow(space, rowId) {
    const page = getPage(space.tree, rowId);
    const db = await space.doc(page.parent);
    const values = listRows(db).find((r) => r.id === rowId)?.values || {};
    const id = addRow(db, { values, after: rowId });
    addPage(space.tree, { id, parent: page.parent, title: `${page.title || 'Untitled'} (copy)`, icon: page.icon || null, row: true, by: this.by });
    const content = new Y.Doc();
    cloneDocContent(await space.doc(rowId), content, new Map());
    if (content.getMap('blocks').size) await space.putDoc(id, Y.encodeStateAsUpdate(content));
    return id;
  }

  /** Moves a page (with its subpages) to another space, under a parent. */
  async moveToSpace(from, pageId, to, parent = null) {
    if (from === to) return false;
    if (getPage(from.tree, pageId)?.row) throw new Error('Database rows stay in their database.');
    await from.ensureSaved();
    const bundle = await exportSubtree(from, pageId);
    await importSubtree(from, to, bundle, parent);
    // The source goes only once the copy is confirmed saved.
    await to.ensureSaved();
    await this.removeMoved(from, pageId, to);
    return true;
  }

  async removeMoved(from, pageId, to) {
    const ids = deletePage(from.tree, pageId);
    await from.deleteDocs(ids);
    const moved = new Set(ids);
    const remap = (list) => list.map((x) => (x.space === from.id && moved.has(x.page) ? { ...x, space: to.id } : x));
    this.favorites = remap(this.favorites);
    this.recents = remap(this.recents);
    for (const id of ids) {
      const v = this.index.get(`${from.id}|${id}`);
      if (v) {
        this.index.delete(`${from.id}|${id}`);
        this.index.set(`${to.id}|${id}`, v);
      }
    }
    this.kv.set(KEYS.favorites, this.favorites).catch(() => {});
    this.saveRecents();
    this.emit('favorites');
  }

  hasUnsaved() {
    return [...this.spaces.values()].some((s) => s.hasUnsaved());
  }

  async flushAll() {
    await Promise.allSettled([...this.spaces.values()].map((s) => s.flushAll()));
  }

  close() {
    for (const s of this.spaces.values()) s.close();
  }
}

export { makeDoc, local, updatePage };
