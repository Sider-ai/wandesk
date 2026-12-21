import { el } from '../ui/dom.js';
import { toast } from '../ui/toast.js';

export const DOCUMENT_EXIT = 'document-exit';

export function documentName(name) {
  return el('strong', { 'data-no-i18n': '' }, name);
}

/**
 * Whether the window may close now. `open()` is the screen on show ({ kind, view }); `leaveDialog(doc, options)`
 * asks about edits that could not be written ('stay', 'leave' or 'sign-in'). A screen that changes while a
 * question is up is the user's answer: the window stays.
 */
export async function readyToClose({ open, leaveDialog }) {
  const shown = open();
  if (shown?.kind !== 'editor') return true;
  const { view } = shown, doc = view.doc;
  const still = () => open() === shown;
  view.engine?.finishComposition?.();
  for (;;) {
    if (await view.flush()) return true;
    if (!still()) return false;
    const choice = await leaveDialog(doc, { unsaveable: !!view.unsaveable, undelivered: !!view.undelivered });
    if (!still() || choice === 'stay') return false;
    if (choice === 'leave') return true;
  }
}

/**
 * The handler for the close button. Pressed again while a question or a save is under way, it changes
 * nothing: the answer to that decides. `asking()`: whether the question about leaving the open document is
 * already on screen for another reason (going to the documents, say); the window waits for that answer too.
 */
export function createCloseWindow({ open, leaveDialog, exit, asking = () => false }) {
  let closing = null;
  return () => {
    if (closing) return closing;
    if (asking()) {
      toast('Answer the question about the open document first', { icon: 'info' });
      return Promise.resolve(false);
    }
    closing = readyToClose({ open, leaveDialog })
      .then((ok) => { if (ok) exit(); return ok; }, (e) => { console.error(e); return false; })
      .finally(() => { closing = null; });
    return closing;
  };
}
