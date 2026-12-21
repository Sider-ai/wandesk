import { createCommands } from './commands.js';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/shell.css';
import './styles/page.css';
import './styles/editor.css';
import './styles/database.css';
import { h } from './lib/dom.js';
import { icon } from './lib/icons.js';
import { applyTheme } from './ui/prefs.js';
import { Workspace } from './data/workspace.js';
import { wandeskBackend, wandeskKv, indexedDbBackend, localKv } from './data/backend.js';
import { indexedDbCache, memoryCache } from './data/cache.js';
import { App } from './ui/app.js';

const root = document.getElementById('app');
applyTheme();

const logo = () => h('img.splash-logo', { src: './icon-192.png', alt: '', width: 48, height: 48 });

function screen(...children) {
  root.removeAttribute('aria-busy');
  root.replaceChildren(h('main.splash', { id: 'main' }, ...children));
}

function loading(text = 'Opening your wiki...') {
  root.setAttribute('aria-busy', 'true');
  root.replaceChildren(h('div.splash', { role: 'status' }, logo(), h('div.spinner', { 'aria-hidden': 'true' }), h('p.splash-sub', text)));
}

function errorScreen(title, message, retry) {
  screen(h('div.splash-icon', icon('cloudOff', 28)), h('h1.splash-title', title), h('p.splash-sub', message), retry ? h('button.btn.primary.splash-cta', { type: 'button', onclick: retry }, 'Try again') : null);
}

async function profilePicture() {
  try {
    return (await wandesk.auth.getProfilePicture?.()) || null;
  } catch {
    return null;
  }
}

async function start({ backend, kv, cache, user, env, picture }) {
  loading();
  const ws = new Workspace({ backend, kv, cache, user });
  try {
    await ws.start();
  } catch (err) {
    console.error(err);
    errorScreen('Could not open your wiki', 'Check your connection and try again.', () => location.reload());
    return;
  }
  const app = new App(root, { ws, user, env, picture: null, wandesk: typeof wandesk === 'undefined' ? null : wandesk });
  window.wikiApp = app;
  await app.start();
  const shortcuts = {
    ws,
    ui: app,
    listSpaces: () => ws.spaces || [],
    createPage: (space, opts) => ws.createPage(space || ws.personal || ws.spaces?.[0], opts),
    openPage: (space, pageId) => app.open(space || ws.personal, pageId),
  };
  window.wandesk?.app?.expose?.(Object.assign(shortcuts, createCommands(shortcuts)));
  Promise.resolve(picture).then((p) => p && app.setPicture(p));
}

async function boot() {
  const params = new URLSearchParams(location.search);
  if (import.meta.env.DEV && params.has('local')) {
    // Development sandbox: everything stays in this browser, no Wandesk account.
    const user = { username: params.get('as') || 'you', uuid: 'local', sandbox: true };
    const ns = user.username === 'you' ? '' : `-${user.username}`;
    const backend = await indexedDbBackend(`wiki-local${ns}`);
    start({ backend, kv: localKv(`wiki-local${ns}:`), cache: memoryCache(), user, env: 'web', picture: null });
    return;
  }
  if (typeof wandesk === 'undefined') {
    errorScreen('Could not reach WanDesk', 'Wiki keeps your pages in your Wandesk cloud. Check your connection and try again.', () => location.reload());
    return;
  }
  const env = wandesk.env;
  loading();
  let user = null;
  try {
    user = await wandesk.auth.getUser();
  } catch {
    /* pages still load; the avatar falls back to initials */
  }
  start({
    backend: wandeskBackend(wandesk),
    kv: wandeskKv(wandesk),
    cache: await indexedDbCache(),
    user,
    env,
    picture: profilePicture(),
  });
}

boot();
