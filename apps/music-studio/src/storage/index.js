// Storage feature: wires projects, samples and files into the app.
//
//   File menu commands (open, save, save as, download, import, export).
//   app.importAudio / app.importAudioFromPath / app.recentMenuItems.
//   Session autosave to this device and the startup restore: the first ever
//   launch opens the demo song, later launches restore the last session.
//   Cloud autosave after project edits.
//   Unsaved-changes warning on unload, Wandesk desktop window title and
//   "open with" launches, and drops of project, MIDI and audio files.
//
// Also installs the app dialogs (src/dialogs).

import * as wandesk from './cloud.js';
import { openDB } from './idb.js';
import { Library } from './library.js';
import { Autosave } from './autosave.js';
import { claimTab, pickDraft } from './tabs.js';
import { ProjectFiles, baseName } from './files.js';
import { parseProject, serializeProject } from '../model/serialize.js';
import { demoProject } from '../model/demo.js';
import { FILE_EXT } from '../model/project.js';
import { isAudioName } from '../io/wav.js';
import { installDialogs } from '../dialogs/index.js';
import { uid } from '../lib/util.js';
import '../styles/dialogs.css';

/** Longest the startup waits for the last session before showing the app. */
export const RESTORE_WAIT_MS = 1500;


export function install(app, { db = openDB(), tab = claimTab() } = {}) {
  const { store, prefs } = app;
  const lib = new Library({ db });
  const files = new ProjectFiles(app, lib);
  app.library = lib;
  app.files = files;
  app.importAudio = (blob, opts) => files.importAudio(blob, opts);
  app.importAudioFromPath = (path, opts) => files.importAudioFromPath(path, opts);
  app.recentMenuItems = () => files.recentMenuItems();
  app.openProjectPath = (path) => files.openPath(path);
  // ---------------------------------------------------------------- commands
  const run = (fn) => () => fn().catch((err) => app.reportError(err));
  app.commands.register(
    { id: 'file.open', label: 'Open...', keys: ['Mod+O'], run: run(() => files.open()) },
    { id: 'file.openLocal', label: 'Open from this device...', run: run(() => files.openDeviceFile()) },
    { id: 'file.save', label: 'Save', keys: ['Mod+S'], enabled: () => !app.saving, run: run(() => files.save()) },
    { id: 'file.saveAs', label: 'Save as...', keys: ['Mod+Shift+S'], enabled: () => !app.saving, run: run(() => files.saveAs()) },
    { id: 'file.download', label: 'Download', run: run(() => files.download()) },
    { id: 'file.importAudio', label: 'Audio files...', longLabel: 'Import audio files...', run: run(() => files.importAudioCommand()) },
    { id: 'file.importMidi', label: 'MIDI file...', longLabel: 'Import MIDI file...', run: run(() => files.importMidiCommand()) },
    { id: 'file.exportMidi', label: 'MIDI file...', longLabel: 'Export MIDI file...', run: run(() => files.exportMidiCommand()) },
  );

  installDialogs(app);

  // ---------------------------------------------------------------- startup
  // First ever launch: the demo song, so new users hear something right away.
  const firstLaunch = !prefs.get('launched');
  if (firstLaunch) {
    store.load(demoProject());
    prefs.set('launched', true);
  }

  let closing = false;
  let exiting = false;
  let discarding = false;
  let ownedDraft = null;
  let pendingRecovery = null;
  // Modern drafts need only their revision; avoid retaining another project JSON.
  const draftIdentity = (draft) => draft?.revision ? { revision: draft.revision } : draft;
  const preserveRecovery = async () => {
    const pending = pendingRecovery;
    if (!pending) return;
    await lib.saveDraft(pending.draft, pending.key);
    ownedDraft ??= draftIdentity(pending.draft);
    if (pendingRecovery === pending) pendingRecovery = null;
  };
  const autosave = new Autosave({
    store,
    writeDraft: async () => {
      // Recovery must preserve the previous slot before an early file event can replace it.
      await app.restored;
      const slot = await tab;
      if (discarding || exiting) return;
      await preserveRecovery();
      if (discarding || exiting) return;
      ownedDraft = draftIdentity(await lib.saveDraft({ json: serializeProject(store.project, store.view), file: app.file, dirty: store.dirty }, slot.key));
    },
    writeCloud: () => (closing || exiting ? false : files.save({ auto: true })),
    cloudEnabled: () => !closing && !exiting && wandesk.sdk()?.fs,
  });
  app.autosave = autosave;
  app.on('file', () => autosave.scheduleDraft());

  let launched = false;
  const startLoads = files.loads;
  let changedDuringRestore = false;
  const stopWatchingRestore = store.on('change', () => { changedDuringRestore = true; });
  const restore = async () => {
    try {
      // This tab's own draft (a reload), else the newest one no open tab owns.
      const slot = await tab;
      const recover = async (exclusive = true) => {
        const picked = pickDraft(await lib.allDrafts(), { own: slot.key, live: exclusive ? await slot.liveKeys() : null });
        await Promise.all(picked.remove.map((key) => lib.clearDraft(key).catch(() => {})));
        // Finish the transfer before another tab selects an abandoned session.
        if (picked.draft && picked.key !== slot.key) {
          picked.draft = await lib.adoptDraft(picked.draft, picked.key, slot.key);
        }
        return picked;
      };
      const picked = await (slot.withRecovery ? slot.withRecovery(recover) : recover());
      const draft = picked.draft;
      let restoredDraft = false;
      if (picked.busy && !firstLaunch) app.notify('Your last session is open in another tab, so this tab started a new project.');
      // A file opened by the Wandesk desktop, a project opened meanwhile, or
      // edits made meanwhile win over the draft.
      if (!launched && draft?.json && !changedDuringRestore && !store.undoStack.length && files.loads === startLoads) {
        let project = parseProject(draft.json);
        // A saved cloud project may have been changed elsewhere since: open
        // the file itself (the draft stays the fallback when it cannot be read).
        if (!draft.dirty && draft.file?.path && wandesk.sdk()?.fs) {
          project = await lib.loadCloud(draft.file.path).catch(() => project);
          if (changedDuringRestore || files.loads !== startLoads || store.undoStack.length) project = null;
        }
        if (project) {
          files.loadProject(project, draft.file || null, { dirty: Boolean(draft.dirty) }).catch((err) => console.warn(err));
          restoredDraft = true;
          ownedDraft ??= draftIdentity(draft);
        }
      }
      if (draft?.json && !restoredDraft) {
        // Autosaving the new work will replace this tab's slot. Preserve the
        // skipped session under a fresh, unowned key for the next tab to recover.
        pendingRecovery = { draft, key: `tab:${uid(10)}` };
        try {
          await preserveRecovery();
          app.notify('Your previous session was kept for recovery in a new tab.', { timeout: 9000 });
        } catch (err) {
          // Do not overwrite the only old copy while the recovery write is failing.
          app.notify('Your previous session is kept, but this browser could not keep both sessions. Save your current work to your device before closing.', {
            error: true, timeout: 12000,
            action: { label: 'Save current work to device', run: () => files.download().catch((error) => app.reportError(error)) },
          });
          console.warn('Music Studio: the previous session could not be copied for recovery.', err);
        }
      }
    } catch (err) {
      console.warn('Music Studio: the last session could not be restored.', err);
    }
    stopWatchingRestore();
    autosave.start();
    // Edits made while startup was waiting happened before autosave subscribed.
    if (firstLaunch || store.dirty) autosave.scheduleDraft();
  };
  app.restored = new Promise((resolve) => app.once('started', () => restore().then(resolve)));

  // Until the last session is back the workspace stays hidden, so the default
  // project never flashes before it. A slow or stuck IndexedDB shows the app
  // after RESTORE_WAIT_MS anyway (the draft still loads when it arrives).
  if (!firstLaunch) {
    const root = app.root;
    let shown = false;
    const reveal = () => {
      if (shown) return;
      shown = true;
      root.classList.remove('is-restoring');
      root.removeAttribute('aria-busy');
    };
    root.classList.add('is-restoring');
    root.setAttribute('aria-busy', 'true');
    setTimeout(reveal, RESTORE_WAIT_MS);
    // One frame after the restore so the canvases have redrawn the restored project.
    app.restored.then(() => {
      requestAnimationFrame(reveal);
      setTimeout(reveal, 100);
    });
  }

  // Inside the Wandesk desktop: open the file the app was launched with.
  launched = wandesk.onLaunchedWithItems(async (items) => {
    await app.restored;
    for (const item of items || []) {
      const name = item.name || baseName(item.path || '');
      try {
        if (name.toLowerCase().endsWith(FILE_EXT)) await files.openPath(item.path);
        else if (/\.midi?$/i.test(name)) await files.importMidiBlob(wandesk.readFile(item.path), name);
        else if (isAudioName(name)) await files.runImport(() => files.importAudioFromPath(item.path), name);
      } catch (err) {
        app.reportError(err);
      }
    }
  });

  // ---------------------------------------------------------------- leaving
  wandesk.onWindowClose(async () => {
    if (closing || exiting) return;
    closing = true;
    try {
      // Closing ends a drag: Save must include the value currently on screen.
      store.commit();
      await files.whenIdle();
      while (store.dirty || lib.hasTemporarySamples(store.project)) {
        if (!await files.save()) return;
        if (lib.hasTemporarySamples(store.project)) return;
      }
      await autosave.flushAll().catch(() => {});
      exiting = true;
      wandesk.exitApp();
    } catch (err) {
      app.reportError(err);
    } finally {
      closing = false;
      if (!exiting) {
        discarding = false;
        if (store.dirty) {
          autosave.scheduleDraft();
          autosave.scheduleCloud();
        }
      }
    }
  });

  window.addEventListener('beforeunload', (e) => {
    const temporary = lib.hasTemporarySamples(store.project);
    if (!store.dirty && !temporary) return;
    const unsaved = temporary || store.dirty || app.saving;
    autosave.flushAll();
    if (unsaved) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') autosave.flushAll();
  });
  window.addEventListener('pagehide', () => autosave.flushAll());

  // ---------------------------------------------------------------- title, prefs
  let lastTitle = '';
  const syncTitle = () => {
    const t = `${store.dirty ? '* ' : ''}${store.project.name} - Music Studio`;
    if (t === lastTitle) return;
    lastTitle = t;
    wandesk.setWindowTitle(t);
  };
  if (wandesk.env() === 'app') {
    store.on('change', syncTitle);
    store.on('saved', syncTitle);
    app.on('file', syncTitle);
    syncTitle();
  }
  const syncHints = () => app.root.classList.toggle('hide-hints', prefs.get('hints') === false);
  prefs.on('change', (k) => {
    if (k === 'hints') syncHints();
  });
  syncHints();
  // ---------------------------------------------------------------- drops
  // Files dropped anywhere no panel handles: projects open, MIDI and audio import.
  document.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
  });
  document.addEventListener('drop', (e) => {
    if (e.defaultPrevented) return;
    const list = [...(e.dataTransfer?.files || [])];
    if (!list.length) return;
    e.preventDefault();
    (async () => {
      for (const f of list) {
        try {
          const r = await files.openFile(f);
          if (r && r.sampleId) app.notify(`Imported ${f.name}`);
        } catch (err) {
          app.notify(err?.message || `${f.name} could not be opened.`, { error: true });
        }
      }
    })();
  });
}
