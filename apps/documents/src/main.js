import { loadMade } from './lib/made.js';
import './styles/index.css';
import { el } from './ui/dom.js';
import { icon } from './ui/icons.js';
import { announce, toast } from './ui/toast.js';
import { closeAllModals, confirmDialog } from './ui/modal.js';
import { closeMenu } from './ui/menu.js';
import { session } from './lib/session.js';
import * as P from './lib/cloud.js';
import { Doc, needsUnloadWarning } from './lib/doc.js';
import { errorView } from './views/gate.js';
import { homeView } from './views/home.js';
import { editorView } from './views/editor.js';
import { loadEngine } from './lib/engine.js';
import { templateById } from './lib/templates.js';
import { importFiles, nothingImportable } from './lib/importfiles.js';
import { imageFilesFrom } from './lib/images.js';
import { customTemplatePath } from './lib/customtemplates.js';
import { DOCUMENT_EXIT, createCloseWindow, documentName } from './views/window-close.js';
import { createDocumentsCommands } from './commands.js';

const appRoot = document.getElementById('app');
let current = null; // { kind: 'home' | 'editor' | 'gate', view }
let launchedPath = null;
let droppedFiles = null;
let importRequest = 0;

/* ---------- Routing ---------- */

/** The document list. Opening the app lands in a new document instead. */
export const HOME = '#/home';

