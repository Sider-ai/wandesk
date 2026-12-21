import type { Editor } from '../../editor';
import { registerCommand, registerOverlay, registerPanel, registerTool } from '../../app/registry';
import { lazy, lazyPanel, lazyTool } from '../../app/lazy';
import { commentsOf, commentsOverlay, dropLocalComments, view } from './state';

const tool = lazy(async () => (await import('./comment-tool')).commentTool);
const panel = lazy(async () => (await import('./comments-panel')).commentsPanel);

export function installCollab(e: Editor) {
  registerOverlay('comments', commentsOverlay);
  registerTool(lazyTool({ id: 'comment', label: 'Comment Tool', key: 'I', icon: 'comment', group: 'eyedropper' }, tool));
  registerPanel(
    lazyPanel(
      {
        id: 'comments',
        title: 'Comments',
        icon: 'comment',
        location: 'strip',
        hidden: true,
        menu: () => ['comments.new', '-', 'view.show-comments'],
      },
      panel,
    ),
  );
  registerCommand(
    {
      id: 'comments.new',
      label: 'New Comment',
      description: 'Choose the Comment tool: click to pin a comment, drag to comment on a region',
      enabled: (ed) => ed.hasDocument && commentsOf(ed).canComment(),
      recordable: false,
      run: (ed) => {
        ed.setTool('comment');
        if (!ed.dock.isVisible('comments')) ed.dock.show('comments');
      },
    },
    {
      id: 'view.show-comments',
      label: 'Comments',
      checked: () => !view.hidden,
      recordable: false,
      run: (ed) => {
        view.hidden = !view.hidden;
        ed.overlay();
      },
    },
  );
  e.closeHooks.push((s) => dropLocalComments(s));
  // A comment being placed, and the open thread, belong to the document they
  // were made in: switching documents puts them away.
  let shown = e.session;
  e.onUpdate((ed) => {
    if (ed.session === shown) return;
    shown = ed.session;
    if (!view.draft && !view.dragging && !view.selected) return;
    view.draft = view.dragging = null;
    view.selected = '';
    // Update hooks run after the panels and overlay were drawn.
    ed.overlay();
    ed.dock.update();
  });

}
