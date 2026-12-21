import { database } from '../database.js';
import { uid } from './util.js';
import { todayISO, monthKeyOf, isValidISODate, isValidTime } from './dates.js';
import { nextDue, normalizeRule, reanchorRule } from './recur.js';
import { buildSharePayload, shareLink } from './share.js';
import { buildICS } from './ics.js';
import { unwrapDoc, sigOf, mergeRecords, mergeMonths, normalizeTombstones, sameData } from './merge.js';

const KV = {
  settings: 'tasks:settings:v1',
  lists: 'tasks:lists:v1',
  items: 'tasks:items:v1',
};

export const MIRROR_KEY = 'tasks:space:mirror';
const DEVICE_KEY = 'tasks:device:v1';
/** Last account seen on this device, so an offline boot can vet the mirror. */
const ACCOUNT_KEY = 'tasks:account:v1';
const DATA_DIR = 'tasks-data';
const SHARE_DIR = `${DATA_DIR}/shares`;
const ICS_PATH = `${DATA_DIR}/tasks.ics`;
/* Ids land in fs paths; encode them so a crafted id ('../x', 'a/b') from an
   import can never point a write or delete outside the app's directories.
   Normal uid()-shaped ids pass through unchanged. */
const fsName = (s) => encodeURIComponent(String(s));
const logPath = (key) => `tasks:log:${key}`;
const sharePath = (listId) => `${SHARE_DIR}/${fsName(listId)}.json`;

/** Completed tasks stay in the hot document this long before archiving. */
export const ARCHIVE_DAYS = 30;
/** Share/feed URLs are minted for this long; the app renews on use. */
const URL_TTL = '1y';
/** A cloud read this old must be re-fetched (and merged) before writing. */
const FRESH_MS = 60000;
/** Minimum spacing between refreshes (focus events can come in bursts). */
const REFRESH_MIN_MS = 5000;

export const PRIORITIES = [
  { value: 3, label: 'High', class: 'p3' },
  { value: 2, label: 'Medium', class: 'p2' },
  { value: 1, label: 'Low', class: 'p1' },
  { value: 0, label: 'None', class: 'p0' },
];

export function priorityInfo(value) {
  return PRIORITIES.find((p) => p.value === value) || PRIORITIES[3];
}

export const LIST_ICON_CHOICES = [
  'list', 'user', 'briefcase', 'house', 'heart', 'shopping-cart', 'book-open',
  'plane', 'star', 'users', 'target', 'dumbbell', 'gift', 'utensils',
  'graduation-cap', 'paw-print',
];

export function normalizeList(raw, order = 0) {
  const now = Date.now();
  return {
    id: raw.id || uid(),
    name: String(raw.name || 'Untitled').slice(0, 80),
    icon: LIST_ICON_CHOICES.includes(raw.icon) ? raw.icon : 'list',
    // Whole slots only: this styles var(--slot-N) lookups, and a fractional
    // slot from an import would resolve to no color at all.
    slot: Math.min(8, Math.max(1, Math.floor(Number(raw.slot)) || 1)),
    order: Number.isFinite(raw.order) ? raw.order : order,
    shared: raw.shared && raw.shared.url ? {
      url: String(raw.shared.url),
      link: String(raw.shared.link || ''),
      expiresAt: Number(raw.shared.expiresAt) || null,
    } : null,
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || raw.createdAt || now,
  };
}

