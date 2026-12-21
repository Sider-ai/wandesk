import { safeName } from '../core/file-limits.js';
export const FOLDER = '/Documents';
const sdk = () => {
  if (globalThis.wandesk) return globalThis.wandesk;
  // The SDK script is async, and the page has its load event once it has arrived or failed.
  // Before then it is on its way (a slow connection), not unavailable.
  if (globalThis.document && globalThis.document.readyState !== 'complete')
    throw new Error('WanDesk is still loading. Try again in a moment.');
  throw new Error('WanDesk is unavailable. You can still open and download PDFs on this device.');
};
/** In a Wandesk desktop window, which always has a session and owns the window chrome. */
export const isApp = () => globalThis.wandesk?.env === 'app';
/**
 * Started by WanDesk: in a desktop window, or in a browser tab WanDesk opened (a file opened from
 * the dashboard's Files tab, say). The SDK calls a top-level tab 'web', like any website; its
 * address keeps `wandesk.app_instance_id`, which a plain visit does not have.
 */
export function launchedByWandesk() {
  if (isApp()) return true;
  if (globalThis.wandesk?.env !== 'web') return false;
  try {
    return new URLSearchParams(globalThis.location?.search || '').has('wandesk.app_instance_id');
  } catch {
    return false;
  }
}
/**
 * Settles once a tab WanDesk opened has its token from the dashboard tab that opened it, at
 * once when nothing is on its way. The SDK has no public promise for this: `openerLaunch_`
 * is what its own sign-in and getUser wait on, and it is cleared once the handoff settles.
 */
export function wandeskLaunchSettled() {
  const pending = globalThis.wandesk?.openerLaunch_;
  if (typeof pending?.then !== 'function') return Promise.resolve();
  return Promise.resolve(pending).then(
    () => {},
    () => {},
  );
}
/** Compare the SDK's session in memory; never persist or expose its token. */
export const sessionToken = () => globalThis.wandesk?.authToken;
export async function currentUser() {
  try {
    const p = sdk();
    await wandeskLaunchSettled();
    return await p.auth.getUser();
  } catch {
    return null;
  }
}
/**
 * The browser's own words for a request that never reached WanDesk (Chrome, Firefox, Safari),
 * which say nothing to the reader; Wandesk's own reasons are left as they are.
 */
const LOST_CONNECTION =
  /^(?:failed to fetch|networkerror when attempting to fetch resource\.?|load failed)$/i;
export const isConnectionFailure = (error) =>
  error?.code === 'connection-failed' ||
  LOST_CONNECTION.test(String(error?.message || error?.error?.message || '').trim());
/** Whether an SDK error means the drive is full: a new file would be refused as well. */
export const isStorageFull = (error) =>
  [error?.code, error?.error?.code].includes('storage_limit_reached') ||
  /storage (capacity|limit|quota)|quota exceeded/i.test(
    String(error?.message || error?.error?.message || ''),
  );
/** Rethrow a lost connection as a message saying what could not be done, and what to do. */
const overConnection =
  (done, subject = 'The PDF') =>
  (error) => {
    if (!isConnectionFailure(error)) throw error;
    const failure = new Error(
      `${subject} could not be ${done} because the connection to Wandesk failed. ${
        done === 'saved' ? 'Your changes are still here. ' : ''
      }Check your connection and try again.`,
    );
    failure.code = 'connection-failed';
    throw failure;
  };
/** Run an SDK call, reporting a lost connection by what could not be done. */
const overNetwork = (call, done, subject) =>
  Promise.resolve().then(call).catch(overConnection(done, subject));
/** Whether an error means the person closed Wandesk's sign-in dialog rather than a failure. */
export const isSignInCancelled = (error) => error?.code === 'sign-in-cancelled';
/**
 * Learn about sign-ins the SDK performs on its own: on the open web it opens Wandesk's dialog
 * before a cloud call made without a session and then calls this with the user.
 */
