import { h } from '../lib/dom.js';
import { icon } from './icons.js';
import * as wandesk from '../storage/cloud.js';

export function createAccount(app) {
  const el = h('div.account');
  const refresh = async () => {
    const user = await wandesk.getUser();
    const picture = user && await wandesk.getProfilePicture();
    el.title = user?.username || 'Wandesk';
    el.replaceChildren(picture ? h('img.avatar', { src: picture, alt: el.title }) : h('span.avatar.placeholder', icon('user', 14)));
    app.emit('account');
  };
  app.refreshAccount = refresh;
  refresh();
  return el;
}
