import { createCommands } from './commands.js';
import './styles/index.css';
import { el } from './lib/dom.js';
import { icon } from './ui/icons.js';
import { store } from './lib/store.js';
import { applyTheme } from './ui/theme.js';
import { mountShell } from './ui/shell.js';
import { shouldOnboard, openOnboarding } from './ui/onboarding.js';
import { initReminders } from './ui/reminders.js';

const appRoot = document.getElementById('app');

function showError(title, message, onRetry) {
  appRoot.replaceChildren(el('div.auth-view', {},
    el('div.empty-icon', { html: icon('cloudOff', 30) }),
    el('h1.auth-title', {}, title),
    el('p.auth-sub', {}, message),
    el('button.btn.btn-primary.auth-cta', { onclick: onRetry }, 'Try again')
  ));
}

async function start() {
  if (typeof wandesk === 'undefined') {
    showError('Could not reach Wandesk', 'The Wandesk SDK failed to load. Check your connection and try again.', () => location.reload());
    return;
  }

  await boot();
}

async function boot() {
  try {
    await store.init();
  } catch (err) {
    console.error(err);
    showError('Could not load your data', 'Something went wrong talking to your Wandesk cloud. Check your connection and try again.', () => location.reload());
    return;
  }

  // Settings win over the pre-paint localStorage value (they sync across devices).
  applyTheme(store.settings.theme || 'system');
  mountShell(appRoot);
  const shortcuts = {
    store,
    listProjects: () => (store.projects || []).map((p) => ({ id: p.id, name: p.name, color: p.color, archived: !!p.archived })),
    createProject: async (opts) => {
      const p = await store.createProject(opts);
      const doc = store.getDoc(p.id);
      return { project: p, columns: doc?.columns || [], tasks: doc?.tasks || [] };
    },
    getProject: (id) => {
      const doc = store.getDoc(id);
      return doc ? { id, columns: doc.columns, tasks: doc.tasks } : null;
    },
    addTask: (projectId, columnId, patch) => {
      const doc = store.getDoc(projectId);
      const col = doc?.columns?.find((c) => c.id === columnId || c.name === columnId)?.id || doc?.columns?.[0]?.id;
      return store.addTask(projectId, col, patch);
    },
    updateTask: (projectId, taskId, patch) => store.updateTask(projectId, taskId, patch),
    moveTask: (projectId, taskId, toColumnId, toIndex) => {
      const doc = store.getDoc(projectId);
      const col = doc?.columns?.find((c) => c.id === toColumnId || c.name === toColumnId)?.id || toColumnId;
      return store.moveTask(projectId, taskId, col, toIndex);
    },
    deleteTask: (projectId, taskId) => store.deleteTask(projectId, taskId),
    flush: () => store.flushAll(),
  };
  window.wandesk?.app?.expose?.(Object.assign(shortcuts, createCommands(shortcuts)));

  // Trash is a grace period: sweep expired projects once per boot, in the
  // background — the UI must not wait on it, and a failure is not fatal.
  store.purgeOldDeletedProjects().catch((err) => console.error(err));
  // Reminders run off the critical path: the first pass waits for idle.
  initReminders();
  if (shouldOnboard(store)) openOnboarding();

  // Saves are debounced, so a close inside that window still has to land —
  // but it no longer needs to interrupt anyone: flushAll() writes the local
  // mirror first, and whatever does not reach WanDesk goes out from there on
  // the next visit.
  window.addEventListener('beforeunload', () => {
    if (store.dirty) store.flushAll();
  });
}

// Dev-only handle for console debugging.
if (import.meta.env?.DEV) window.__pm = { store };

start();