export function parseHash(hash = location.hash) {
  const h = hash.replace(/^#\/?/, '');
  try {
    if (h === '' || h === 'new') return { route: 'new', template: null };
    if (h.startsWith('edit/')) return { route: 'edit', path: decodeURIComponent(h.slice(5)) };
    if (h.startsWith('new/')) return { route: 'new', template: decodeURIComponent(h.slice(4)) || null };
  } catch { /* A malformed percent escape should fall back to the home screen. */ }
  return { route: 'home' };
}

/**
 * A New action that has to change the URL is answered by the hash listener,
 * which knows nothing of the press behind it. The intent waits here so the
 * document it lands on is created rather than the open one reused: a template
 * document stops naming its template once it has been laid out, so "New
 * document" from one would otherwise look like the document already open.
 */
let requestedNewDocument = false;

function go(hash, { newDocument = false } = {}) {
  if (location.hash === hash) route({ newDocument });
  else {
    requestedNewDocument ||= newDocument;
    location.hash = hash;
  }
}

/** Why a document could not be opened, in the user's terms. */
const openFailureMessage = (e) => (P.isNotFound(e) ? 'That file no longer exists' : e?.name === 'HwpError' || e?.tooLarge ? e.message : 'Could not open the file');

/** The URL that shows a document: its file, the invitation to the shared document it is, or the template it is being written from. */
const docHash = (doc) => (doc.path ? `#/edit/${encodeURIComponent(doc.path)}` : doc.template ? `#/new/${encodeURIComponent(doc.template)}` : '#/new');

async function unmount(stillWanted = () => true) {
  const leaving = current;
  const destination = location.hash;
  if (leaving?.kind === 'editor') {
    const doc = leaving.view.doc;
    const ownHash = () => docHash(doc);
    leaving.view.engine?.finishComposition?.();
    for (;;) {
      const saved = await leaving.view.flush();
      if (!stillWanted() || current !== leaving) return false;
      if (saved) break;
      // The URL shows the document while the user decides.
      history.replaceState(null, '', ownHash());
      const choice = await leaveDialog(doc, { unsaveable: !!leaving.view.unsaveable });
      if (!stillWanted() || current !== leaving) return false;
      // A place chosen while the dialog was open (a link, the back button) is where to go; staying shows the document again.
      const moved = location.hash !== ownHash();
      if (choice === 'stay') { if (moved) history.replaceState(null, '', ownHash()); return false; }
      if (!moved) history.replaceState(null, '', destination);
      if (choice === 'leave') break;
    }
  }
  closeMenu();
  closeAllModals();
  current?.view.destroy?.();
  current = null;
  return true;
}

/** Whether the question about leaving an unsaved document is on screen, whichever navigation or import asked it. */
const leaveQuestionOpen = () => !!document.querySelector(`.modal-root:not(.closing) [data-dialog-purpose="${DOCUMENT_EXIT}"]`);

/**
 * What to do with edits that could not be written: 'stay', 'leave' (and lose
 * them), or, without a session, 'sign-in' so they can be saved after all.
 */
function leaveDialog(doc, { unsaveable = false } = {}) {
  // A preview, or a file that could not be opened, has no save to try again: say what staying is for.
  if (unsaveable) {
    return confirmDialog({
      title: 'Leave without saving?',
      purpose: DOCUMENT_EXIT,
      message: doc.blob
        ? 'This document could not be edited. Stay to download a copy or leave without it.'
        : 'This document could not be edited or saved to Wandesk. Leave without saving?',
      confirmLabel: 'Leave without saving', cancelLabel: 'Stay',
    }).then((leave) => (leave ? 'leave' : 'stay'));
  }
    return confirmDialog({
      title: 'Leave without saving?',
      purpose: DOCUMENT_EXIT,
      // A document that never reached a file has no "latest changes" to speak of; the whole of it is at stake.
      message: doc.path || doc.lastSaved
        ? 'Your latest changes could not be saved. Keep editing to try again, or leave and discard those changes.'
        : 'This document has not been saved yet. Keep editing to try again, or leave and discard it.',
      confirmLabel: 'Leave without saving', cancelLabel: 'Keep editing',
    }).then((leave) => (leave ? 'leave' : 'stay'));
}

function mount(kind, view) {
  current = { kind, view };
  appRoot.replaceChildren(view.el);
  // A change of screen would otherwise leave the keyboard on the page body, wherever the last screen had it. The
  // editor places it itself once the engine is up; the list and the gate start at their heading.
  if (kind !== 'editor') {
    const heading = view.el.querySelector('h1');
    if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
  }
}

/**
 * The screen while something opens. `cancel`: what leaving does, offered once the wait is noticeable (a large file
 * on a slow connection, a request that hangs), since inside the Wandesk desktop there is no browser Back button.
 */
function showLoading(label = 'Opening', { cancel = null } = {}) {
  const leave = cancel && el('button.btn.btn-outline', { type: 'button', hidden: true, style: { marginTop: '6px' }, onclick: cancel }, 'Cancel');
  appRoot.replaceChildren(el('div.auth-view', {},
    el('div.auth-card', {},
      el('span.spin', { html: icon('spinner', 28), style: { color: 'var(--ink-3)' } }),
      el('p.auth-sub', { style: { marginTop: '14px' } }, label),
      leave)));
  if (leave) setTimeout(() => { leave.hidden = false; }, LOADING_CANCEL_MS);
}
const LOADING_CANCEL_MS = 1500;

/**
 * `work` (a document being read, a room being joined), or LEFT as soon as the address moves away from `hash`: going
 * back or elsewhere does not wait for a slow or hanging request. What `work` comes to after that is nobody's.
 */
const LEFT = Symbol('left');
async function unlessLeft(hash, work) {
  let stop = () => {};
  const left = new Promise((resolve) => {
    const check = () => { if (location.hash !== hash) resolve(LEFT); };
    window.addEventListener('hashchange', check);
    stop = () => window.removeEventListener('hashchange', check);
  });
  work.catch(() => {});
  try { return await Promise.race([work, left]); } finally { stop(); }
}

const nav = {
  goHome: () => go(HOME),
  openPath: (path) => go(`#/edit/${encodeURIComponent(path)}`),
  newDoc: () => go('#/new', { newDocument: true }),
  newFromTemplate: (id) => go(`#/new/${encodeURIComponent(id)}`, { newDocument: true }),
  /** Load a document from disk again (after its file was replaced), without a save on the way out. */
  reopen: async (path) => {
    const request = ++importRequest, requestedHash = location.hash;
    const stillWanted = () => request === importRequest && location.hash === requestedHash;
    current?.view?.doc?.destroy?.();
    current?.view?.doc?.discardEdits?.();
    if (!await unmount(stillWanted)) return;
    showLoading();
    try {
      const doc = await Doc.fromPath(path);
      if (!stillWanted()) return;
      openEditor(doc);
    } catch (e) {
      if (!stillWanted()) return;
      console.error(e);
      toast(openFailureMessage(e), { icon: 'alert', duration: 5000 });
      go(HOME);
    }
  },
  /**
   * Files dropped on the app, or picked from the device: one opens here, and
   * a batch is written into the documents folder behind it.
   */
  importFiles: (files, { picked = false } = {}) => {
    const source = current;
    const stillHere = () => current === source;
    return importFiles(files, {
      openFile: nav.importFile,
      stillHere,
      onImported: () => { if (stillHere() && current?.kind === 'home') current.view.reload(); },
      // In the editor a picture is a likelier drop than a document, and it has a place to go.
      nothingMessage: !picked && current?.kind === 'editor' && imageFilesFrom({ files }).length
        ? 'Drop pictures on the page to insert them'
        : nothingImportable(files, { picked }),
    });
  },
  importFile: async (file) => {
    const request = ++importRequest, source = current;
    const stillWanted = () => request === importRequest && current === source;
    let doc;
    try { doc = await Doc.fromImportFile(file); }
    catch (e) { if (stillWanted()) { console.error(e); toast(e?.message || 'Could not import that file', { icon: 'alert', duration: 8000 }); } return; }
    // File reads and converter loading can finish after another navigation.
    // Only the newest request may close the current editor and install its copy.
    if (!stillWanted()) return;
    // The question about leaving the open document unsaved is already up: a second file must not ask it again on top.
    if (leaveQuestionOpen()) { toast('Answer the question about the open document first', { icon: 'info' }); return; }
    // Closing the editor can ask about unsaved edits. A hash change meanwhile
    // (a link, the back button) waits for the answer instead of asking again on top.
    importing++;
    const requestedHash = location.hash, leaving = source?.kind === 'editor' ? source.view.doc : null;
    // The URL follows the leaving document while it saves, or stays where it was (a new document
    // reached without a hash never wrote one); anywhere else is a place the user chose.
    const moved = () => location.hash !== requestedHash && location.hash !== (leaving ? docHash(leaving) : requestedHash);
    let opened = false;
    try {
      if (!await unmount(stillWanted)) return;
      // A place chosen while the question was up is where to go, not the import.
      if (moved()) return;
      history.replaceState(null, '', '#/new');
      openEditor(doc);
      opened = true;
    } finally {
      importing--;
      if (!opened && !importing && !routing && moved()) route();
    }
  },

};

function openEditor(doc) {
  const view = editorView({ doc, ...nav });
  mount('editor', view);
  // Once an unsaved document gets a file, the URL follows so a reload reopens it. The URL must still show this
  // document: Home or a link pressed as a save lands has moved it before the browser reports the change, and
  // replacing it then put the document back and dropped where the user was going.
  let shown = null, shownPath = doc.path;
  const showsDocument = (hash, path) => {
    if (hash === shown) return true;
    const { route: r, path: p } = parseHash(hash);
    return r === 'edit' ? p === path : r === 'new' && !path;
  };
  doc.addEventListener('path', () => {
    const was = shownPath;
    shownPath = doc.path;
    if (doc.path && current?.view === view && !routing && showsDocument(location.hash, was)) {
      history.replaceState(null, '', `#/edit/${encodeURIComponent(doc.path)}`);
      shown = location.hash;
    }
  });
  if (doc.path) history.replaceState(null, '', `#/edit/${encodeURIComponent(doc.path)}`);
  else if (doc.importInfo) history.replaceState(null, '', '#/new');
  shown = location.hash;
}

let routing = false;
// Imports closing the editor. Their leave question decides; the hash is followed after it.
let importing = 0;
async function route({ newDocument = false } = {}) {
  if (importing) return;
  importRequest++;
  if (routing) return;
  routing = true;
  const explicitNew = newDocument || requestedNewDocument;
  requestedNewDocument = false;
  const requestedHash = location.hash;
  // An open abandoned when the address moved away: wherever it is now (back here too) is routed afresh.
  let abandoned = false;
  try {
    const { route: r, path, template } = parseHash(requestedHash);
    if (current?.kind === 'editor' && r === 'edit' && current.view.doc.path === path) return;
    // Going home from a failed open changes the hash and re-routes when it settles: the list is mounted once.
    if (r === 'home' && current?.kind === 'home') return;
    // An explicit New action must save and leave an unsaved document even
    // when both documents use the same URL. Ordinary route events can reuse it.
    if (!explicitNew && current?.kind === 'editor' && r === 'new' && !current.view.doc.path && (current.view.doc.template || null) === template) return;
    if (!await unmount()) return;
    if (location.hash !== requestedHash) return;
    if (r === 'home') {
      mount('home', homeView(nav));
      document.title = 'Documents';
      P.setWindowTitle('Documents');
      return;
    }
    if (r === 'new') {
      const customPath = customTemplatePath(template);
      if (customPath) {
        showLoading('Opening', { cancel: () => go(HOME) });
        try {
          const doc = await unlessLeft(requestedHash, Doc.fromTemplateFile(customPath));
          if (doc === LEFT) { abandoned = true; return; }
          if (location.hash !== requestedHash) return;
          openEditor(doc);
        } catch (e) {
          if (location.hash !== requestedHash) return;
          console.error(e);
          toast(P.isNotFound(e) ? 'That template no longer exists' : 'Could not open the template', { icon: 'alert', duration: 5000 });
          go(HOME);
        }
        return;
      }
      const t = template ? templateById(template) : null;
      if (template && !t) toast('That template does not exist', { icon: 'alert' });
      openEditor(Doc.blank(t ? { template: t.id, name: t.name } : {}));
      return;
    }
    showLoading('Opening', { cancel: () => go(HOME) });
    try {
      const doc = await unlessLeft(requestedHash, Doc.fromPath(path));
      if (doc === LEFT) { abandoned = true; return; }
      if (location.hash !== requestedHash) return;
      openEditor(doc);
    } catch (e) {
      if (location.hash !== requestedHash) return;
      console.error(e);
      toast(openFailureMessage(e), { icon: 'alert', duration: 8000 });
      go(HOME);
    }
  } finally {
    routing = false;
    // Hash changes during an awaited save/read must be processed after it settles.
    if (abandoned || location.hash !== requestedHash) route();
  }
}

/* ---------- Boot ---------- */

async function start() {
  if (!P.hasSDK()) {
    appRoot.replaceChildren(errorView('Could not reach WanDesk', 'The WanDesk SDK failed to load. Check your connection and try again.', () => location.reload()));
    return;
  }
  P.onLaunchedWithItems((items) => {
    const first = items.find((it) => it?.path);
    if (!first) return;
    P.noteFileSize(first.path, first.size);
    if (booted) nav.openPath(first.path);
    else launchedPath = first.path;
  });
  // Flush editor changes and pending writes before exiting.
  P.onWindowClose(createCloseWindow({ open: () => current, leaveDialog, exit: P.exitApp, asking: leaveQuestionOpen }));
  await Promise.all([loadMade()]);
  await boot();
}

let booted = false;
async function boot() {
  showLoading('Loading');
  // Before anything else: a file dropped on the loading screen is meant for
  // the app, and the browser would otherwise leave the app to open it.
  setupFileDrop();
  // Start loading the canvas editor alongside session initialization.
  if (parseHash().route !== 'home') loadEngine().catch(() => {});
  session.init();
  booted = true;
  window.addEventListener('hashchange', route);
  if (launchedPath) {
    const p = launchedPath;
    launchedPath = null;
    location.hash = `#/edit/${encodeURIComponent(p)}`;
  }
  await route();
  setupOfflineBanner();
  setupUnloadGuard();
  if (droppedFiles) {
    const files = droppedFiles;
    droppedFiles = null;
    nav.importFiles(files);
  }
}

/**
 * A file dropped anywhere on the app opens, wherever the drop lands: the
 * screens that make something of their own out of a drop (the document list
 * imports a batch, the page takes pictures) handle it first and this is what
 * catches the rest. Without it the browser would leave the app for the file.
 */
function setupFileDrop() {
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  let hint = null;
  let hideTimer = 0;
  const hide = () => { clearTimeout(hideTimer); hideTimer = 0; hint?.remove(); hint = null; };
  const show = () => {
    if (!hint) {
      hint = el('div.drop-hint.dragging-over', { 'aria-hidden': 'true' },
        el('div.drop-hint-card', {}, el('span', { html: icon('upload', 26) }), el('span', {}, 'Drop to open')));
      document.body.append(hint);
    }
    // Nothing reports a file leaving the window for good, and dragleave fires
    // between elements on the way across. The drag repeats dragover while it
    // is over the app, so the hint goes when the repeats do.
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, 500);
  };
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e) || e.defaultPrevented) return;
    // Accepting the drag is what allows the drop that follows.
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    show();
  });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    hide();
    if (e.defaultPrevented) return;
    e.preventDefault();
    // A drop during the boot waits for it: the sign-in state a batch import
    // asks about, and the view it opens in front of, are not settled yet.
    if (!booted) { droppedFiles = e.dataTransfer.files; return; }
    nav.importFiles(e.dataTransfer.files);
  });
  window.addEventListener('dragend', hide);
}

