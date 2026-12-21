import { createCalendarCommands } from './commands.js';
import { database } from './database.js';
import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/views.css';
import './styles/offline.css';

import { el, clear } from './js/dom.js';
import { toast } from './js/toast.js';
import { getUser } from './js/auth.js';
import { createStore } from './js/store.js';
import { createApp, applyTheme } from './js/app.js';
import { createOfflineKv } from './js/offline-store.js';
import { createPagedKv } from './js/paged-kv.js';
import { createOffline, renderOfflineScreen } from './js/offline.js';
import { createContacts } from './js/contacts.js';
import { createMeetings } from './js/meetings.js';
import { grantedScope, readLaunchContext } from './js/api/protocol.js';
import { createMethods } from './js/api/methods.js';
import { startApiServer } from './js/api/server.js';
import { createSampleDataPopulator } from './js/demo.js';

let demoSession = null;
window.calendar = { populateSampleData: createSampleDataPopulator(() => demoSession) };

const root = document.getElementById('app');

let launch = { callerApp: '', serviceMode: false, inWandeskApp: false };

function showLoading(message = 'Loading your calendar…') {
  clear(root);
  root.append(
    el('div', { class: 'screen loading-screen' }, [
      el('div', { class: 'spinner' }),
      el('p', { text: message }),
    ]),
  );
}

function showError(message) {
  clear(root);
  // Terminal, interactive screen — no longer "busy" (mirrors app.js / offline.js).
  root.removeAttribute('aria-busy');
  root.append(
    el('div', { class: 'screen' }, [
      el('div', { class: 'auth-card' }, [
        el('img', { class: 'auth-card__logo', src: './icon-192.png', alt: 'Calendar', width: '56', height: '56' }),
        el('h1', { class: 'auth-card__title', text: 'Something went wrong' }),
        el('p', { class: 'auth-card__sub', text: message }),
        el('button', {
          class: 'btn btn--primary btn--block',
          type: 'button',
          text: 'Reload',
          on: { click: () => window.location.reload() },
        }),
      ]),
    ]),
  );
}

/** Run `fn` once the browser is idle, so background work never delays a render.
 *  Falls back to a plain delay where requestIdleCallback is unavailable. */
function whenIdle(fn, timeout = 3000) {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout });
  else setTimeout(fn, 1200);
}

function waitForWandesk(timeout = 8000) {
  return new Promise((resolve, reject) => {
    if (typeof wandesk !== 'undefined' && wandesk.kv) return resolve();
    const started = Date.now();
    const iv = setInterval(() => {
      if (typeof wandesk !== 'undefined' && wandesk.kv) {
        clearInterval(iv);
        resolve();
      } else if (Date.now() - started > timeout) {
        clearInterval(iv);
        reject(new Error('timeout'));
      }
    }, 60);
  });
}

// Re-entrancy guard: a double-click on the offline "Retry" (or a fast repeat of
// any boot trigger) must not spin up a second app instance — that would leak a
// second reminder scheduler, tick, and event listeners with no teardown.
let booting = false;
async function boot() {
  if (booting) return;
  booting = true;
  try {
    await bootInner();
  } finally {
    booting = false;
  }
}

