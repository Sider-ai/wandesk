import { getTheme, onThemeChange } from './prefs.js';

export const USER_MENU_TAG = 'wandesk-user-menu';

/** Whether <wandesk-user-menu> stands in for the app's Apps button and account button. */
export function hasUserMenu(env = 'web') {
  return env === 'web' && globalThis.wandesk?.env === 'web' && !!globalThis.customElements?.get(USER_MENU_TAG);
}

export function userMenu({ env = 'web', onSessionChange = null } = {}) {
  if (!hasUserMenu(env)) return null;
  const menu = document.createElement(USER_MENU_TAG);
  const syncTheme = () => {
    // An explicit Light or Dark; left alone it follows the OS, as "Use System Setting" does.
    const theme = getTheme();
    if (theme === 'light' || theme === 'dark') menu.setAttribute('theme', theme);
    else menu.removeAttribute('theme');
  };
  syncTheme();
  menu.dispose = onThemeChange(syncTheme);
  menu.addEventListener('signin', () => onSessionChange?.());
  menu.addEventListener('signout', () => onSessionChange?.());
  return menu;
}
