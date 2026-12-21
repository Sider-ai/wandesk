import { AtSign, CircleCheckBig, Cloud, CloudOff, LoaderCircle, LocateFixed, MapPin, MessageSquarePlus, RotateCcw, UserPlus, Users } from 'lucide';
import { registerIcons } from '../../ui/icons.js';
import { CommentsController } from './comments-controller.js';
import { CommentsPanel } from './comments-panel.js';
import { CommentTool } from './comment-tool.js';
import './styles.css';

export function install(app, options = {}) {
  registerIcons({
    users: Users,
    'user-plus': UserPlus,
    'message-square-plus': MessageSquarePlus,
    'at-sign': AtSign,
    'circle-check': CircleCheckBig,
    'rotate-ccw': RotateCcw,
    cloud: Cloud,
    'cloud-off': CloudOff,
    'map-pin': MapPin,
    locate: LocateFixed,
    loader: LoaderCircle,
  });
  app.comments = new CommentsController(app);
  app.registerTool(CommentTool);
  app.registerPanel(CommentsPanel);
  registerCommands(app);
  app.on('active-editor', () => app.comments.cancelDraft());
}

function registerCommands(app) {
  let toolBefore = 'selection';
  app.commands.register([
    {
      id: 'comments.mode',
      label: 'Comment Mode',
      checked: (a) => a.toolId === 'comment',
      enabled: (a) => Boolean(a.editor) && (a.toolId === 'comment' || a.comments.canComment()),
      run: (a) => {
        if (a.toolId === 'comment') {
          a.comments.cancelDraft();
          a.setTool(a.canUseTool && !a.canUseTool(toolBefore) ? 'hand' : toolBefore);
        } else {
          toolBefore = a.toolId;
          a.setTool('comment');
          a.openPanel('comments');
        }
        a.dock?.update();
      },
    },
    {
      id: 'comments.add',
      label: 'Add Comment',
      enabled: (a) => Boolean(a.editor) && a.comments.canComment(),
      run: (a) => a.comments.startDraft(a.comments.defaultAnchor()),
    },
  ]);
  app.on('tool', () => app.dock?.update());
}
