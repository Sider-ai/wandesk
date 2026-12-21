import type { GlyphName } from '../../kit/UiKit'

interface Page {
  title: keyof import('../../lib/i18n').DesktopMessages
  icon: GlyphName
  color: string
  keywords: keyof import('../../lib/i18n').DesktopMessages
  parent?: 'desk' | 'account'
}

export const pages = {
  account: {
    title: 'uiAccount',
    icon: 'user',
    color: '#606773',
    keywords: 'uiGoogleEmailExportDownloadSignOut',
  },
  appearance: {
    title: 'uiAppearance',
    icon: 'side',
    color: '#25272d',
    keywords: 'uiThemeLightDarkSystem',
  },
  wallpaper: {
    title: 'uiWallpaper',
    icon: 'image',
    color: '#2aa5c9',
    keywords: 'uiBackgroundLive',
  },
  desk: {
    title: 'uiDesktopTaskbar',
    icon: 'grid',
    color: '#4f5bd5',
    keywords: 'uiIconsLayoutRestore',
  },
  apps: {
    title: 'uiApps',
    icon: 'bag',
    color: '#8a5cf6',
    keywords: 'uiStoreInstalledMiniAppsDelete',
  },
  files: {
    title: 'uiFilesStorage',
    icon: 'folder',
    color: '#3b9be8',
    keywords: 'uiDriveSearchIndex',
  },
  language: {
    title: 'uiLanguage',
    icon: 'globe',
    color: '#2f9e6b',
    keywords: 'uiNglishInterfaceLanguage',
  },
  about: {
    title: 'uiAbout',
    icon: 'info',
    color: '#858a94',
    keywords: 'uiOpenSourceNoticesPrivacyTermsReload',
  },
  icons: {
    title: 'uiDesktopIcons',
    icon: 'grid',
    color: '#4f5bd5',
    parent: 'desk',
    keywords: 'uiHideShowShortcuts',
  },
} satisfies Record<string, Page>

export type SettingsPage = keyof typeof pages
export type SettingsLocation = { page: SettingsPage | null; search: string }
export const pageIds = Object.keys(pages) as SettingsPage[]
export const parentOf = (id: SettingsPage) => (pages[id] as Page).parent
