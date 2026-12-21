import {
  NATIVE_APPS,
  SYSTEM_APPS,
  SYSTEM_APP_IDS,
  type AppCategory,
  type AppManifest,
  type AppRuntime,
} from '@wandesk/shared/apps/catalog'
import { appLocaleText, MESSAGES, type Language } from '../lib/i18n'

export type { AppCategory, AppManifest, AppRuntime }
export type DesktopAppMeta = AppManifest

export { SYSTEM_APPS, SYSTEM_APP_IDS }

let apps = NATIVE_APPS
let appsById = new Map(apps.map((app) => [app.id, app]))
let installedAppIds = new Set<string>(SYSTEM_APP_IDS)

export function setInstalledAppIds(ids: string[]) {
  installedAppIds = new Set<string>([...SYSTEM_APP_IDS, ...ids])
}

export function isAppInstalled(id: string): boolean {
  return SYSTEM_APP_IDS.has(id) || installedAppIds.has(id)
}

export function setDesktopCatalog(hosted: AppManifest[], custom: AppManifest[], installed?: string[]) {
  apps = [...NATIVE_APPS, ...hosted, ...custom]
  appsById = new Map(apps.map((app) => [app.id, app]))
  if (installed) setInstalledAppIds(installed)
}

export function getAllApps(): DesktopAppMeta[] {
  return apps
}

export const APP_CATEGORIES: Array<{ id: 'all' | AppCategory; key: keyof (typeof MESSAGES)['en'] }> = [
  { id: 'all', key: 'catAll' },
  { id: 'office', key: 'catOffice' },
  { id: 'creative', key: 'catCreative' },
  { id: 'productivity', key: 'catProductivity' },
  { id: 'business', key: 'catBusiness' },
  { id: 'games', key: 'catGames' },
]

function localizedText(app: DesktopAppMeta | string, lang: Language, field: 'name' | 'sub') {
  const id = typeof app === 'string' ? app : app.id
  const meta = typeof app === 'string' ? appById(id) : app
  if (meta?.runtime === 'native') return appLocaleText(id, lang)[field]
  const labels = meta?.[field]
  return labels?.[lang] || labels?.[lang.split('-')[0]] || labels?.en || (field === 'name' ? id : '')
}

export function appName(app: DesktopAppMeta | string, lang: Language) {
  return localizedText(app, lang, 'name')
}

export function appSub(app: DesktopAppMeta | string, lang: Language) {
  return localizedText(app, lang, 'sub')
}

export function appById(id: string): DesktopAppMeta | undefined {
  return appsById.get(id)
}

export type FilePreviewKind = 'image' | 'json' | 'text' | 'audio' | 'video' | 'unknown'

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|ico|svg)$/i
const JSON_EXT_RE = /\.json$/i
const TEXT_EXT_RE =
  /\.(txt|md|markdown|csv|log|js|mjs|cjs|ts|tsx|jsx|css|scss|html?|xml|ya?ml|toml|ini|sh|py|sql|env)$/i
const AUDIO_EXT_RE = /\.(mp3|wav|ogg|m4a|flac|aac)$/i
const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v)$/i

/** Classify a file path for lightweight system Quick Look preview. */
export function filePreviewKind(filePath: string): FilePreviewKind {
  const lower = filePath.toLowerCase()
  if (IMAGE_EXT_RE.test(lower)) return 'image'
  if (JSON_EXT_RE.test(lower)) return 'json'
  if (TEXT_EXT_RE.test(lower)) return 'text'
  if (AUDIO_EXT_RE.test(lower)) return 'audio'
  if (VIDEO_EXT_RE.test(lower)) return 'video'
  return 'unknown'
}

/** Return the matching installed dedicated editor app for a file, or null if none (never blindly falls back to Notes or uninstalled apps). */
export function editorAppForFile(filePath: string): DesktopAppMeta | null {
  const lower = filePath.toLowerCase()
  for (const app of apps) {
    if (!isAppInstalled(app.id)) continue
    if (app.extensions.some((ext) => lower.endsWith(ext))) return app
  }
  return null
}

/**
 * Whether opening this file from Files should use the lightweight system Quick Look preview by default
 * instead of launching a heavy workstation app (e.g. Photo Studio for images, or Notes for JSON/unknown files).
 */
export function shouldQuickPreview(filePath: string): boolean {
  const lower = filePath.toLowerCase()
  // Heavy native office/CAD/design project files open directly in their dedicated apps
  if (
    /\.(docx|doc|rtf|xlsx|xls|pptx|ppt|pdf|psd|wb|excalidraw|glb|gltf|obj|blend|dxf|dwg|stl|step|stp|ics|vcf|eml)$/i.test(
      lower,
    )
  ) {
    return false
  }
  // Images, JSON, code, plain text, audio/video, and unknown binary files open in instant Quick Look
  return true
}

/** Internal app-storage paths hidden from the personal File Manager by default (like ~/Library/Application Support). */
const HIDDEN_ROOT_DIRS = new Set([
  '/whiteboard',
  '/expenses-data',
  '/contract-manager',
  '/hiring-data',
  '/spreadsheet',
  '/presentation',
])

export function isInternalAppDataPath(filePath: string): boolean {
  const lower = filePath.toLowerCase()
  const base = lower.split('/').pop() || ''
  if (base.startsWith('.')) return true
  if (HIDDEN_ROOT_DIRS.has(lower)) return true
  if (
    lower === '/notes/library.json' ||
    lower === '/notes/notebooks' ||
    lower === '/notes/pages' ||
    lower.startsWith('/notes/notebooks/') ||
    lower.startsWith('/notes/pages/')
  ) {
    return true
  }
  return false
}

export function appForFile(filePath: string): DesktopAppMeta {
  return editorAppForFile(filePath) || appById('files')!
}

export function isUserDocumentPath(filePath: string): boolean {
  const lower = filePath.toLowerCase()
  if (isInternalAppDataPath(lower) || lower.endsWith('.json')) return false
  return /\.(docx|doc|rtf|xlsx|xls|csv|pptx|ppt|pdf|md|txt|psd|png|jpg|jpeg|webp|svg|mp3|wav|mp4|webm|glb|gltf|obj|blend|dxf|dwg|stl|step|stp|wb|excalidraw|ics|vcf|eml)$/i.test(
    lower,
  )
}
