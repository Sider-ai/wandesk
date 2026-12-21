import { toast } from './toast.js';
import * as P from '../lib/cloud.js';
import { cellName } from '../core/cell.js';
import { mentionsOfPerson, assignmentsOfPerson, isUsername } from '../core/mentions.js';
import { t } from '../i18n/index.js';

/** The people who can be mentioned in this workbook: [{ name, user?, email?, hint }], never the user. */
export async function mentionCandidates({ doc, wb, me }) {
  const self = String(me?.username || '').toLowerCase();
  const out = new Map();
  const add = (p) => {
    const key = p.user ? `u:${p.user.toLowerCase()}` : `e:${p.email}`;
    if ((p.user && p.user.toLowerCase() === self) || out.has(key)) return;
    out.set(key, p);
  };
  if (doc.path && P.canShare()) {
    try {
      for (const row of await P.shareAccess(doc.path)) {
        if (row.who === 'user' && row.recipient) add({ name: row.recipient, user: row.recipient, hint: t('mentionNotify.hint.hasAccess') });
        else if (row.who === 'invite' && row.recipient) add({ name: row.recipient, email: row.recipient, hint: t('mentionNotify.hint.invited') });
      }
    } catch { /* someone else's file: who it is shared with is theirs to know */ }
  }
  // Whoever has commented on this workbook, or been mentioned in it.
  for (const sheet of wb.sheets) {
    for (const thread of sheet.comments?.values?.() || []) {
      for (const item of thread.items) {
        if (isUsername(item.author)) add({ name: item.author, user: item.author, hint: t('mentionNotify.hint.commented') });
        for (const m of item.mentions || []) if (m.user || m.email) add({ name: m.name, ...(m.user ? { user: m.user } : {}), ...(m.email ? { email: m.email } : {}), hint: t('mentionNotify.hint.mentioned') });
      }
    }
  }
  return [...out.values()];
}

/* ---------- Mentions of the user ---------- */

const SEEN_MAX = 500;

/**
 * Tell the user about comments that mention them: on opening the workbook (those not seen before) and as they
 * arrive. `me()` is the signed-in user, `fileKey()` names the file (its id), `goTo(sheetId, r, c)` shows a
 * comment. check() looks now; start() also watches the workbook. Returns { check, start, stop }.
 */
export function createMentionAlerts({ wb, me, fileKey, goTo, storage = globalThis.localStorage, delay = 400 }) {
  let timer = 0;
  let lookTimer = 0;
  let first = true;
  const keyOf = () => {
    const user = me();
    const file = fileKey();
    return user?.username && file ? `spreadsheet:mentions-seen:${user.username}:${file}` : null;
  };
  const readSeen = (key) => {
    try { return new Set(JSON.parse(storage?.getItem(key) || '[]')); } catch { return new Set(); }
  };
  const writeSeen = (key, seen) => {
    try { storage?.setItem(key, JSON.stringify([...seen].slice(-SEEN_MAX))); } catch { /* remembered for this session only */ }
  };

  function check() {
    const user = me();
    const key = keyOf();
    if (!key) return [];
    const seen = readSeen(key);
    const opening = first;
    first = false;
    const who = { username: user.username, email: user.email };
    const assigned = assignmentsOfPerson(wb, who).filter((a) => !seen.has(a.key));
    const mentioned = mentionsOfPerson(wb, who)
      .filter((m) => !seen.has(m.item.id) && !(opening && m.done))
      .map((m) => ({ ...m, key: m.item.id }))
      // A comment that assigned its thread to the user says so once, as the assignment.
      .filter((m) => !assigned.some((a) => a.sheetId === m.sheetId && a.r === m.r && a.c === m.c && a.item.id === m.item.id));
    const fresh = [...assigned.map((a) => ({ ...a, assigned: true })), ...mentioned];
    if (!fresh.length) return [];
    for (const m of fresh) seen.add(m.key);
    for (const m of mentioned) seen.add(m.item.id);
    writeSeen(key, seen);
    const one = fresh[0];
    const where = `${one.sheetName}!${cellName(one.r, one.c)}`;
    const message = fresh.length === 1
      ? (one.assigned ? t('mentionNotify.alert.assigned', { author: one.item.author, where }) : t('mentionNotify.alert.mentioned', { author: one.item.author, where }))
      : opening ? t('mentionNotify.alert.manyOnOpen', { count: fresh.length }) : t('mentionNotify.alert.manyNew', { count: fresh.length });
    toast(message, { icon: 'comment', duration: 8000, action: { label: fresh.length === 1 ? t('common.show') : t('mentionNotify.showFirst'), onClick: () => goTo(one.sheetId, one.r, one.c) } });
    return fresh;
  }

  const onChange = (e) => {
    const type = e?.detail?.type;
    if (type === 'history' || type === 'protected') return;
    clearTimeout(timer);
    timer = setTimeout(check, delay);
  };
  // The first look waits for the session to say who the user is (it may arrive after the workbook opens).
  let tries = 0;
  const firstLook = () => {
    if (!keyOf() && ++tries < 40) { lookTimer = setTimeout(firstLook, 1500); return; }
    check();
  };
  return {
    check,
    start() { wb.addEventListener('change', onChange); lookTimer = setTimeout(firstLook, delay); },
    stop() { clearTimeout(timer); clearTimeout(lookTimer); wb.removeEventListener('change', onChange); },
  };
}
