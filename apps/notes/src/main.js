import { createNotesCommands } from './commands.js';
import './styles/tokens.css';
import './styles/icons.css';
import './styles/components.css';
import './styles/shell.css';
import './styles/page.css';
import './styles/features.css';
import { h } from './lib/dom.js';
import { icon } from './lib/icons.js';
import { sanitizeHtml } from './lib/sanitize.js';
import { applyTheme } from './ui/prefs.js';
import { Store } from './data/store.js';
import { wandeskBackend } from './data/backend.js';
import { App } from './ui/app.js';
import { PageEditor } from './editor/page-editor.js';
import { tagStylesheet } from './editor/tag-edit.js';
import { installTooltips } from './ui/tooltip.js';

const root = document.getElementById('app');
applyTheme();

function screen(...children) {
  root.removeAttribute('aria-busy');
  root.replaceChildren(h('main.splash', { id: 'main' }, ...children));
}

function loading(text = 'Opening your notebooks...') {
  root.setAttribute('aria-busy', 'true');
  root.replaceChildren(h('div.splash', { role: 'status' }, h('img.splash-logo', { src: './favicon.svg', alt: '' }), h('div.spinner'), h('p', text)));
}

function errorScreen(title, message, retry) {
  screen(
    h('div.splash-icon', icon('cloudOff', 32)),
    h('h1.splash-title', title),
    h('p.splash-sub', message),
    retry ? h('button.btn.primary.splash-cta', { type: 'button', onclick: retry }, 'Try again') : null,
  );
}

function reloadForAccount() {
  location.hash = '';
  location.reload();
}

async function startApp(backend, user, env) {
  loading();
  const store = new Store(backend);
  try {
    await store.load();
  } catch (err) {
    console.error(err);
    errorScreen("Couldn't open your notebooks", 'Check your connection and try again.', () => location.reload());
    return;
  }
  const app = new App(root, {
    store,
    user,
    env,
    // <wandesk-user-menu> signed in or out by itself: the notebooks are the new account's.
    onSessionChange: reloadForAccount,
  });
  window.notesApp = app;
  await app.start();
  if (env === 'app') window.wandesk.ui.onWindowClose(async () => {
    try {
      app.editor.flush();
      await store.flush();
      if (store.hasUnsaved() || store.status === 'error') throw new Error('Some notes still need to be saved.');
      await window.wandesk.exit();
    } catch (error) { app.reportError(error); }
  });
  const { commands, exec } = createNotesCommands(store, app);
  window.wandesk?.app?.expose?.({
    commands, exec,
    store,
    ui: app,
    listNotebooks: () => store.notebooks || [],
    createNotebook: (name, opts) => store.createNotebook(name, opts),
    createSection: (notebookId, opts) => store.createSection(notebookId, opts),
    createPage: (sectionId, opts) => store.createPage(sectionId, opts),
    openPage: (pageId) => (typeof app.openPage === 'function' ? app.openPage(pageId) : null),
  });
  try {
    // Double-click or Open with on the Wandesk desktop, in a desktop window or a browser tab it opened. Registered
    // once the notebooks are open, as the files are imported into the section that is shown. (Files dragged in
    // from desktop folders arrive as drop events, see App.bindDriveDrops.)
    if (typeof wandesk !== 'undefined') wandesk.ui?.onLaunchedWithItems?.((items) => app.openLaunchItems(items).catch((err) => app.reportError(err)));
  } catch {
    /* an SDK without launch items */
  }
}

