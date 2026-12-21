/**
 * Entry point: apply the theme, connect to Wandesk (sign-in state, profile
 * picture, launch items), build the app and register feature modules.
 */
import './styles/index.css';
import { createCommands } from './commands.js';
import { Prefs } from './prefs.js';
import { App } from './app.js';
import { applyTheme } from './theme.js';
import { installFeatures } from './features.js';
import { svgToDocument, svgToNodes } from './features/io/svg-import.js';
import { recent } from './features/files/recent.js';
import { placeImported } from './features/io/place.js';
import { editorSVG } from './features/io/svg-export.js';

const prefs = new Prefs();
applyTheme(prefs.get('theme'));

function waitForWandesk(timeout = 5000) {
  return new Promise((resolve) => {
    if (typeof window.wandesk !== 'undefined') return resolve(window.wandesk);
    const t0 = performance.now();
    const tick = () => {
      if (typeof window.wandesk !== 'undefined') resolve(window.wandesk);
      else if (performance.now() - t0 > timeout) resolve(null);
      else setTimeout(tick, 50);
    };
    tick();
  });
}

async function profile(wandesk) {
  try {
    const user = await wandesk.auth.getUser();
    let picture = null;
    try {
      picture = await wandesk.auth.getProfilePicture();
    } catch {
      picture = null;
    }
    return { user, picture };
  } catch {
    return { user: null, picture: null };
  }
}

async function boot() {
  const root = document.getElementById('app');
  const wandesk = await waitForWandesk();
  await recent.load();
  const env = wandesk?.env || 'web';
  // In a browser tab the Wandesk desktop opened, the session is handed over a moment after load:
  // wait for it (briefly), so the app starts signed in and the file it was opened with can be read.
  if (typeof wandesk?.openerLaunch_?.then === 'function') {
    await Promise.race([Promise.resolve(wandesk.openerLaunch_).catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
  }
  let user = null;
  let picture = null;
  if (wandesk) ({ user, picture } = await profile(wandesk));

  const app = new App(root, {
    prefs,
    env,
    user,
    picture,
    onSessionChange: wandesk
      ? async () => {
          const p = await profile(wandesk);
          app.setUser(p.user, p.picture);
        }
      : null,
  });
  app.wandesk = wandesk;
  installFeatures(app);
  app.start();
  window.addEventListener('themechange', () => {
    for (const v of app.views.values()) v.refreshColors();
    app.rulers?.refresh();
  });
  app.emit('ready');
  if (!app.editors.length && app.prefs.get('showStartScreen') !== false) app.showHome();
  if (import.meta.env.DEV) window.vs = app;

  const api = {
    app,
    overview() {
      const ed = app.editor;
      const ab = ed?.doc?.artboards?.[0];
      return {
        openDocuments: app.editors.map((e) => ({
          name: e.doc?.name || 'Untitled',
          width: e.doc?.artboards?.[0]?.w || 0,
          height: e.doc?.artboards?.[0]?.h || 0,
          layers: e.doc?.layers().length || 0,
        })),
        active: ed
          ? {
              name: ed.doc?.name || 'Untitled',
              width: ab?.w || 0,
              height: ab?.h || 0,
              layers: ed.doc?.layers().length || 0,
            }
          : null,
      };
    },
    newDocument(opts = {}) {
      const ed = app.newDocument(opts);
      const ab = ed?.doc?.artboards?.[0];
      return { ok: true, name: ed?.doc?.name, width: ab?.w || 0, height: ab?.h || 0 };
    },
    importSvg(svgText, { name = 'Untitled' } = {}) {
      if (typeof svgText !== 'string' || !svgText.trim()) throw new Error('svgText is required');
      const doc = svgToDocument(svgText, { name });
      const ed = app.addDocument(doc);
      const view = app.views.get(ed);
      ed.fitArtboard();
      view?.invalidate?.();
      const ab = ed?.doc?.artboards?.[0];
      return { ok: true, name: ed?.doc?.name, width: ab?.w || 0, height: ab?.h || 0, layers: ed?.doc?.layers().length || 0 };
    },
    addSvgNodes(svgText) {
      if (!app.editor) throw new Error('No active document');
      const nodes = svgToNodes(svgText);
      const placed = placeImported(app, app.editor, nodes);
      return { ok: !!placed, added: placed ? 1 : 0 };
    },
    exportSvg(opts = {}) {
      if (!app.editor) throw new Error('No active document');
      return editorSVG(app.editor, opts);
    },
    async saveToCloud(path) {
      if (!app.editor) throw new Error('No active document');
      const svg = editorSVG(app.editor);
      const raw = typeof path === 'string' && path.trim() ? path.trim().replace(/^\/+/, '') : `VectorStudio/${(app.editor.doc?.name || 'design').replace(/\.svg$/i, '')}.svg`;
      const target = /\.svg$/i.test(raw) ? raw : `${raw}.svg`;
      const written = await window.wandesk.fs.write(target, new Blob([svg], { type: 'image/svg+xml' }), { overwrite: true, createMissingParents: true });
      return { ok: true, path: written?.path || target };
    },
  };
  window.wandesk?.app?.expose?.({ ...api, ...createCommands(api) });
}

boot();