/**
 * Closing the tab with edits pending: ask first, and use the moment the page
 * goes to the background to push a save so a quick close loses nothing.
 */
function setupUnloadGuard() {
  const doc = () => (current?.kind === 'editor' ? current.view.doc : null);
  window.addEventListener('beforeunload', (e) => {
    if (!needsUnloadWarning(doc())) return;
    e.preventDefault();
    e.returnValue = '';
  });
  const saveInBackground = () => { const d = doc(); if (d?.dirty) d.save({ auto: true, now: true }).catch(() => {}); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveInBackground(); });
  window.addEventListener('pagehide', saveInBackground);
}

function setupOfflineBanner() {
  let banner = null;
  const update = () => {
    if (!navigator.onLine && !banner) {
      const text = 'Offline. Changes will save when you reconnect';
      banner = el('div.offline-banner', { html: icon('wifiOff', 15, 2) }, ` ${text}`);
      document.body.append(banner);
      announce(text);
    } else if (navigator.onLine && banner) {
      banner.remove();
      banner = null;
      announce('Back online');
      // Only pending edits go out; an untouched new document has no file to write yet.
      const doc = current?.view?.doc;
      if (doc?.dirty) doc.save({ auto: true, fresh: true }).catch(() => {});
    }
  };
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update();
}