async function bootInner() {
  demoSession = null;
  showLoading();

  try {
    await waitForWandesk();
  } catch {
    // Offline with no SDK cached (e.g. first-ever visit offline): a friendly
    // offline screen beats a generic "check your connection" error.
    if (navigator.onLine === false) renderOfflineScreen(root, { onRetry: boot });
    else showError('Could not load Wandesk SDK. Please check your connection and reload.');
    return;
  }

  // Safe to read the launch parameters now: they come off the SDK, which the
  // page loads synchronously before this module, but only `wandesk.env` tells us
  // whether we are an app window at all.
  launch = readLaunchContext(window);
  if (launch.serviceMode) {
    // Another app launched us purely for the API — no UI, no window.
    await bootService();
    return;
  }

  try {
    const user = await getUser();
    const scope = await wandesk.db.scope().catch(() => null);
    // Wrap the database so store.load() transparently falls back to a local
    // snapshot when offline. The store is otherwise unchanged.
    // Listings go page by page, so the store can trust each one as complete.
    const cloudKv = createPagedKv(database);
    const kv = createOfflineKv(cloudKv);
    kv.ensureUser(scope?.id);

    const rawStore = createStore(kv);
    // React to the initially-loaded theme as early as possible.
    kv.resetReachable();
    await rawStore.load();

    const effectivelyOffline = navigator.onLine === false || kv.wasOffline();
    if (effectivelyOffline && !kv.hasSnapshot()) {
      // Offline and never synced on this device — nothing to show. Don't render
      // an empty calendar that looks like data loss.
      renderOfflineScreen(root, { onRetry: boot });
      return;
    }

    applyTheme(rawStore.getSettings().theme);

    const offline = createOffline({
      toast,
      // Reconnect heals staleness: a real cloud reload (which also refreshes the
      // snapshot). Resolves true only if the cloud was actually reachable.
      onReconnectRefresh: async () => {
        kv.resetReachable();
        await rawStore.load();
        return !kv.wasOffline();
      },
    });
    // The app only ever sees the gated store, so every write path is guarded
    // with no change to app.js / views / drag.
    const store = offline.gate(rawStore);
    // Launched by an app we serve, but with a window of our own (the caller
    // asked for the calendar, not the headless service). Serve the API from
    // here too, so it isn't forced to open a second, hidden instance to talk to
    // us. The gated store is deliberate: a write from another app while we're
    // offline is refused exactly like one of the user's own.
    if (launch.callerApp) serveApi(launch.callerApp, { store });
    // Keep this account’s guest suggestions separate from other desktop sessions.
    const contacts = createContacts({
      userKey: scope?.id || '',
    });
    // Meeting links for the WanDesk Meetings app, minted locally from its
    // published stateless recipe (see meetings.js) — no API, no launch,
    // works on the open web too.
    const meetings = createMeetings();
    const app = createApp(root, { store, user, contacts, meetings });
    const { commands, exec } = createCalendarCommands(store, app);
    window.wandesk?.app?.expose?.({
      commands, exec,
      store,
      ui: app,
      listEvents: (from, to) => (from && to ? store.getEventsInRange(new Date(from), new Date(to)) : store.getAllEvents()),
      saveEvent: async (input) => {
        const ev = await store.saveEvent(input);
        app.render();
        return ev;
      },
      deleteEvent: async (id) => {
        await store.deleteEvent(id);
        app.render();
        return { ok: true, id };
      },
      listTasks: () => store.getAllTasks(),
      saveTask: async (input) => {
        const task = await store.saveTask(input);
        app.render();
        return task;
      },
      showDate: (date, view = 'week') => {
        const d = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00`) : new Date(date);
        app.showDate(d, view);
        return { ok: true, date: d.toISOString(), view };
      },
    });
    demoSession = { store, app };
    offline.bindRender(app.render);
    offline.start({ online: !effectivelyOffline });
    // Read the address book now rather than when someone starts typing a guest.
    // Reading it means launching Contacts, and a launch is the one thing here
    // that can disturb the window the user is working in — far better that it
    // happens as the calendar opens, with nothing half-typed to lose. Usually a
    // no-op: the snapshot from a previous session is restored from disk instead.
    // Deferred to idle so it never competes with the first render, and skipped
    // while offline (there is nothing to launch into).
    if (!effectivelyOffline) whenIdle(() => contacts.warm());
    // Coming back to the calendar is the other half of that: the most likely
    // reason someone was away is that they were in Contacts adding the person
    // they are about to invite. Re-read then (throttled inside `revalidate`, and
    // only for someone who has used suggestions this session, so an idle tab
    // never launches anything).
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (navigator.onLine === false || !contacts.inUse()) return;
      contacts.revalidate();
    });
  } catch (err) {
    console.error(err);
    if (navigator.onLine === false) renderOfflineScreen(root, { onRetry: boot });
    else showError('We could not load your calendar. Please try again.');
  }
}

/* ---- App-to-app API ------------------------------------------------------ */

// How long a headless service instance stays alive with nothing to do. The
// client re-launches us on demand, and closing the window frees the connection
// on both sides, so a short-lived service is the tidy default.
const SERVICE_IDLE_MS = 5 * 60 * 1000;

// The API server this instance is running, if any. Kept so a second boot —
// the offline screen's Retry re-runs bootInner — replaces it instead of
// stacking a second listener on the same connection, which would answer every
// request twice.
let apiServer = null;

/** Hand the API to the app that launched us. Returns the server, or null when
 *  that app has no grant (see js/api/protocol.js). */
function serveApi(callerApp, { store, onActivity } = {}) {
  let connection = null;
  try {
    connection = wandesk.ui.parentApp();
  } catch {
    return null;
  }
  if (!connection) return null;
  if (apiServer) apiServer.stop();
  // A scoped grant (Meetings sees only events with a meeting link) is applied
  // inside the method table, from the caller's identity — never from anything
  // the caller sends.
  const scope = grantedScope(callerApp);
  apiServer = startApiServer({
    connection,
    callerApp,
    methods: createMethods({ store, scope }),
    scope,
    subscribe: (fn) => store.subscribe(fn),
    // So a `changed` notice means the calendar changed, and not that the store
    // emitted — which it also does for a re-read, and for settings and tasks.
    revision: () => store.revision(),
    onActivity,
  });
  return apiServer;
}

/**
 * Headless boot: another app launched us purely to use the calendar API, so
 * there is no UI to mount and no window to show. index.html has already hidden
 * the window (before this bundle loaded, to avoid a flash); we hide again here
 * because that early attempt is best-effort.
 *
 * Note what this instance deliberately does NOT start: no reminder scheduler, no
 * RSVP sync, and no address-book client. A service instance is one caller's
 * question answered, not a second calendar running in the background — and the
 * contacts client in particular would have this app launching the very app most
 * likely to have launched it.
 */
async function bootService() {
  hideWindow();
  // The plain cloud store: the offline snapshot and its write-gate exist to keep
  // a *window* usable and honest while disconnected, and a caller is better told
  // that a read failed than handed this device's last-synced copy of a calendar
  // it is about to write to.
  const store = createStore(createPagedKv(database));

  let idleTimer = null;
  const touch = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (apiServer) apiServer.stop();
      // Every other exit() here checks the return: on a desktop without
      // wandesk.exit, exiting silently would leave a hidden zombie whose
      // stopped server answers nothing. Show the window (its panel already
      // says it can be closed) so the instance is at least visible.
      if (!exit()) {
        renderServicePanel(launch.callerApp, 'idle');
        showWindow();
      }
    }, SERVICE_IDLE_MS);
  };
  const server = serveApi(launch.callerApp, { store, onActivity: touch });

  if (!server) {
    // Not an app we serve. Don't linger as an invisible process: close the
    // window if we can, and otherwise show it with an explanation rather than
    // leaving a hidden instance the user can't see.
    console.warn(
      `[calendar] "${launch.callerApp || 'an unidentified app'}" is not allowed to use the calendar API`,
    );
    renderServicePanel(launch.callerApp, 'denied');
    if (!exit()) showWindow();
    return;
  }

  renderServicePanel(launch.callerApp, 'serving');
  touch();
}

const SERVICE_PANEL_COPY = {
  serving: (app) =>
    `${app} is using your calendar. Nothing leaves your Wandesk account, and you can close this window at any time.`,
  denied: (app) => `${app} asked to use your calendar and was not allowed to. You can close this window.`,
  idle: (app) => `${app} finished using your calendar. You can close this window.`,
};

/** What the user would see if hiding the window failed, or if they un-hide it
 *  from the taskbar. */
function renderServicePanel(callerApp, mode) {
  clear(root);
  root.removeAttribute('aria-busy');
  // The caller's name comes from the launch URL, so it goes in as text, never
  // as markup.
  const app = callerApp ? callerApp[0].toUpperCase() + callerApp.slice(1) : 'Another app';
  root.append(
    el('div', { class: 'screen' }, [
      el('div', { class: 'auth-card' }, [
        el('img', {
          class: 'auth-card__logo',
          src: './icon-192.png',
          alt: 'Calendar',
          width: '56',
          height: '56',
        }),
        el('h1', { class: 'auth-card__title', text: 'Calendar' }),
        el('p', {
          class: 'auth-card__sub',
          text: (SERVICE_PANEL_COPY[mode] || SERVICE_PANEL_COPY.serving)(app),
        }),
      ]),
    ]),
  );
}

function hideWindow() {
  try {
    wandesk.ui.hideWindow();
  } catch {
    /* best-effort: an older desktop may not support it */
  }
}

function showWindow() {
  try {
    wandesk.ui.showWindow();
  } catch {
    /* best-effort */
  }
}

/** Close this instance. Returns false when the SDK can't (nothing happened). */
function exit() {
  try {
    if (typeof wandesk.exit !== 'function') return false;
    wandesk.exit(0);
    return true;
  } catch {
    return false;
  }
}

// No listener for `prefers-color-scheme`: with no explicit theme the OS scheme
// is followed entirely in CSS (tokens.css) and by the media-scoped
// <meta name="theme-color"> pair in index.html, both of which the browser
// re-evaluates on its own. There is nothing for script to do, which is why the
// handler that used to sit here had an empty body.
boot();
