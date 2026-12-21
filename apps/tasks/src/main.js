import { createTasksCommands } from './commands.js';
import './styles/index.css';
import { el } from './lib/dom.js';
import { icon } from './ui/icons.js';
import { store, MIRROR_KEY } from './lib/store.js';
import { applyTheme } from './ui/theme.js';
import { mountShell } from './ui/shell.js';
import { shouldOnboard, openOnboarding } from './ui/onboarding.js';
import { maybeNotifyDue, catchUpMissedReminders, scheduleTaskReminders } from './lib/reminders.js';
import { debounce } from './lib/util.js';
import { toast } from './ui/toast.js';
import { sharedView } from './views/shared.js';

const appRoot = document.getElementById('app');

/**
 * The SDK failed to load (offline launch, CDN outage) but this device has
 * a mirror: boot read-write against it. Every cloud call rejects, which
 * the store already treats as "queue and retry" — reconnecting just needs
 * a reload to get the real SDK.
 */
function installOfflineShim() {
  const offline = async () => { throw new Error('Offline: WanDesk SDK not loaded'); };
  window.wandesk = {
    env: 'web',
    offlineShim: true,
    db: { scope: offline, transaction: offline },
    kv: { get: offline, set: offline, del: offline },
    fs: { write: offline, read: offline, delete: offline, getReadURL: offline },
    auth: { getUser: offline },
  };
  store.cloud = window.wandesk;
  window.addEventListener('online', () => {
    toast('Back online', {
      icon: 'cloud',
      duration: 10000,
      action: { label: 'Reload to sync', onClick: () => location.reload() },
    });
  });
}

function showError(title, message, onRetry) {
  appRoot.replaceChildren(el('div.auth-view', {},
    el('div.empty-icon', { html: icon('wifiOff', 30) }),
    el('h1.auth-title', { style: { fontSize: '22px' } }, title),
    el('p.auth-sub', {}, message),
    el('button.btn.btn-primary.auth-cta', { onclick: onRetry }, 'Try again')
  ));
}

/** Shared-link viewers read a public snapshot; no sign-in, no store. */
function mountSharedViewer() {
  document.title = 'Shared list · Tasks';
  appRoot.replaceChildren(
    el('main.main', { id: 'main' },
      el('div.content', { style: { maxWidth: '640px' } }, sharedView())
    )
  );
  window.addEventListener('hashchange', () => location.reload());
}

async function start() {
  if (location.hash.startsWith('#/shared')) {
    mountSharedViewer();
    return;
  }

  if (typeof wandesk === 'undefined') {
    // A device that has synced before can still work from its mirror.
    let hasMirror = false;
    try { hasMirror = !!localStorage.getItem(MIRROR_KEY); } catch {}
    if (!hasMirror) {
      showError('Could not reach WanDesk', 'The WanDesk SDK failed to load. Check your connection and try again.', () => location.reload());
      return;
    }
    installOfflineShim();
  }

  await boot();
}

async function boot() {
  try {
    await store.init();
  } catch (err) {
    console.error(err);
    if (!navigator.onLine) {
      showError('You are offline', 'This device has no local copy of your tasks yet. Connect once and they will be available offline from then on.', () => location.reload());
    } else {
      showError('Could not load your tasks', 'Something went wrong talking to your Wandesk cloud.', () => location.reload());
    }
    return;
  }

  // Settings win over the pre-paint localStorage value (they sync across devices).
  applyTheme(store.settings.theme || 'system');
  mountShell(appRoot);
  const { commands, exec } = createTasksCommands(store, applyTheme);
  window.wandesk?.app?.expose?.({
    commands, exec,
    store,
    listLists: () => store.lists || [],
    listTasks: () => store.tasks || [],
    addList: (data) => store.addList(data),
    addTask: (data) => store.addTask(data),
    updateTask: (id, patch) => store.updateTask(id, patch),
    completeTask: (id, opts) => store.completeTask(id, opts),
    deleteTask: (id) => (typeof store.deleteTask === 'function' ? store.deleteTask(id) : null),
    flush: () => store.flushPending(),
  });

  // First run on an empty dataset → guided start (or sample data).
  if (shouldOnboard(store)) openOnboarding();

  setupOfflineBanner();

  // Housekeeping after first paint: due reminders, then archive old
  // completions so the hot document stays small.
  setTimeout(() => {
    try { maybeNotifyDue(store); } catch {}
    try { catchUpMissedReminders(store); } catch {}
    try { scheduleTaskReminders(store); } catch {}
    store.archiveOldCompleted().catch(() => {});
    store.syncShares().catch(() => {});
  }, 800);

  // Keep per-task reminder timers current: every data change can move a
  // fire time, and background tabs throttle timers, so re-arm (and catch
  // up on anything the throttled tab slept through) when visible again.
  const rearm = debounce(() => { try { scheduleTaskReminders(store); } catch {} }, 400);
  store.addEventListener('change', rearm);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    try { catchUpMissedReminders(store); } catch {}
    try { scheduleTaskReminders(store); } catch {}
  });

  // Another device may have written while this tab was in the background:
  // refetch (and merge) whenever the tab comes back into view. The store
  // throttles bursts and skips the network when offline.
  const refresh = () => {
    if (document.visibilityState !== 'visible') return;
    store.refreshFromCloud().catch(() => {});
    // Writes can fail without the device ever going offline, so no 'online'
    // event would retry them; coming back to the tab is the other chance.
    if (store.pendingWrites()) store.flushPending().catch(() => {});
  };
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', refresh);
}

/**
 * One banner for "your changes are not in the cloud yet", whether that is
 * because the device is offline or because writes are failing while the
 * browser still believes it is online (server trouble, expired session) —
 * that second case used to be completely silent.
 */
function setupOfflineBanner() {
  let banner = null;
  let shownFor = null;

  const update = () => {
    const state = !navigator.onLine ? 'offline'
      : store.pendingWrites() > 0 ? 'unsynced' : null;
    if (state === shownFor) return;
    shownFor = state;
    banner?.remove();
    banner = null;
    if (!state) return;
    banner = el('div.offline-banner', { role: 'status', html: icon('wifiOff', 15, 2) },
      state === 'offline'
        ? ' Offline. Changes are saved here and sync when you are back'
        : ' Changes are saved here but have not reached your cloud yet');
    document.body.append(banner);
  };

  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  store.addEventListener('sync-state', update);
  update();
}

// Dev-only handle for the mock harness and console debugging.
if (import.meta.env?.DEV) window.__tasks = { store };

start();
