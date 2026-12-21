import { getPref } from '../env.js'

export const USER_MENU_TAG = 'wandesk-user-menu'

/** Whether <wandesk-user-menu> stands in for the app's own account button. */
export function hasUserMenu() {
  return (
    typeof window !== 'undefined' &&
    !!window.wandesk &&
    window.wandesk.env === 'web' &&
    !!(window.customElements && window.customElements.get(USER_MENU_TAG))
  )
}

export function userMenu({ onSessionChanged } = {}) {
  if (!hasUserMenu()) return null
  const menu = document.createElement(USER_MENU_TAG)
  syncTheme(menu)
  menu.addEventListener('signin', () => onSessionChanged && onSessionChanged())
  menu.addEventListener('signout', () => onSessionChanged && onSessionChanged())
  return menu
}

// The element and the app browser in it follow an explicit Light or Dark
// choice; left alone they follow the OS, as the app's System theme does. (The
// document's data-theme is no guide here: it always names the theme in effect.)
function syncTheme(menu) {
  const theme = getPref('theme')
  if (theme === 'light' || theme === 'dark') menu.setAttribute('theme', theme)
  else menu.removeAttribute('theme')
}

/** After the theme changed (see applyTheme): the element on screen follows. */
export function syncUserMenuTheme() {
  document.querySelectorAll(USER_MENU_TAG).forEach(syncTheme)
}