if (import.meta.env?.DEV) window.__docs = { session, get current() { return current; } };

// 向 Wandesk 云桌面 AI 总线开放原生文档读写与原地热重载接口，避免改稿后被迫关闭重开窗口
const resolveDocPath = (path) => {
  const target = path || (current?.kind === 'editor' ? current.view?.doc?.path : null);
  if (!target) throw new Error('No document file path is currently open. Pass a path such as "/Documents/report.md".');
  return target;
};

const readDocText = async (path) => {
  const target = resolveDocPath(path);
  const blob = await P.readFile(target);
  const text = typeof blob === 'string' ? blob : await blob.text();
  return { path: target, text };
};

const getLiveText = () => {
  try {
    const t = current?.view?.engine?.exportText?.();
    return typeof t === 'string' ? t : '';
  } catch {
    return '';
  }
};

const waitForEditorReady = async (timeoutMs = 8000) => {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (current?.kind === 'editor' && current.view?.engine?.exportText && current.view?.doc?.exporter) return true;
    await new Promise((r) => setTimeout(r, 80));
  }
  return false;
};

const bytesToDataUrl = (bytes, mime = 'image/png') => {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
};

const guessImageMime = (source, fallback = 'image/png') => {
  const lower = String(source || '').toLowerCase().split('?')[0];
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.png')) return 'image/png';
  return fallback;
};

