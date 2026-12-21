export const LANGUAGE_KEY = 'wandesk.lang'

export type Language =
  | 'zh-CN'
  | 'zh-TW'
  | 'en'
  | 'ja'
  | 'ko'
  | 'es'
  | 'fr'
  | 'de'
  | 'pt'
  | 'ru'

export interface LanguageOption {
  code: Language
  label: string
  nativeLabel: string
  intl: string
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'zh-CN', label: 'Chinese (Simplified)', nativeLabel: '简体中文', intl: 'zh-CN' },
  { code: 'zh-TW', label: 'Chinese (Traditional)', nativeLabel: '繁體中文', intl: 'zh-TW' },
  { code: 'en', label: 'English', nativeLabel: 'English', intl: 'en-US' },
  { code: 'ja', label: 'Japanese', nativeLabel: '日本語', intl: 'ja-JP' },
  { code: 'ko', label: 'Korean', nativeLabel: '한국어', intl: 'ko-KR' },
  { code: 'es', label: 'Spanish', nativeLabel: 'Español', intl: 'es-ES' },
  { code: 'fr', label: 'French', nativeLabel: 'Français', intl: 'fr-FR' },
  { code: 'de', label: 'German', nativeLabel: 'Deutsch', intl: 'de-DE' },
  { code: 'pt', label: 'Portuguese', nativeLabel: 'Português', intl: 'pt-BR' },
  { code: 'ru', label: 'Russian', nativeLabel: 'Русский', intl: 'ru-RU' },
]

const VALID_LANGS = new Set<string>(SUPPORTED_LANGUAGES.map((l) => l.code))

export function normalizeLanguage(raw: string | null | undefined): Language | null {
  if (!raw) return null
  const s = raw.trim()
  if (VALID_LANGS.has(s)) return s as Language
  const lower = s.toLowerCase()
  if (lower === 'zh' || lower === 'zh-cn' || lower === 'zh-hans' || lower === 'zh-sg') return 'zh-CN'
  if (lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-mo' || lower === 'zh-hant') return 'zh-TW'
  if (lower.startsWith('en')) return 'en'
  if (lower.startsWith('ja')) return 'ja'
  if (lower.startsWith('ko')) return 'ko'
  if (lower.startsWith('es')) return 'es'
  if (lower.startsWith('fr')) return 'fr'
  if (lower.startsWith('de')) return 'de'
  if (lower.startsWith('pt')) return 'pt'
  if (lower.startsWith('ru')) return 'ru'
  return null
}

export function detectLanguage(): Language {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY)
    if (saved && VALID_LANGS.has(saved)) return saved as Language
  } catch {}
  return normalizeLanguage(navigator.language) || 'en'
}

export function intlLocaleFor(lang: Language): string {
  return SUPPORTED_LANGUAGES.find((l) => l.code === lang)?.intl || 'en-US'
}
