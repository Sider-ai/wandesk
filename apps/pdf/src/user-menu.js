export const USER_MENU_TAG = 'wandesk-user-menu';

let handlers = { sessionChanged: null };
let watching = false;

export function configureUserMenu(next) {
  handlers = { ...handlers, ...next };
}

/** Whether <wandesk-user-menu> stands in for the app's own Apps button and account controls. */
export function hasUserMenu() {
  return globalThis.wandesk?.env === 'web' && !!globalThis.customElements?.get(USER_MENU_TAG);
}

/** For a title bar, after Settings: the element, or the slot that waits for the SDK. */
export function userMenuSlot() {
  if (hasUserMenu()) return create();
  const slot = document.createElement('span');
  slot.className = 'user-menu-slot';
  slot.hidden = true;
  return slot;
}

/** Once the SDK has loaded: the waiting title bars get the element. */
export function refreshUserMenus() {
  if (!hasUserMenu()) return;
  for (const slot of document.querySelectorAll('.user-menu-slot')) slot.replaceWith(create());
}

function create() {
  const menu = document.createElement(USER_MENU_TAG);
  syncTheme(menu);
  watchTheme();
  menu.addEventListener('signin', () => handlers.sessionChanged?.());
  menu.addEventListener('signout', () => handlers.sessionChanged?.());
  return menu;
}

// The element and the app browser in it follow an explicit Light or Dark choice; left alone
// they follow the OS, as the app's System theme does.
function syncTheme(menu) {
  const theme = document.documentElement.dataset.theme;
  if (theme === 'light' || theme === 'dark') menu.setAttribute('theme', theme);
  else menu.removeAttribute('theme');
}
function watchTheme() {
  if (watching || typeof MutationObserver === 'undefined') return;
  watching = true;
  new MutationObserver(() => document.querySelectorAll(USER_MENU_TAG).forEach(syncTheme)).observe(
    document.documentElement,
    { attributes: true, attributeFilter: ['data-theme'] },
  );
}