const loadImageAsFile = async (fs, source) => {
  const src = String(source || '').trim();
  if (!src) throw new Error('Image source is required (cloud path like "/Pictures/a.png", https URL, or data:image/... URI).');
  if (src.startsWith('data:image/')) {
    const res = await fetch(src);
    const blob = await res.blob();
    return new File([blob], 'image.png', { type: blob.type || 'image/png' });
  }
  if (/^https?:\/\//i.test(src)) {
    const res = await fetch(src);
    if (!res.ok) throw new Error(`Failed to fetch image (${res.status}): ${src}`);
    const blob = await res.blob();
    const name = src.split('/').pop()?.split('?')[0] || 'image.png';
    return new File([blob], name, { type: blob.type || guessImageMime(src) });
  }
  const cloudPath = src.startsWith('/') ? src : `/${src}`;
  const blob = await fs.read(cloudPath);
  const name = cloudPath.split('/').pop() || 'image.png';
  const mime = blob.type && blob.type !== 'application/octet-stream' ? blob.type : guessImageMime(cloudPath);
  return new File([blob], name, { type: mime });
};

const inlineMarkdownImages = async (fs, markdown) => {
  const text = String(markdown ?? '');
  const re = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  const matches = [...text.matchAll(re)];
  if (!matches.length) return { text, embedded: 0, failed: [] };
  let out = '';
  let cursor = 0;
  let embedded = 0;
  const failed = [];
  for (const m of matches) {
    const [full, alt, rawSrc] = m;
    const start = m.index ?? 0;
    out += text.slice(cursor, start);
    cursor = start + full.length;
    if (/^data:image\//i.test(rawSrc)) {
      out += full;
      embedded += 1;
      continue;
    }
    try {
      const file = await loadImageAsFile(fs, rawSrc);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const dataUrl = bytesToDataUrl(bytes, file.type || guessImageMime(rawSrc));
      out += `![${alt}](${dataUrl})`;
      embedded += 1;
    } catch (e) {
      failed.push({ src: rawSrc, error: String(e?.message || e) });
      out += alt ? `[Image: ${alt}]` : full;
    }
  }
  out += text.slice(cursor);
  return { text: out, embedded, failed };
};