export function normalizeTask(raw, listId) {
  const now = Date.now();
  // Shape alone isn't enough: imports are just JSON,
  // and a '2026-13-45' that matches the regex renders as a rolled-over
  // date, breaks the ICS feed, and sorts after every real date.
  const due = isValidISODate(raw.due || '') ? raw.due : null;
  // Real epoch-ms only — new Date(1e21) is Invalid and a done task
  // carrying it would blow up the logbook's day grouping.
  const doneAt = Number(raw.completedAt);
  const completedAt = Number.isFinite(doneAt) && doneAt > 0 && doneAt <= 8.64e15 ? doneAt : null;
  // A monthly/yearly rule without a remembered day gets one from the due
  // date it was created with — otherwise the first clamped roll (Jan 31 →
  // Feb 28) would silently re-anchor every later occurrence to the 28th.
  let repeat = normalizeRule(raw.repeat);
  if (repeat && !repeat.day && due) repeat = reanchorRule(repeat, due);
  return {
    id: raw.id || uid(),
    listId: raw.listId || listId,
    title: String(raw.title || '').slice(0, 300),
    notes: String(raw.notes || '').slice(0, 4000),
    due,
    // A time without a date means nothing (and would still skew sorting).
    dueTime: due && isValidTime(raw.dueTime || '') ? raw.dueTime : null,
    // Minutes before the due time (0 = at it); meaningless without a date.
    reminder: due && Number.isFinite(raw.reminder) && raw.reminder >= 0
      ? Math.min(40320, Math.floor(raw.reminder)) : null,
    priority: [0, 1, 2, 3].includes(raw.priority) ? raw.priority : 0,
    tags: [...new Set((Array.isArray(raw.tags) ? raw.tags : [])
      .map((s) => String(s || '').trim().replace(/^#+/, '').toLowerCase()
        .replace(/\s+/g, '-').slice(0, 24))
      .filter(Boolean))].slice(0, 5),
    repeat,
    subtasks: (Array.isArray(raw.subtasks) ? raw.subtasks : [])
      .filter((s) => s && String(s.title || '').trim())
      .map((s) => ({ id: s.id || uid(), title: String(s.title).slice(0, 300), done: !!s.done })),
    done: !!raw.done,
    completedAt,
    recurringOf: raw.recurringOf || null,
    order: Number.isFinite(raw.order) ? raw.order : now,
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now,
  };
}

/** Default open-task order: due first (dated before undated), then priority. */
export function compareTasks(a, b) {
  if (!!a.due !== !!b.due) return a.due ? -1 : 1;
  if (a.due !== b.due) return a.due < b.due ? -1 : 1;
  if ((a.dueTime || '') !== (b.dueTime || '')) {
    if (!a.dueTime !== !b.dueTime) return a.dueTime ? -1 : 1;
    return a.dueTime < b.dueTime ? -1 : 1;
  }
  if (a.priority !== b.priority) return b.priority - a.priority;
  return a.order - b.order;
}

const DEFAULT_SETTINGS = {
  theme: 'system',
  onboarded: false,
  sampleData: false,
  reminders: false,
  startMonday: true,
  defaultListId: null,
  calFeed: null,
};

function isQuotaError(err) {
  return /quota|storage/i.test(String(err?.message || err?.code || ''));
}

/**
 * What a caller sees when the cloud refuses a write for being out of room.
 * The change itself is already kept locally and queued for retry, so this
 * is the one write failure the UI is told about — and it must be told the
 * truth: reporting "could not save" made forms re-offer input the store had
 * in fact accepted, and the user filed the same task twice. `quota` marks
 * the difference; the message is safe to show as-is.
 */
function quotaError(cause) {
  const err = new Error('Saved on this device. Your WanDesk storage is full');
  err.quota = true;
  err.cause = cause;
  return err;
}

/**
 * When the dataset an envelope belongs to was minted. Pre-epochAt
 * envelopes fall back to their write time — the old (flawed) signal.
 */
function mintOf(d) {
  return d.epochAt || d.at || 0;
}

function isMissingFile(err) {
  return err?.code === 'subject_does_not_exist'
    || /does not exist|not found/i.test(String(err?.message || ''));
}

function readDeviceId() {
  try {
    let d = localStorage.getItem(DEVICE_KEY);
    if (!d) {
      d = uid();
      localStorage.setItem(DEVICE_KEY, d);
    }
    return d;
  } catch {
    return uid();
  }
}

function readAccount() {
  try {
    return localStorage.getItem(ACCOUNT_KEY);
  } catch {
    return null;
  }
}

function writeAccount(name) {
  try {
    if (name) localStorage.setItem(ACCOUNT_KEY, name);
  } catch { /* best-effort */ }
}

/**
 * Next updatedAt for an edit of `prev`: strictly greater, so an edit always
 * beats the record it was derived from in a merge, even inside one clock
 * millisecond (same for reviving a record past its tombstone).
 */
const bump = (prev = 0) => Math.max(Date.now(), prev + 1);

const byIdAsc = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** Canonical form of a record set for change detection (order-independent). */
const canon = (records, deleted, extra = null) => JSON.stringify({
  r: [...records].sort(byIdAsc),
  d: [...deleted].sort(byIdAsc),
  x: extra,
});

/**
 * Completions past the archive window live in each device's logbook, not
 * the hot document; an untouched copy arriving in a merge (from a device
 * that has not run its sweep yet) is a resurrection, not news. A recent
 * edit — updatedAt inside the window — still merges normally.
 */
const isArchivedCompletion = (t, cutoff) => !!t.done
  && (t.completedAt || 0) < cutoff && (t.updatedAt || 0) < cutoff;

export class Store extends EventTarget {
  /** The WanDesk SDK this store talks to (swappable in tests). */
  cloud = typeof wandesk !== 'undefined' ? wandesk : null;
  settings = { ...DEFAULT_SETTINGS };
  lists = [];
  tasks = [];
  logMonths = [];
  /** Tombstones: deletions other devices must not resurrect. */
  deletedTasks = [];
  deletedLists = [];
  user = null;
  deviceId = readDeviceId();
  /** Dataset identity: import/wipe mint a new one → others adopt wholesale. */
  epoch = null;
  epochAt = 0;
  #revs = { settings: 0, lists: 0, items: 0 };
  #sigs = { settings: null, lists: null, items: null };
  #lastFetchAt = 0;
  /** Bumped on every successful cloud read; lets callers tell "refreshed" from "read failed". */
  #fetchSeq = 0;
  #refreshPromise = null;
  #dirty = new Set();
  #shareTimer = null;
  #onlineBound = false;

  async init() {
    // Both round-trips start together — the account only has to be settled
    // before the *mirror* is read, since adopting or merging another
    // account's mirror would hand their tasks to whoever signed in next.
    const accountPromise = this.#resolveAccount();
    const cloudPromise = Promise.all([
      database.get(KV.settings),
      database.get(KV.lists),
      database.get(KV.items),
    ]).then((docs) => ({ docs }), (err) => ({ err }));

    const mirror = this.#readMirror(await accountPromise);
    // Deletes a previous session still owed (see #deadFiles). Only paths
    // inside the app's own directory: the mirror is plain localStorage,
    // and a poisoned entry must not aim a delete anywhere else.
    if (mirror?.v === 2 && Array.isArray(mirror.dead)) {
      for (const p of mirror.dead) {
        if (typeof p === 'string' && p.startsWith(`${DATA_DIR}/`)) this.#deadFiles.add(p);
      }
    }
    const result = await cloudPromise;
    try {
      if (result.err) throw result.err;
      const [settings, lists, items] = result.docs;
      this.#adoptCloud(settings, lists, items);
      this.#lastFetchAt = Date.now();
      // Nothing in the cloud but a mirror on this device: a previous session
      // wrote offline. Restore it rather than presenting an empty account.
      if (!settings && !lists && !items && mirror) {
        this.#adoptMirror(mirror);
        this.#dirty = new Set(Object.keys(KV));
      } else if (mirror) {
        // A previous session may have ended with writes still queued;
        // adopting the (stale) cloud wholesale would silently drop them.
        this.#mergeQueued(mirror);
      }
    } catch (err) {
      if (!mirror) throw err;
      this.#adoptMirror(mirror);
      this.#restoreQueue(mirror);
    }
    if (!this.epoch) {
      this.epoch = uid();
      this.epochAt = Date.now();
    }

    if (this.lists.length === 0 && !this.settings.onboarded) {
      // First run: a friendly default so the very first task has a home.
      this.lists = [
        normalizeList({ name: 'Personal', icon: 'user', slot: 1 }, 0),
        normalizeList({ name: 'Work', icon: 'briefcase', slot: 5 }, 1),
      ];
      await this.#save('lists');
    }

    // Profile access is independent of the offline cache identity.
    if (!this.user) {
      Promise.resolve().then(() => this.cloud.auth.getUser())
        .then((u) => { this.user = u; })
        .catch(() => {});
    }
    // init() can run more than once (error-retry flows); bind once.
    if (!this.#onlineBound) {
      this.#onlineBound = true;
      window.addEventListener('online', () => this.#flushDirty());
    }
    this.#writeMirror();
    // Push anything queued (restored mirrors, a prior session's offline
    // edits) now, instead of waiting for an edit or an 'online' event that
    // may never fire on a connection that stayed up.
    if (this.#dirty.size) this.#flushDirty().catch(() => {});
  }

  #adopt(settings, listsDoc, itemsDoc) {
    this.settings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
    const ld = listsDoc || {};
    this.lists = (Array.isArray(ld.lists) ? ld.lists : []).map((l, i) => normalizeList(l, i))
      .sort((a, b) => a.order - b.order);
    this.deletedLists = normalizeTombstones(ld.deleted);
    const doc = itemsDoc || {};
    this.tasks = (Array.isArray(doc.tasks) ? doc.tasks : []).map((t) => normalizeTask(t));
    // Month keys become fs paths (log-YYYY-MM.json); drop anything else.
    this.logMonths = (Array.isArray(doc.logMonths) ? doc.logMonths : [])
      .filter((k) => /^\d{4}-\d{2}$/.test(String(k))).sort();
    this.deletedTasks = normalizeTombstones(doc.deleted);
  }

  #adoptCloud(sRaw, lRaw, iRaw) {
    const s = unwrapDoc(sRaw);
    const l = unwrapDoc(lRaw);
    const i = unwrapDoc(iRaw);
    this.#adopt(s.data, l.data, i.data);
    this.#revs = { settings: s.rev, lists: l.rev, items: i.rev };
    this.#sigs = {
      settings: sRaw ? sigOf(s) : null,
      lists: lRaw ? sigOf(l) : null,
      items: iRaw ? sigOf(i) : null,
    };
    // Label this device with the newest-minted dataset present in the
    // cloud (falling back to write time for pre-epochAt envelopes) — not
    // blindly with whatever the items doc carries.
    const docs = [i, l, s].filter((d) => d.epoch);
    const newest = docs.length ? docs.reduce((a, b) => (mintOf(b) > mintOf(a) ? b : a)) : null;
    this.epoch = newest?.epoch || null;
    this.epochAt = newest ? mintOf(newest) : 0;
  }

  #adoptMirror(m) {
    this.#adopt(m.settings, m.lists, m.items);
    if (m.v === 2) {
      this.epoch = m.epoch || null;
      this.epochAt = m.epochAt || 0;
      this.#revs = { settings: 0, lists: 0, items: 0, ...(m.revs || {}) };
    }
    // Unknown cloud state → force a full merge on the next refresh.
    this.#sigs = { settings: null, lists: null, items: null };
  }

  /** Re-queue the mirror's unsynced keys (offline boot: mirror is state). */
  #restoreQueue(mirror) {
    if (mirror.v !== 2 || !Array.isArray(mirror.dirty)) return;
    for (const key of mirror.dirty) {
      if (key in KV) this.#dirty.add(key);
    }
  }

  /**
   * Layer a previous session's queued offline writes (persisted in the
   * mirror) onto the freshly adopted cloud state — the same per-record
   * newer-edit-wins/tombstone rules as any other merge, with local intent
   * winning for settings. A mirror belonging to a replaced dataset follows
   * the epoch rule: newer epoch wins wholesale, older is dropped.
   */
  #mergeQueued(mirror) {
    if (mirror.v !== 2 || !Array.isArray(mirror.dirty)) return;
    const queued = new Set(mirror.dirty.filter((k) => k in KV));
    if (!queued.size) return;

    if (mirror.epoch && this.epoch && mirror.epoch !== this.epoch) {
      if ((mirror.epochAt || 0) <= this.epochAt) return; // replaced elsewhere
      this.#adoptMirror(mirror);
      this.#dirty = new Set(Object.keys(KV));
      return;
    }

    const prune = Date.now() - ARCHIVE_DAYS * 86400000;
    if (queued.has('settings') && mirror.settings) {
      const next = { ...DEFAULT_SETTINGS, ...mirror.settings };
      if (!sameData(next, this.settings)) {
        this.settings = next;
        this.#dirty.add('settings');
      }
    }
    if (queued.has('lists')) {
      const md = mirror.lists || {};
      const mine = (Array.isArray(md.lists) ? md.lists : []).map((l, i) => normalizeList(l, i));
      const merged = mergeRecords(mine, this.lists, md.deleted, this.deletedLists, { pruneBefore: prune });
      if (canon(merged.records, merged.deleted) !== canon(this.lists, this.deletedLists)) {
        this.lists = [...merged.records].sort((a, b) => a.order - b.order);
        this.deletedLists = merged.deleted;
        this.#dirty.add('lists');
      }
    }
    if (queued.has('items')) {
      const md = mirror.items || {};
      const mine = (Array.isArray(md.tasks) ? md.tasks : []).map((t) => normalizeTask(t))
        .filter((t) => !isArchivedCompletion(t, prune));
      const months = mergeMonths(md.logMonths, this.logMonths);
      const mirrorDel = normalizeTombstones(md.deleted);
      const localDel = this.deletedTasks;
      const merged = mergeRecords(mine, this.tasks, mirrorDel, localDel, { pruneBefore: prune });
      if (canon(merged.records, merged.deleted, months) !== canon(this.tasks, this.deletedTasks, this.logMonths)) {
        this.tasks = merged.records;
        this.deletedTasks = merged.deleted;
        this.logMonths = months;
        this.#dirty.add('items');
      }
    }
  }

  #emit() {
    this.dispatchEvent(new Event('change'));
  }

  #docFor(key) {
    if (key === 'settings') return this.settings;
    if (key === 'lists') return { lists: this.lists, deleted: this.deletedLists };
    return { tasks: this.tasks, logMonths: this.logMonths, deleted: this.deletedTasks };
  }

  #envelope(key) {
    return {
      v: 2,
      rev: this.#revs[key] + 1,
      epoch: this.epoch,
      // The dataset's mint time rides along so other devices can order
      // epochs by when they were created — a stale epoch written recently
      // must not look newer than a fresh import written a moment earlier.
      epochAt: this.epochAt,
      at: Date.now(),
      device: this.deviceId,
      data: this.#docFor(key),
    };
  }

  async #save(key) {
    this.#writeMirror();
    this.#emit();
    const wasPending = this.#dirty.size;
    // This key's change is not in the cloud yet — true by definition here.
    // The mark matters for settings: the pre-write refresh below adopts a
    // remote settings doc wholesale unless the key is dirty, which would
    // silently revert the very patch this save is about to write (and then
    // write the reverted state as if it were the change).
    this.#dirty.add(key);
    try {
      // Writing on top of a stale read would clobber other devices' edits:
      // re-fetch and merge first, then write the combined state.
      if (navigator.onLine !== false && Date.now() - this.#lastFetchAt > FRESH_MS) {
        await this.refreshFromCloud().catch(() => {});
      }
      const env = this.#envelope(key);
      await database.set(KV[key], env);
      this.#revs[key] = env.rev;
      this.#sigs[key] = sigOf(env);
      this.#dirty.delete(key);
    } catch (err) {
      // Keep the change locally and retry when back online. The queue must
      // survive the tab closing, so re-mirror with the key marked dirty.
      this.#dirty.add(key);
      this.#writeMirror();
      if (isQuotaError(err)) throw quotaError(err);
    } finally {
      // Even the rethrowing quota path queued a write: the unsynced-count
      // banner must hear about it, or the UI claims everything reached
      // the cloud while a write sits in the queue.
      this.#notifySync(wasPending);
      if (key !== 'settings') this.#scheduleShareSync();
    }
  }

  /**
   * Write several documents in order, attempting every one even if an
   * earlier write fails. #save rethrows a full-cloud rejection, and a
   * sequence that let it propagate abandoned the writes that came after:
   * deleting a list wrote its tasks and then never queued the list
   * tombstone at all, so the delete never left this device and the list
   * (with its tasks) came back on the next boot. Failed writes stay queued,
   * so the sequence still converges on retry — while the first error
   * reaches the caller, which is what the rethrow is for.
   */
  async #saveAll(...keys) {
    let first = null;
    for (const key of keys) {
      try {
        await this.#save(key);
      } catch (err) {
        first ||= err;
      }
    }
    if (first) throw first;
  }

  async #flushDirty() {
    if (!this.#dirty.size) return;
    const wasPending = this.#dirty.size;
    // Layer the queued offline edits onto the latest cloud state instead of
    // replacing it — the device may have been gone for a while. That
    // refresh is the only guard between this stale queue and newer cloud
    // data, so if the read failed (offline, transient server trouble),
    // keep the queue for the next retry instead of writing blind: reads
    // can fail while writes would still succeed, and flushing then would
    // clobber other devices' edits with old state.
    const seq = this.#fetchSeq;
    await this.refreshFromCloud({ force: true }).catch(() => {});
    if (this.#fetchSeq === seq) return;
    for (const key of [...this.#dirty]) {
      try {
        const env = this.#envelope(key);
        await database.set(KV[key], env);
        this.#revs[key] = env.rev;
        this.#sigs[key] = sigOf(env);
        this.#dirty.delete(key);
      } catch { /* still offline; keep for next attempt */ }
    }
    this.#writeMirror(); // record which keys made it out of the queue
    this.#notifySync(wasPending);
    // Owed file deletes and unshares ride the same retry moments (online,
    // focus, boot).
    await this.#reapDeadFiles();
  }

  /** Announce a change in the unsynced-write count, so the UI can show it. */
  #notifySync(before) {
    if (this.#dirty.size === before) return;
    this.dispatchEvent(new CustomEvent('sync-state', {
      detail: { pending: this.#dirty.size },
    }));
  }

  /** How many documents hold changes that have not reached the cloud. */
  pendingWrites() {
    return this.#dirty.size;
  }

  /**
   * Retry the queued writes now. Writes fail for reasons beyond being
   * offline (transient server errors, an expired session), and those never
   * see an 'online' event — so the UI retries on focus as well.
   */
  async flushPending() {
    await this.#flushDirty();
    return this.#dirty.size;
  }

  /* ---------- cross-device refresh ---------- */

  /**
   * Fetch the cloud documents and merge remote changes in (see merge.js).
   * Cheap when nothing changed (three reads, no writes). Emits 'change' and
   * 'remote-change' when the merge altered local state. Returns whether it
   * did; concurrent calls share one in-flight refresh.
   */
  async refreshFromCloud({ force = false } = {}) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    if (this.#refreshPromise) return this.#refreshPromise;
    if (!force && Date.now() - this.#lastFetchAt < REFRESH_MIN_MS) return false;
    this.#refreshPromise = this.#doRefresh().finally(() => { this.#refreshPromise = null; });
    return this.#refreshPromise;
  }

  async #doRefresh() {
    let raw;
    try {
      raw = await Promise.all([
        database.get(KV.settings),
        database.get(KV.lists),
        database.get(KV.items),
      ]);
    } catch {
      return false;
    }
    this.#lastFetchAt = Date.now();
    this.#fetchSeq++;
    const changed = await this.#mergeCloud(...raw);
    if (changed) {
      this.#writeMirror();
      this.#emit();
      this.dispatchEvent(new Event('remote-change'));
    }
    return changed;
  }

  async #mergeCloud(sRaw, lRaw, iRaw) {
    const s = unwrapDoc(sRaw);
    const l = unwrapDoc(lRaw);
    const i = unwrapDoc(iRaw);

    // A different epoch is a dataset replacement (import or wipe on another
    // device): adopt whichever dataset was *minted* later, wholesale —
    // merging two unrelated datasets would interleave them. Ordering by
    // write time instead of mint time would let a stale-epoch document
    // written moments after an import (a device saving inside its
    // freshness window, unaware) beat the import and destroy it.
    const foreign = [s, l, i].filter((d) => d.epoch && this.epoch && d.epoch !== this.epoch);
    if (foreign.length) {
      const newest = foreign.reduce((a, b) => (mintOf(b) > mintOf(a) ? b : a));
      const theirs = mintOf(newest);
      // Equal mints (two simultaneous imports) tie-break on the epoch id
      // so both devices pick the same winner instead of fighting forever.
      if (theirs > this.epochAt || (theirs === this.epochAt && newest.epoch > this.epoch)) {
        this.#adoptCloud(sRaw, lRaw, iRaw);
        this.#dirty.clear();
        this.#syncSig.clear();
        return true;
      }
      // Ours is newer: push our copy over each stale-epoch document now.
      // Waiting for an organic save of that key could leave the cloud
      // mixed indefinitely, and every refresh would bail out right here.
      for (const [key, d] of [['settings', s], ['lists', l], ['items', i]]) {
        if (d.epoch && d.epoch !== this.epoch) await this.#save(key);
      }
      return false;
    }

    const prune = Date.now() - ARCHIVE_DAYS * 86400000;
    let changed = false;

    if (sRaw && sigOf(s) !== this.#sigs.settings) {
      this.#revs.settings = s.rev;
      this.#sigs.settings = sigOf(s);
      // Settings have no per-field history; the other device's write wins
      // unless ours is still waiting to be pushed.
      if (!this.#dirty.has('settings')) {
        const next = { ...DEFAULT_SETTINGS, ...(s.data || {}) };
        if (!sameData(next, this.settings)) {
          this.settings = next;
          changed = true;
        }
      }
    }

    if (lRaw && sigOf(l) !== this.#sigs.lists) {
      this.#revs.lists = l.rev;
      this.#sigs.lists = sigOf(l);
      const ld = l.data || {};
      const remote = (Array.isArray(ld.lists) ? ld.lists : []).map((x, idx) => normalizeList(x, idx));
      const remoteDel = normalizeTombstones(ld.deleted);
      const merged = mergeRecords(this.lists, remote, this.deletedLists, remoteDel, { pruneBefore: prune });
      const mergedC = canon(merged.records, merged.deleted);
      if (mergedC !== canon(this.lists, this.deletedLists)) {
        this.lists = [...merged.records].sort((a, b) => a.order - b.order);
        this.deletedLists = merged.deleted;
        changed = true;
      }
      // The merge produced something the cloud doesn't have → push our half.
      if (mergedC !== canon(remote, remoteDel)) await this.#save('lists');
    }

    if (iRaw && sigOf(i) !== this.#sigs.items) {
      this.#revs.items = i.rev;
      this.#sigs.items = sigOf(i);
      const doc = i.data || {};
      const remote = (Array.isArray(doc.tasks) ? doc.tasks : []).map((t) => normalizeTask(t))
        .filter((t) => !isArchivedCompletion(t, prune));
      const remoteDel = normalizeTombstones(doc.deleted);
      const localDel = this.deletedTasks;
      const months = mergeMonths(this.logMonths, doc.logMonths);
      const merged = mergeRecords(this.tasks, remote, localDel, remoteDel, { pruneBefore: prune });
      const mergedC = canon(merged.records, merged.deleted, months);
      if (mergedC !== canon(this.tasks, this.deletedTasks, this.logMonths)) {
        this.tasks = merged.records;
        this.deletedTasks = merged.deleted;
        this.logMonths = months;
        changed = true;
      }
      if (mergedC !== canon(remote, remoteDel, Array.isArray(doc.logMonths) ? [...doc.logMonths].sort() : [])) {
        await this.#save('items');
      }
    }

    return changed;
  }

  /**
   * The account this boot belongs to. Online that is simply the signed-in
   * user; offline (where the mirror matters most) it is the last account
   * seen on this device — which is the same one, since signing in as
   * somebody else requires a connection.
   */
  async #resolveAccount() {
    try {
      // A hung account service must not hold up a boot the mirror could serve.
      const scope = await Promise.race([
        this.cloud.db.scope(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000)),
      ]);
      if (scope.id) {
        writeAccount(scope.id);
        return scope.id;
      }
    } catch { /* offline or unreachable: fall back to the cached account */ }
    return readAccount();
  }

  #readMirror(account = null) {
    try {
      const raw = localStorage.getItem(MIRROR_KEY);
      const m = raw ? JSON.parse(raw) : null;
      if (!m) return null;
      // Never restore edits from another installation.
      if (account && m.account !== account) return null;
      return m;
    } catch {
      return null;
    }
  }

  #writeMirror() {
    try {
      localStorage.setItem(MIRROR_KEY, JSON.stringify({
        v: 2,
        account: readAccount() || null,
        settings: this.settings,
        lists: this.#docFor('lists'),
        items: this.#docFor('items'),
        epoch: this.epoch,
        epochAt: this.epochAt,
        revs: this.#revs,
        // Keys with writes still queued: the next boot must merge these
        // mirror docs over the cloud instead of adopting the cloud wholesale.
        dirty: [...this.#dirty],
        // Published files whose delete is still owed (see #deadFiles).
        dead: [...this.#deadFiles],
      }));
    } catch { /* mirror is best-effort */ }
  }

  /* ---------- settings ---------- */

  async updateSettings(patch) {
    Object.assign(this.settings, patch);
    await this.#save('settings');
  }

  /* ---------- lists ---------- */

  listById(id) {
    return this.lists.find((l) => l.id === id) || null;
  }

  async addList(data) {
    // Strictly past every existing order — dragging a list to the end
    // assigns prev.order + 1, so lists.length alone can collide with it.
    const order = this.lists.reduce((m, l) => Math.max(m, l.order + 1), 0);
    const list = normalizeList({ ...data, id: uid() }, order);
    this.lists.push(list);
    await this.#save('lists');
    return list;
  }

  async updateList(id, patch) {
    const list = this.listById(id);
    if (!list) return;
    Object.assign(list, normalizeList({ ...list, ...patch, updatedAt: bump(list.updatedAt) }, list.order));
    await this.#save('lists');
  }

  /** Removes the list, its tasks, and its published files (best-effort). */
  async deleteList(id) {
    const list = this.listById(id);
    if (!list) return;
    this.lists = this.lists.filter((l) => l.id !== id);
    this.deletedLists.push({ id, at: bump(list.updatedAt) });
    for (const t of this.tasks.filter((t) => t.listId === id)) {
      this.deletedTasks.push({ id: t.id, at: bump(t.updatedAt), listId: id });
    }
    this.tasks = this.tasks.filter((t) => t.listId !== id);
    const wasDefault = this.settings.defaultListId === id;
    if (wasDefault) this.settings.defaultListId = null;
    if (list.shared) this.#deleteFile(sharePath(id));
    // Two cloud documents, one delete: the tab can close between them, so
    // the order decides what a half-finished delete leaves behind. Tasks
    // first — an interrupted delete then shows an empty list the user can
    // remove again. The other order strands the tasks under a list
    // tombstone: they come back on the next boot, surface in Today,
    // search and tags, and nothing can reach them to clean them up.
    await this.#saveAll('items', 'lists', ...(wasDefault ? ['settings'] : []));
  }

  /* ---------- tasks ---------- */

  taskById(id) {
    return this.tasks.find((t) => t.id === id) || null;
  }

  openTasks(listId = null) {
    return this.tasks
      .filter((t) => !t.done && (!listId || t.listId === listId))
      .sort(compareTasks);
  }

  /**
   * Every tag in use, with open-task counts, alphabetically. Tags are
   * derived from the tasks themselves — no bookkeeping, and a tag with no
   * tasks left simply stops existing.
   */
  allTags() {
    const counts = new Map();
    for (const t of this.tasks) {
      for (const tag of t.tags || []) {
        const c = counts.get(tag) || { tag, open: 0, total: 0 };
        c.total += 1;
        if (!t.done) c.open += 1;
        counts.set(tag, c);
      }
    }
    return [...counts.values()].sort((a, b) => a.tag.localeCompare(b.tag));
  }

  /** Recently completed (still in the hot doc), newest first. */
  completedTasks(listId = null) {
    return this.tasks
      .filter((t) => t.done && (!listId || t.listId === listId))
      .sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0));
  }

  async addTask(data) {
    let listId = data.listId || this.settings.defaultListId || this.lists[0]?.id;
    // Never create an orphaned task: stale ids (deleted list, wiped data)
    // fall back to the first list, and an empty account gets a default one.
    if (!listId || !this.listById(listId)) {
      listId = this.lists[0]?.id
        || (await this.addList({ name: 'Personal', icon: 'user', slot: 1 })).id;
    }
    const task = normalizeTask({ ...data, id: uid(), listId }, listId);
    if (!task.title.trim()) throw new Error('A task needs a title');
    this.tasks.push(task);
    await this.#save('items');
    return task;
  }

  async updateTask(id, patch) {
    const task = this.taskById(id);
    if (!task) return;
    const updated = normalizeTask({ ...task, ...patch, updatedAt: bump(task.updatedAt) });
    // Deliberately moving the due date re-points a monthly/yearly rule at
    // the new day ("the 20th from now on"). Completion rolls don't pass
    // through here, so a clamped occurrence keeps the intended anchor.
    if (updated.repeat && 'due' in patch && patch.due !== task.due) {
      updated.repeat = reanchorRule(updated.repeat, updated.due);
    }
    Object.assign(task, updated);
    await this.#save('items');
  }

  /**
   * Complete an occurrence. Recurring tasks log the finished occurrence as
   * its own (completed) row and roll forward to the next due date with
   * subtasks reset; plain tasks simply flip to done.
   * Returns { recurred, next, undoId } so the UI can toast the roll-forward
   * and offer Undo — uncompleteTask(undoId) reverses either kind.
   */
  async completeTask(id, { today = todayISO() } = {}) {
    const task = this.taskById(id);
    if (!task || task.done) return { recurred: false, next: null, undoId: null };
    const now = Date.now();
    const at = bump(task.updatedAt);
    if (task.repeat) {
      const logged = normalizeTask({
        ...task,
        id: uid(),
        repeat: null,
        recurringOf: task.id,
        done: true,
        completedAt: now,
        updatedAt: at,
      });
      this.tasks.push(logged);
      task.due = nextDue(task.repeat, task.due, today);
      task.subtasks = task.subtasks.map((s) => ({ ...s, done: false }));
      task.updatedAt = at;
      await this.#save('items');
      return { recurred: true, next: task.due, undoId: logged.id };
    }
    task.done = true;
    task.completedAt = now;
    task.updatedAt = at;
    await this.#save('items');
    return { recurred: false, next: null, undoId: task.id };
  }

  async uncompleteTask(id) {
    const task = this.taskById(id);
    if (!task || !task.done) return;
    // Undoing a recurring occurrence must not leave two open copies around:
    // remove the logged occurrence and roll the source task back to it
    // (due date and pre-completion subtask states both come from the log).
    if (task.recurringOf) {
      const source = this.taskById(task.recurringOf);
      if (source && source.repeat && !source.done) {
        source.due = task.due;
        source.subtasks = task.subtasks.map((s) => ({ ...s }));
        source.updatedAt = bump(source.updatedAt);
        this.tasks = this.tasks.filter((t) => t.id !== id);
        this.deletedTasks.push({ id, at: bump(task.updatedAt), listId: task.listId });
        await this.#save('items');
        return;
      }
    }
    task.done = false;
    task.completedAt = null;
    task.updatedAt = bump(task.updatedAt);
    await this.#save('items');
  }

  async deleteTask(id) {
    const task = this.taskById(id);
    if (!task) return;
    this.tasks = this.tasks.filter((t) => t.id !== id);
    this.deletedTasks.push({ id, at: bump(task.updatedAt), listId: task.listId });
    await this.#save('items');
  }

  async restoreTask(task) {
    // Undo of a delete: the tombstone must go too, or the next merge would
    // bury the task again — and the restored copy must postdate it in case
    // the tombstone already reached another device.
    const tomb = this.deletedTasks.find((d) => d.id === task.id);
    this.deletedTasks = this.deletedTasks.filter((d) => d.id !== task.id);
    this.tasks.push(normalizeTask({ ...task, updatedAt: bump(Math.max(task.updatedAt || 0, tomb?.at || 0)) }));
    await this.#save('items');
  }

  /**
   * Move any number of open tasks to a new due date (null clears it) in a
   * single write. Returns what changed so the caller can offer Undo.
   */
  async rescheduleTasks(ids, due) {
    const undo = [];
    for (const id of ids) {
      const task = this.taskById(id);
      if (!task || task.done || task.due === due) continue;
      undo.push({ id, due: task.due, dueTime: task.dueTime, reminder: task.reminder });
      task.due = due;
      if (!due) {
        // Same rule as the form: a time or reminder without a date is noise.
        task.dueTime = null;
        task.reminder = null;
      }
      if (due && task.repeat) task.repeat = reanchorRule(task.repeat, due);
      task.updatedAt = bump(task.updatedAt);
    }
    if (undo.length) await this.#save('items');
    return undo;
  }

  /** Undo half of rescheduleTasks. */
  async restoreDues(entries) {
    let changed = false;
    for (const e of entries) {
      const task = this.taskById(e.id);
      if (!task) continue;
      task.due = e.due;
      task.dueTime = e.due ? e.dueTime : null;
      task.reminder = e.due ? e.reminder : null;
      if (e.due && task.repeat) task.repeat = reanchorRule(task.repeat, e.due);
      task.updatedAt = bump(task.updatedAt);
      changed = true;
    }
    if (changed) await this.#save('items');
  }

  /* ---------- manual ordering ---------- */

  /** Open tasks of a list in the user's manual order (drag order). */
  manualTasks(listId) {
    return this.tasks
      .filter((t) => !t.done && t.listId === listId)
      .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
  }

  /**
   * Place a task between two siblings (either may be absent at the ends).
   * Orders are midpoints so one move writes one record; when the gap
   * degenerates (imports, heavy reshuffling), the list renumbers once.
   */
  async reorderTask(id, { prevId = null, nextId = null } = {}, { renumbered = false } = {}) {
    const task = this.taskById(id);
    if (!task) return;
    const prev = prevId ? this.taskById(prevId) : null;
    const next = nextId ? this.taskById(nextId) : null;
    if (!prev && !next) return;
    let order;
    if (prev && next) order = (prev.order + next.order) / 2;
    else if (prev) order = prev.order + 1000;
    else order = next.order - 1000;
    const degenerate = !Number.isFinite(order)
      || (prev && order <= prev.order) || (next && order >= next.order);
    if (degenerate && !renumbered) {
      for (const [i, t] of this.manualTasks(task.listId).entries()) {
        t.order = (i + 1) * 1000;
        t.updatedAt = bump(t.updatedAt);
      }
      return this.reorderTask(id, { prevId, nextId }, { renumbered: true });
    }
    task.order = order;
    task.updatedAt = bump(task.updatedAt);
    await this.#save('items');
  }

  /** Same as reorderTask, for the lists themselves. */
  async reorderList(id, { prevId = null, nextId = null } = {}, { renumbered = false } = {}) {
    const list = this.listById(id);
    if (!list) return;
    const prev = prevId ? this.listById(prevId) : null;
    const next = nextId ? this.listById(nextId) : null;
    if (!prev && !next) return;
    let order;
    if (prev && next) order = (prev.order + next.order) / 2;
    else if (prev) order = prev.order + 1;
    else order = next.order - 1;
    const degenerate = !Number.isFinite(order)
      || (prev && order <= prev.order) || (next && order >= next.order);
    if (degenerate && !renumbered) {
      for (const [i, l] of this.lists.entries()) {
        l.order = i;
        l.updatedAt = bump(l.updatedAt);
      }
      return this.reorderList(id, { prevId, nextId }, { renumbered: true });
    }
    list.order = order;
    list.updatedAt = bump(list.updatedAt);
    this.lists.sort((a, b) => a.order - b.order);
    await this.#save('lists');
  }

  /** Skip the current occurrence of a recurring task (no completion logged). */
  async skipOccurrence(id, { today = todayISO() } = {}) {
    const task = this.taskById(id);
    if (!task?.repeat) return null;
    task.due = nextDue(task.repeat, task.due, today);
    task.updatedAt = bump(task.updatedAt);
    await this.#save('items');
    return task.due;
  }

  /* ---------- archive (logbook) ---------- */

  /**
   * Move completions older than ARCHIVE_DAYS into per-month fs files.
   * Runs on boot, fire-and-forget; the hot document stays small forever.
   */
  async archiveOldCompleted({ now = Date.now() } = {}) {
    const cutoff = now - ARCHIVE_DAYS * 86400000;
    const old = this.tasks.filter((t) => t.done && (t.completedAt || 0) < cutoff);
    if (!old.length) return 0;

    // Snapshot the victims before the fs round-trips below yield to the
    // UI: a task reopened or edited mid-sweep must not be archived in its
    // edited state, and the stamp lets the removal step recognize it.
    const stamp = new Map(old.map((t) => [t.id, t.updatedAt]));
    const byMonth = new Map();
    for (const t of old) {
      const key = monthKeyOf(todayISO(new Date(t.completedAt || now)));
      if (!byMonth.has(key)) byMonth.set(key, []);
      byMonth.get(key).push({ ...t });
    }

    const gone = new Set();
    for (const [key, batch] of byMonth) {
      let existing;
      try {
        existing = await this.loadLog(key);
      } catch (err) {
        // Only a missing file means "no archive yet". Any other failure
        // (network hiccup, corrupt read) must not be mistaken for empty —
        // writing just this batch would destroy the month's history. Skip
        // the month; the next sweep retries.
        if (!isMissingFile(err)) continue;
        existing = [];
      }
      // Batch entries replace same-id archive copies: a completion that
      // bounced through reopen-and-complete-again should be archived in
      // its final state, not its first.
      const ids = new Set(batch.map((t) => t.id));
      const merged = existing.filter((t) => !ids.has(t.id)).concat(batch);
      try {
        await database.set(logPath(key), merged);
        this.#deadFiles.delete(logPath(key));
      } catch {
        continue; // not written → its tasks stay in the hot doc for now
      }
      if (!this.logMonths.includes(key)) this.logMonths.push(key);
      for (const t of batch) gone.add(t.id);
    }
    if (!gone.size) return 0;
    this.logMonths.sort();
    // A task touched while the sweep's writes were in flight no longer
    // matches its snapshot: keep it — a reopened task removed here would
    // vanish from every open view with no tombstone and no error.
    this.tasks = this.tasks.filter((t) => !gone.has(t.id) || t.updatedAt !== stamp.get(t.id));
    // Same sweep: tombstones past their echo window have done their job.
    this.deletedTasks = this.deletedTasks.filter((d) => d.at >= cutoff);
    this.deletedLists = this.deletedLists.filter((d) => d.at >= cutoff);
    await this.#save('items');
    return gone.size;
  }

  async loadLog(monthKey) {
    const arr = await database.get(logPath(monthKey));
    return Array.isArray(arr) ? arr.map((t) => normalizeTask(t)) : [];
  }

  /* ---------- sharing ---------- */

  /* Bumped whenever sharing is turned off for a list, so a publish whose
     cloud round-trips started earlier can tell it has been overtaken. */
  #shareGen = new Map();

  /**
   * Publish (or refresh) a list's snapshot and mint a viewer link.
   * Returns null when stopping (or deleting) overtook the publish.
   */
  async enableShare(listId) {
    const list = this.listById(listId);
    if (!list) throw new Error('No such list');
    const gen = this.#shareGen.get(listId) || 0;
    await this.#writeShareFile(list);
    let url;
    try {
      url = await this.cloud.fs.getReadURL(sharePath(listId), URL_TTL);
    } catch (err) {
      // The file may be gone despite a cached signature (deleted outside
      // the app); force one rewrite and retry.
      this.#syncSig.delete(sharePath(listId));
      await this.#writeShareFile(list);
      url = await this.cloud.fs.getReadURL(sharePath(listId), URL_TTL);
    }
    // "Stop sharing" while those round-trips were in flight must win:
    // committing here would re-publish the list the user just unshared,
    // and the writes above have already recreated the snapshot file.
    if ((this.#shareGen.get(listId) || 0) !== gen || !this.listById(listId)) {
      this.#deleteFile(sharePath(listId));
      return null;
    }
    list.shared = {
      url,
      link: shareLink(url),
      expiresAt: Date.now() + 365 * 86400000,
    };
    list.updatedAt = bump(list.updatedAt);
    await this.#save('lists');
    return list.shared;
  }

  async disableShare(listId) {
    const list = this.listById(listId);
    this.#shareGen.set(listId, (this.#shareGen.get(listId) || 0) + 1);
    if (!list?.shared) return;
    list.shared = null;
    list.updatedAt = bump(list.updatedAt);
    this.#deleteFile(sharePath(listId));
    await this.#save('lists');
  }

  /* Content signature of the last successful write per fs path, so a save
     that did not change a snapshot's content costs no cloud write. */
  #syncSig = new Map();

  /* Published files whose delete has not been confirmed yet. Stop-sharing,
     ending a collaboration, and turning the feed off promise the user that
     the copy is gone from their cloud — but the delete is a network call
     that can fail (offline, transient server trouble), and fire-and-forget
     left the snapshot serving at its still-valid URL forever. Queued paths
     ride in the mirror so a reload doesn't lose the intent, and are reaped
     on every share sync and dirty-flush until the file is really gone. */
  #deadFiles = new Set();

  /** Delete a published file; on failure keep it queued for the reaper. */
  #deleteFile(path) {
    this.#syncSig.delete(path);
    this.#deadFiles.add(path);
    return this.cloud.fs.delete(path)
      .then(() => { this.#deadFiles.delete(path); })
      .catch((err) => { if (isMissingFile(err)) this.#deadFiles.delete(path); });
  }

  /** A queued path whose feature has been turned back on must survive. */
  #fileIsLive(path) {
    if (path === ICS_PATH) return !!this.settings.calFeed;
    if (this.logMonths.some((k) => logPath(k) === path)) return true;
    for (const l of this.lists) {
      if (l.shared && sharePath(l.id) === path) return true;
    }
    return false;
  }

  async #reapDeadFiles() {
    for (const path of [...this.#deadFiles]) {
      if (this.#fileIsLive(path)) {
        this.#deadFiles.delete(path);
        continue;
      }
      try {
        await this.cloud.fs.delete(path);
        this.#deadFiles.delete(path);
      } catch (err) {
        // Already gone counts as done; anything else retries next pass.
        if (isMissingFile(err)) this.#deadFiles.delete(path);
      }
    }
  }

  async #writeShareFile(list) {
    // Mirror what the owner sees in list detail: open tasks in their
    // manual (drag) order, completed ones newest first.
    const tasks = [
      ...this.manualTasks(list.id),
      ...this.completedTasks(list.id),
    ];
    // Signature excludes the timestamp: identical content must compare equal.
    const payload = buildSharePayload(list, tasks, { owner: this.user?.username || null, updatedAt: 0 });
    const path = sharePath(list.id);
    const sig = JSON.stringify(payload);
    if (this.#syncSig.get(path) === sig) return;
    payload.updatedAt = Date.now();
    await this.cloud.fs.write(path, JSON.stringify(payload), { createMissingParents: true });
    this.#syncSig.set(path, sig);
    this.#deadFiles.delete(path); // re-shared: an owed delete no longer applies
  }

  /** Debounced: keep published copies (snapshots, replicas, feed) current. */
  #scheduleShareSync() {
    const hasShares = this.lists.some((l) => l.shared);
    // #deadFiles: unsharing the very last list still owes its delete a
    // retry, and this debounce is what carries the reaper in-session.
    if (!hasShares && !this.settings.calFeed && !this.#deadFiles.size) return;
    clearTimeout(this.#shareTimer);
    this.#shareTimer = setTimeout(() => {
      this.syncShares().catch(() => {});
    }, 1500);
  }

  async syncShares() {
    if (!navigator.onLine) return;
    await this.#reapDeadFiles();
    for (const list of this.lists.filter((l) => l.shared)) {
      await this.#writeShareFile(list).catch(() => {});
    }
    if (this.settings.calFeed) {
      const ics = this.buildCalendar();
      // DTSTAMP differs on every build; ignore it when comparing content.
      const sig = ics.replace(/^DTSTAMP:.*$/gm, '');
      if (this.#syncSig.get(ICS_PATH) !== sig) {
        await this.cloud.fs.write(ICS_PATH, ics, { createMissingParents: true })
          .then(() => {
            this.#syncSig.set(ICS_PATH, sig);
            this.#deadFiles.delete(ICS_PATH);
          })
          .catch(() => {});
      }
    }
  }

  /* ---------- calendar ---------- */

  buildCalendar() {
    const dated = this.tasks.filter((t) => t.due && !t.done);
    return buildICS(dated, {
      calName: 'Tasks',
      listNameOf: (t) => this.listById(t.listId)?.name || null,
    });
  }

  /** A live .ics URL that calendar apps can subscribe to. */
  async enableCalendarFeed() {
    await this.cloud.fs.write(ICS_PATH, this.buildCalendar(), { createMissingParents: true });
    this.#deadFiles.delete(ICS_PATH); // re-enabled: an owed delete no longer applies
    const url = await this.cloud.fs.getReadURL(ICS_PATH, URL_TTL);
    await this.updateSettings({ calFeed: { url, expiresAt: Date.now() + 365 * 86400000 } });
    return url;
  }

  async disableCalendarFeed() {
    // Clear the setting first: #fileIsLive reads it, and the reaper must
    // not see a queued path that still looks live.
    this.settings.calFeed = null;
    this.#deleteFile(ICS_PATH);
    await this.#save('settings');
  }

  /* ---------- import / export / wipe ---------- */

  exportAll() {
    return {
      kind: 'tasks.export',
      v: 1,
      exportedAt: Date.now(),
      // Whose cloud the published copies in here belong to (share URLs,
      // the calendar feed). Importing into a different
      // account must not adopt any of it — see #dropForeignPublications.
      account: this.user?.username || null,
      settings: this.settings,
      lists: this.lists,
      items: { tasks: this.tasks, logMonths: this.logMonths },
    };
  }

  /**
   * Strip publication state that belongs to another account.
   *
   * Share URLs, the calendar feed all name files in
   * the *publisher's* drive, so an export carries them out of the account
   * that can act on them. Importing someone else's file kept them intact:
   * a member's export left the importing account fetching and merging that
   * group's replicas forever under the exporter's identity — receiving
   * every later edit of a list nobody invited them to — while a foreign
   * share URL was presented as this account's own live link and a foreign
   * feed URL as its own subscription. The tasks are the user's to keep;
   * the publications are not theirs to inherit.
   */
  #dropForeignPublications(data) {
    const me = this.user?.username || null;
    if (!me) return; // identity unknown (offline import): can't tell, keep
    const otherAccount = !!data.account && data.account !== me;
    if (otherAccount) for (const list of this.lists) {
      list.shared = null;
    }
    if (otherAccount && data.settings?.calFeed) this.settings.calFeed = null;
  }

  async importAll(data) {
    // Import replaces the whole dataset (and mints a new epoch, so every
    // device adopts it) — picking the wrong file must fail loudly, never
    // wipe.
    if (data?.kind !== 'tasks.export' || !Array.isArray(data.lists) || !Array.isArray(data.items?.tasks)) {
      throw new Error('Not a Tasks export');
    }
    // Imports replace the dataset: share snapshots of lists that are not in
    // the incoming data would otherwise stay published forever.
    const incoming = new Set((data.lists || []).map((l) => l.id));
    for (const list of this.lists.filter((l) => !incoming.has(l.id))) {
      if (list.shared) this.#deleteFile(sharePath(list.id));
    }
    this.#syncSig.clear();
    this.#adopt(
      { ...this.settings, ...(data.settings || {}) },
      { lists: data.lists },
      data.items,
    );
    this.#dropForeignPublications(data);
    // A replaced dataset is a new epoch: other devices adopt it wholesale
    // instead of merging their old tasks back in.
    this.epoch = uid();
    this.epochAt = Date.now();
    if (!this.settings.calFeed) this.#deleteFile(ICS_PATH);
    await this.#saveAll('settings', 'lists', 'items');
    // Snapshots for lists that survived the import refresh to the new data.
    this.syncShares().catch(() => {});
  }

  /** Remove everything (used to leave sample-data mode). */
  async wipeAll() {
    // Cleanup of every file this account ever wrote; otherwise share links
    // and the calendar feed keep serving stale data forever. Failures stay
    // queued (#deadFiles) and are retried until the files are really gone.
    for (const list of this.lists) {
      if (list.shared) this.#deleteFile(sharePath(list.id));
    }
    const oldMonths = this.logMonths;
    if (this.settings.calFeed) this.#deleteFile(ICS_PATH);
    this.#syncSig.clear();
    this.settings = { ...DEFAULT_SETTINGS, theme: this.settings.theme, onboarded: false };
    this.lists = [];
    this.tasks = [];
    this.logMonths = [];
    // After the state reset, so #fileIsLive no longer counts these months.
    await Promise.all(oldMonths.map(key => database.del(logPath(key))));
    this.deletedTasks = [];
    this.deletedLists = [];
    this.epoch = uid();
    this.epochAt = Date.now();
    await this.#saveAll('settings', 'lists', 'items');
  }
}

/**
 * Drop this device's local copy and the identity it belongs to — used on
 * sign-out, so nothing of one account is left for the next one to adopt.
 */
export function clearDeviceCache() {
  try {
    localStorage.removeItem(MIRROR_KEY);
    localStorage.removeItem(ACCOUNT_KEY);
  } catch { /* best-effort */ }
}

export const store = new Store();
export { KV as KV_KEYS, DATA_DIR, sharePath, logPath, ICS_PATH };