export function onAuth(handler) {
  if (globalThis.wandesk) globalThis.wandesk.onAuth = handler;
}
export async function listFiles() {
  try {
    return (await sdk().fs.readdir(FOLDER))
      .filter((f) => !f.is_dir && !f.isDir && /\.pdf$/i.test(f.name))
      .map((f) => ({ ...f, path: f.path || `${FOLDER}/${f.name}` }));
  } catch (e) {
    if (['subject_does_not_exist', 'ENOENT'].includes(e?.code || e?.error?.code)) return [];
    throw e;
  }
}
/** Enforce import limits on the returned Blob before allocating an in-memory byte buffer. */
export async function readFile(path, { maxBytes = Infinity, signal } = {}) {
  signal?.throwIfAborted();
  const file = await overNetwork(() => sdk().fs.read(path), 'read');
  signal?.throwIfAborted();
  if (file.size > maxBytes)
    throw new Error(`Choose a PDF smaller than ${maxBytes / (1024 * 1024)} MB.`);
  const bytes = await overNetwork(() => file.arrayBuffer(), 'read');
  signal?.throwIfAborted();
  return new Uint8Array(bytes);
}
export async function saveFile(name, bytes, path = null) {
  return overNetwork(
    () =>
      sdk().fs.write(
        path || `${FOLDER}/${safeName(name)}`,
        new Blob([bytes], { type: 'application/pdf' }),
        { overwrite: !!path, dedupeName: !path, createMissingParents: true },
      ),
    'saved',
  );
}
export function pickFile() {
  return sdk().ui.showOpenFilePicker({ accept: '.pdf', multiple: false });
}
export function saveAs(name, bytes) {
  return overNetwork(
    () =>
      sdk().ui.showSaveFilePicker(new Blob([bytes], { type: 'application/pdf' }), safeName(name)),
    'saved',
  );
}
export const deleteFile = (path) => overNetwork(() => sdk().fs.delete(path), 'deleted');
export const renameFile = (path, name) =>
  overNetwork(() => sdk().fs.rename(path, safeName(name)), 'renamed');
/** Whether an SDK error means the file or folder is not there (any more). */
export function isNotFound(error) {
  const code = error?.code || error?.error?.code || '';
  if (code === 'subject_does_not_exist' || code === 'ENOENT') return true;
  const message = String(error?.message || error?.error?.message || '').toLowerCase();
  return /not found|does not exist|no such/.test(message);
}
/** Does a desktop item (a launch, a drop, a listing) name a folder rather than a file? */
export const isDirItem = (item) =>
  !!(item?.is_dir || item?.isDir || item?.isDirectory || item?.fsentry_is_dir);
/** Is the path in the desktop's Trash, where a deleted file waits before it is removed? */
export const inTrash = (path) =>
  typeof path === 'string' && /^(?:\/[^/]+|~)\/Trash(?:\/|$)/.test(path);
/**
 * What the app remembers about a cloud file to notice when someone else changes it: where it
 * is, its id (which survives a move or rename), its size, and when it was last written, in
 * milliseconds (the drive reports seconds in some places and milliseconds in others).
 */
export function fileInfo(item) {
  if (!item?.path) return null;
  const modified = Number(item.modified);
  return {
    path: item.path,
    name: item.name || item.path.split('/').pop(),
    uid: item.uid || item.id || null,
    size: Number(item.size) || 0,
    modified: modified > 0 ? (modified < 1e12 ? modified * 1000 : modified) : 0,
    dir: isDirItem(item),
  };
}
export const canStat = () => typeof globalThis.wandesk?.fs?.stat === 'function';
/** The file at a path, or with `{ uid }` wherever it is now; null when it is gone. */
export async function statFile(target) {
  try {
    return fileInfo(await sdk().fs.stat(target));
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}
/** A cloud file's contents as a Blob, for pictures dropped from the desktop. */
export async function readBlob(path, { maxBytes = Infinity, signal } = {}) {
  signal?.throwIfAborted();
  const file = await overNetwork(() => sdk().fs.read(path), 'read', 'The file');
  signal?.throwIfAborted();
  if (file.size > maxBytes)
    throw new Error(`Choose a file smaller than ${maxBytes / (1024 * 1024)} MB.`);
  return file;
}
/** Name the desktop window after the open document; outside a desktop window this does nothing. */
let windowTitle = null;
export function setWindowTitle(title) {
  if (!isApp() || title === windowTitle) return;
  try {
    globalThis.wandesk.ui?.setWindowTitle?.(title);
    windowTitle = title;
  } catch {
    /* Not in a desktop window. */
  }
}
/**
 * Take over the desktop window's close button: the window then stays open until exitApp().
 * Nothing is taken over where the window could never close again (an SDK without exit()).
 */
export function onWindowClose(handler) {
  const p = globalThis.wandesk;
  if (!isApp() || typeof p?.ui?.onWindowClose !== 'function' || typeof p.exit !== 'function')
    return false;
  p.ui.onWindowClose(handler);
  return true;
}
export function exitApp() {
  globalThis.wandesk?.exit?.();
}