const normalizeCloudDocPath = (path) => {
  const raw = String(path || '').trim();
  if (!raw) throw new Error('A cloud path is required, e.g. "/Documents/report.docx".');
  const prefixed = raw.startsWith('/') ? raw : `/Documents/${raw}`;
  const cleaned = '/' + prefixed.replace(/\\/g, '/').split('/').filter((s) => s && s !== '.' && s !== '..').join('/');
  return /\.[a-z0-9]{1,8}$/i.test(cleaned) ? cleaned : `${cleaned}.docx`;
};

const saveDocAs = async (fs, path, { overwrite = true } = {}) => {
  if (current?.kind !== 'editor' || !current.view?.doc) {
    throw new Error('No document is currently open in the editor.');
  }
  const target = normalizeCloudDocPath(path);
  const doc = current.view.doc;
  const failure = await doc.saveAs(target, { overwrite });
  if (failure) throw new Error(String(failure));
  return {
    ok: true,
    path: doc.path || target,
    name: doc.name,
    size: doc.size || 0,
    images: current.view.engine?.images?.size || 0,
  };
};

const insertDocImage = async (fs, source, opts = {}) => {
  if (current?.kind !== 'editor' || !current.view?.engine) {
    throw new Error('No document is currently open in the editor.');
  }
  const engine = current.view.engine;
  const file = await loadImageAsFile(fs, source);
  const size = {};
  if (opts?.alt) size.alt = String(opts.alt);
  const widthEmu = opts?.widthPt > 0
    ? Math.round(Number(opts.widthPt) * 12700)
    : opts?.widthCm > 0
      ? Math.round(Number(opts.widthCm) * 360000)
      : 0;
  const heightEmu = opts?.heightPt > 0
    ? Math.round(Number(opts.heightPt) * 12700)
    : opts?.heightCm > 0
      ? Math.round(Number(opts.heightCm) * 360000)
      : 0;
  if (widthEmu > 0 && heightEmu > 0) {
    size.width = widthEmu;
    size.height = heightEmu;
  } else if (widthEmu > 0) {
    try {
      const bmp = await createImageBitmap(file);
      const ratio = bmp.width > 0 ? bmp.height / bmp.width : 0.75;
      bmp.close();
      size.width = widthEmu;
      size.height = Math.max(12700, Math.round(widthEmu * ratio));
    } catch {
      size.width = widthEmu;
      size.height = Math.round(widthEmu * 0.75);
    }
  }
  const ok = await engine.insertImageFile(file, size);
  if (!ok) throw new Error('Failed to insert image into the document.');
  return {
    ok: true,
    images: engine.images?.size || 0,
    widthPt: size.width ? Math.round(size.width / 12700) : null,
    heightPt: size.height ? Math.round(size.height / 12700) : null,
  };
};

const writeDocMarkdown = async (fs, markdown, path) => {
  const target = resolveDocPath(path);
  const { text, embedded, failed } = await inlineMarkdownImages(fs, markdown);
  if (/\.docx$/i.test(target)) {
    const stem = (target.split('/').pop() || 'document.docx').replace(/\.docx$/i, '');
    const mdFile = new File([text], `${stem}.md`, { type: 'text/markdown; charset=utf-8' });
    current?.view?.doc?.discardEdits?.();
    await nav.importFile(mdFile);
    await waitForEditorReady();
    const saved = await saveDocAs(fs, target, { overwrite: true });
    return {
      ok: true,
      path: saved.path,
      size: saved.size,
      length: text.length,
      liveTextLength: getLiveText().length,
      images: saved.images,
      embedded,
      ...(failed.length ? { failedImages: failed } : {}),
    };
  }
  const blob = new Blob([text], { type: 'text/markdown; charset=utf-8' });
  await fs.write(target, blob, { overwrite: true });
  if (current?.kind === 'editor' && current.view?.doc?.path === target) {
    await nav.reopen(target);
  } else {
    current?.view?.doc?.discardEdits?.();
    nav.openPath(target);
  }
  await waitForEditorReady();
  return {
    ok: true,
    path: target,
    length: text.length,
    liveTextLength: getLiveText().length,
    images: current?.view?.engine?.images?.size || 0,
    embedded,
    ...(failed.length ? { failedImages: failed } : {}),
  };
};

