import { recentList } from '../../../shared/recent';
import type { Editor } from '../../editor';
import { commands, registerCommand } from '../../app/registry';
import { localStore } from '../../persistence/local-store';

export type RecentSource = { kind: 'wandesk'; path: string } | { kind: 'local'; blob: Blob };
export type RecentEntry = { name: string; source: RecentSource; time?: number };
type Entry = RecentEntry;
export const recent = recentList<{ name: string; path?: string; time?: number }>('photo-studio-recent');
let entries: Entry[] | undefined;

function load(): Entry[] {
  if (entries) return entries;
  entries = [];
  try {
    const saved = recent.read();
    if (Array.isArray(saved))
      for (const s of saved) {
        if (typeof s?.name !== 'string') continue;
        const time = typeof s.time === 'number' ? s.time : undefined;
        if (typeof s.path === 'string') entries.push({ name: s.name, source: { kind: 'wandesk', path: s.path }, time });
      }
  } catch {
    /* Recent files are optional. */
  }
  return entries;
}
function persist() {
  try {
    const kept = load().flatMap((x): { name: string; path?: string; time?: number }[] =>
      x.source.kind === 'wandesk' ? [{ name: x.name, path: x.source.path, time: x.time }] : [],
    );
    recent.write(kept.filter(record => record.path));
  } catch {
    /* Optional. */
  }
}
const same = (a: RecentSource, b: RecentSource) =>
  a.kind === 'wandesk' ? b.kind === 'wandesk' && a.path === b.path : b.kind === 'local' && a.blob === b.blob;

/** Key of an entry's thumbnail in browser storage. */
export const thumbKey = (s: RecentSource) => (s.kind === 'wandesk' ? `wandesk:${s.path}` : '');

export function recentEntries() {
  return load();
}
const listeners: (() => void)[] = [];
/** Called after the recent file list changes (start screen). */
export function onRecentChange(f: () => void) {
  listeners.push(f);
}
const notedListeners: ((entry: Entry) => void)[] = [];
/** Called when a file is opened or saved (thumbnails are captured then). */
export function onRecentNoted(f: (entry: Entry) => void) {
  notedListeners.push(f);
}
/** Delete what browser storage keeps for an entry leaving the list. */
function forget(x: Entry) {
  const k = thumbKey(x.source);
  if (k) void localStore().delete('thumbs', k).catch(() => undefined);
}
export function noteRecent(e: Editor, name: string, source: RecentSource) {
  const list = load().filter((x) => !same(x.source, source) && !(source.kind !== 'wandesk' && x.source.kind !== 'wandesk' && x.name === name));
  // An entry replaced by a file of the same name takes its stored copy along;
  // the reopened entry itself keeps its copy and thumbnail.
  for (const x of load()) if (!list.includes(x) && !same(x.source, source)) forget(x);
  const entry: Entry = { name, source, time: Date.now() };
  list.unshift(entry);
  entries = list;
  syncRecentCommands(e);
  for (const f of notedListeners) f(entry);
}
/** Take one entry off the list (its file can no longer be read). */
export function removeRecent(e: Editor, entry: Entry) {
  entries = load().filter((x) => x !== entry);
  forget(entry);
  syncRecentCommands(e);
}
export function clearRecent(e: Editor) {
  for (const x of load()) forget(x);
  entries = [];
  persist();
  syncRecentCommands(e);
}

let opener: ((e: Editor, entry: Entry) => Promise<void>) | undefined;
export function setRecentOpener(f: (e: Editor, entry: Entry) => Promise<void>) {
  opener = f;
}
export function openRecent(e: Editor, entry: Entry) {
  return opener?.(e, entry);
}

/** Re-register the dynamic `file.recent` submenu commands. */
export function syncRecentCommands(e: Editor) {
  for (const id of [...commands.keys()]) if (id.startsWith('file.recent.')) commands.delete(id);
  // Preferences → File Handling → Recent file list contains.
  let list = load();
  if (list.length > e.preferences.recentCount) {
    for (const x of list.slice(e.preferences.recentCount)) forget(x);
    list = entries = list.slice(0, e.preferences.recentCount);
  }
  persist();
  for (const l of listeners) l();
  list.forEach((entry, i) =>
    registerCommand({
      id: `file.recent.${i}`,
      label: entry.source.kind === 'wandesk' ? `${entry.name}  —  ${entry.source.path.replace(/\/[^/]*$/, '') || '/'}` : `${entry.name}  (this device)`,
      menu: 'file.recent',
      order: i,
      recordable: false,
      description: entry.source.kind === 'wandesk' ? entry.source.path : 'Opened from this device',
      run: () => opener?.(e, entry),
    }),
  );
  if (list.length)
    registerCommand({ id: 'file.recent.clear', label: 'Clear Recent File List', menu: 'file.recent', order: 1000, recordable: false, run: () => clearRecent(e) });
}