/** Public read-only view of a published page: #view=<read URL>. */
async function viewShared(url) {
  loading('Opening shared page...');
  let data;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    data = await res.json();
    if (data?.format !== 'notes-shared-page') throw new Error('format');
  } catch {
    errorScreen('This link has expired or was removed', 'Ask the person who shared it for a new link.');
    return;
  }
  root.removeAttribute('aria-busy');
  // Phones show one level of the app at a time and hide the page unless it
  // is the current level; the shared view only has the page.
  root.dataset.mobileView = 'page';
  const style = document.createElement('style');
  style.textContent = tagStylesheet();
  document.head.append(style);
  // The snapshot is untrusted: keep only fields of the expected types.
  const str = (v) => (typeof v === 'string' ? v : '');
  const title = str(data.title);
  const published = new Date(str(data.published));
  document.title = `${title || 'Shared page'} - Notes`;
  const host = h('div.canvas-col');
  root.replaceChildren(h('div.shared-view',
    h('header.read-only-banner', { role: 'banner' }, h('img', { src: './favicon.svg', alt: '', width: 20, height: 20 }), h('strong', 'Notes'), h('span.banner-wide', 'Shared read-only page'), h('span.banner-narrow', 'Read-only'), h('span.spacer'), Number.isNaN(published.getTime()) ? null : h('span', h('span.banner-published', 'Published '), published.toLocaleDateString())),
    h('main#main.main', host),
  ));
  installTooltips(document);
  const fakeStore = { assetUrl: async () => null, pageChanged() {} };
  const editor = new PageEditor({ store: fakeStore, host, readOnly: true });
  editor.pageEl.classList.add('read-only');
  // Nothing on a shared page need be focusable, so the canvas itself is a
  // Tab stop: arrow keys and Page Down then scroll it.
  editor.scroller.tabIndex = 0;
  const outlines = Array.isArray(data.outlines)
    ? data.outlines.map((o, i) => ({ id: `s${i}`, x: Number(o?.x) || 0, y: Number(o?.y) || 0, w: Number(o?.w) || null, html: sanitizeHtml(str(o?.html)) }))
    : [{ id: 's0', x: 48, y: 140, w: 760, html: sanitizeHtml(data.html || '') }];
  // Shared ink is untrusted: keep only well-formed numbers and hex colors.
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const color = (c) => (/^#[0-9a-f]{3,8}$/i.test(String(c)) ? c : '#1f1f1f');
  const ink = (Array.isArray(data.ink) ? data.ink : []).slice(0, 5000).flatMap((i, n) => {
    if (i?.type === 'stroke' && Array.isArray(i.points)) return [{ id: `i${n}`, type: 'stroke', color: color(i.color), width: num(i.width) || 2, highlighter: Boolean(i.highlighter), points: i.points.slice(0, 20000).map((p) => [num(p?.[0]), num(p?.[1]), num(p?.[2]) || 0.5]) }];
    if (i?.type === 'shape') return [{ id: `i${n}`, type: 'shape', kind: String(i.kind), color: color(i.color), width: num(i.width) || 2, x1: num(i.x1), y1: num(i.y1), x2: num(i.x2), y2: num(i.y2) }];
    return [];
  });
  const page = { id: 'shared', title, created: data.created, color: str(data.color) || null, rules: str(data.rules) || null, ink, outlines };
  await editor.open(page);
  // The date and time edit the page in the app; here they are plain text,
  // not buttons that take a Tab stop and do nothing.
  for (const btn of [editor.dateBtn, editor.timeBtn]) btn.replaceWith(h('span', btn.textContent));
}

async function boot() {
  const hash = location.hash;
  if (hash.startsWith('#view=')) {
    let url;
    try {
      url = decodeURIComponent(hash.slice(6));
    } catch {
      // A link cut short or mangled on the way: not a blank page.
      errorScreen("This link doesn't work", 'It may have been cut short. Ask the person who shared it to send it again.');
      return;
    }
    viewShared(url);
    return;
  }
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('local')) {
    const { localBackend } = await import('./data/local-backend.js');
    startApp(await localBackend(), { username: 'local' }, 'web');
    return;
  }
  if (typeof wandesk === 'undefined') {
    errorScreen("Couldn't reach Wandesk", 'Notes needs Wandesk to store your notebooks. Check your connection and try again.', () => location.reload());
    return;
  }
  startApp(wandeskBackend(wandesk), null, wandesk.env);
}

// A shared link pasted into a tab that already shows the app (or a link to
// the app pasted into a shared page) only changes the hash: the page that
// is loaded can't show it, so load the one that can.
window.addEventListener('hashchange', (e) => {
  const shared = (url) => {
    try {
      return new URL(url).hash.startsWith('#view=');
    } catch {
      return false;
    }
  };
  const now = location.hash.startsWith('#view=');
  if (now !== shared(e.oldURL) || (now && e.oldURL !== e.newURL)) location.reload();
});

boot();