const replaceInDocFile = async (fs, replacements, path) => {
  const { path: target, text: before } = await readDocText(path);
  const list = Array.isArray(replacements) ? replacements : [replacements];
  let next = before;
  const stats = [];
  for (const r of list) {
    const find = String(r?.find ?? '');
    const replace = String(r?.replace ?? '');
    if (!find) continue;
    const replaceAll = r?.all !== false;
    let count = 0;
    if (replaceAll) {
      const parts = next.split(find);
      count = parts.length - 1;
      if (count > 0) next = parts.join(replace);
    } else {
      const idx = next.indexOf(find);
      if (idx !== -1) {
        count = 1;
        next = next.slice(0, idx) + replace + next.slice(idx + find.length);
      }
    }
    stats.push({ find: find.slice(0, 80), count });
  }
  const changed = next !== before;
  if (changed) {
    await writeDocMarkdown(fs, next, target);
  }
  return { ok: true, path: target, changed, stats, length: next.length };
};

window.wandesk?.app?.expose?.((fs) => {
  const getDoc = () => (current?.kind === 'editor' ? current.view?.doc || null : null);
  const getEngine = () => (current?.kind === 'editor' ? current.view?.engine || null : null);
  const overview = () => {
    const d = getDoc();
    const e = getEngine();
    return {
      kind: current?.kind || null,
      path: d?.path || null,
      name: d?.name || null,
      title: document.title,
      dirty: Boolean(d?.dirty),
      canUndo: Boolean(e?.session?.history?.length),
      canRedo: Boolean(e?.session?.future?.length),
    };
  };
  const openPath = async (path) => {
    const target = resolveDocPath(path);
    if (current?.kind === 'editor' && current.view?.doc?.path === target) {
      await nav.reopen(target);
    } else {
      current?.view?.doc?.discardEdits?.();
      nav.openPath(target);
    }
    await waitForEditorReady();
    return { ok: true, path: target, liveTextLength: getLiveText().length };
  };
  const writeMarkdown = (markdown, path) => writeDocMarkdown(fs, markdown, path);
  const saveAs = (path, opts) => saveDocAs(fs, path, opts);
  const insertImage = (source, opts) => insertDocImage(fs, source, opts);

  const registry = createDocumentsCommands({
    getDoc,
    getEngine,
    overview,
    getText: getLiveText,
    openPath,
    readFile: readDocText,
    writeMarkdown,
    saveAs,
    insertImage,
  });

  return {
    get kind() { return current?.kind || null; },
    get path() { return getDoc()?.path || null; },
    get doc() { return getDoc(); },
    get engine() { return getEngine(); },
    overview,
    getText: getLiveText,
    openPath,
    reopen: async (path) => {
      const target = resolveDocPath(path);
      await nav.reopen(target);
      await waitForEditorReady();
      return { ok: true, path: target, liveTextLength: getLiveText().length };
    },
    readFile: readDocText,
    writeMarkdown,
    replaceInFile: (replacements, path) => replaceInDocFile(fs, replacements, path),
    saveAs,
    saveToCloud: (path, opts) => registry.exec('file.save', { path, ...(opts || {}) }),
    insertImage,
    // Unified 2-layer Command Registry + L1 shortcuts
    commands: registry.commands,
    exec: registry.exec,
    undo: (steps = 1) => registry.exec('edit.undo', { steps }),
    redo: (steps = 1) => registry.exec('edit.redo', { steps }),
    formatText: (args) => registry.exec('format.text', args),
    formatParagraph: (args) => registry.exec('format.paragraph', args),
    replaceText: (args) => registry.exec('edit.replace', args),
  };
});

start();
