import { el, clear } from '../lib/dom.js';
import { icon } from './icons.js';
import { openModal, confirmDialog } from './modal.js';
import { toast } from './toast.js';
import { store } from '../lib/store.js';
export function openShareSheet(list) {
  const body = el('div');
  const modal = openModal({ title: `Share "${list.name}"`, content: body });

  function render() {
    const fresh = store.listById(list.id);
    clear(body);
    if (!fresh) { modal.close(); return; }
    renderReadonly(fresh);
  }

  /* ---------- read-only link ---------- */

  function renderReadonly(fresh) {
    const section = el('div');
    body.append(el('div.section-label', {}, 'Read-only link'), section);

    if (!fresh.shared) {
      section.append(el('div.card', { style: { padding: '16px' } },
        el('p.small.muted', { style: { marginBottom: '12px' } },
          'A live, view-only copy for anyone with the link. No account needed, and you can stop sharing at any time.'),
        el('button.btn.btn-ghost.btn-block', {
          html: icon('eye', 15, 2.2),
          onclick: async (e) => {
            e.currentTarget.disabled = true;
            try {
              await store.enableShare(fresh.id);
              toast('Sharing is on', { icon: 'share' });
            } catch (err) {
              console.error(err);
              toast('Could not create the link. Check your connection', { icon: 'wifiOff' });
            }
            render();
          },
        }, ' Create view-only link')
      ));
      return;
    }

    const linkInput = el('input.input', {
      id: 'share-link', value: fresh.shared.link, readonly: true,
      onclick: (e) => e.target.select(),
    });
    const previewLink = el('a.btn.btn-ghost', {
      href: fresh.shared.link, target: '_blank', rel: 'noopener',
      html: icon('external', 15, 2.2),
    }, ' Preview');

    section.append(
      el('p.small.muted', { style: { margin: '0 2px 8px' } },
        'Shows a live, read-only copy. The link stays valid for a year; opening this sheet renews it.'),
      el('div.field', {},
        el('label', { for: 'share-link' }, 'View-only link'),
        el('div.row', {},
          linkInput,
          el('button.icon-btn', {
            html: icon('copy', 17), 'aria-label': 'Copy link',
            onclick: async () => {
              try {
                await navigator.clipboard.writeText(fresh.shared.link);
                toast('Link copied');
              } catch {
                linkInput.select();
                toast('Press Ctrl+C to copy', { icon: 'copy' });
              }
            },
          })
        )
      ),
      el('div.row', { style: { justifyContent: 'space-between', marginTop: '12px' } },
        el('button.btn.btn-ghost', {
          html: icon('x', 15, 2.2),
          onclick: async () => {
            const ok = await confirmDialog({
              title: 'Stop sharing?',
              message: 'The link stops working and the shared copy is removed from your cloud.',
              confirmLabel: 'Stop sharing',
            });
            if (!ok) return;
            await store.disableShare(fresh.id);
            toast('Sharing stopped');
            render();
          },
        }, ' Stop sharing'),
        previewLink
      )
    );

    // Renew on open: rewrite the snapshot and mint a fresh year-long URL so
    // the link shown here is always far from expiry. Links copied earlier
    // keep their original expiry date.
    store.enableShare(fresh.id).then((shared) => {
      if (!shared || !linkInput.isConnected) return;
      if (document.activeElement !== linkInput) linkInput.value = shared.link;
      previewLink.href = shared.link;
    }).catch(() => {});
  }

  render();
  return modal;
}
