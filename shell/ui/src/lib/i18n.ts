import enLocale from '../locales/en.json'

import type { Language } from './language'
export { detectLanguage, intlLocaleFor, SUPPORTED_LANGUAGES, type Language } from './language'

export type DesktopMessages = typeof enLocale.messages

type LocaleBundle = { messages: DesktopMessages; apps: Record<string, string[]> }

const LOADERS: Partial<Record<Language, () => Promise<{ default: LocaleBundle }>>> = {
  'zh-CN': () => import('../locales/zh-CN.json'),
  'zh-TW': () => import('../locales/zh-TW.json'),
  ja: () => import('../locales/ja.json'),
  ko: () => import('../locales/ko.json'),
  es: () => import('../locales/es.json'),
  fr: () => import('../locales/fr.json'),
  de: () => import('../locales/de.json'),
  pt: () => import('../locales/pt.json'),
  ru: () => import('../locales/ru.json'),
}

const BUNDLES: Partial<Record<Language, LocaleBundle>> = {
  en: enLocale,
}

const pendingLoads = new Map<Language, Promise<LocaleBundle>>()

export async function loadLocale(lang: Language): Promise<LocaleBundle> {
  const existing = BUNDLES[lang]
  if (existing) return existing
  const loader = LOADERS[lang]
  if (!loader) return enLocale
  let p = pendingLoads.get(lang)
  if (!p) {
    p = loader()
      .then((mod) => {
        const bundle = mod.default
        BUNDLES[lang] = bundle
        MESSAGES[lang] = bundle.messages
        return bundle
      })
      .catch(() => enLocale)
      .finally(() => {
        pendingLoads.delete(lang)
      })
    pendingLoads.set(lang, p)
  }
  return p
}

export const MESSAGES: Record<Language, DesktopMessages> = {
  'zh-CN': enLocale.messages,
  'zh-TW': enLocale.messages,
  en: enLocale.messages,
  ja: enLocale.messages,
  ko: enLocale.messages,
  es: enLocale.messages,
  fr: enLocale.messages,
  de: enLocale.messages,
  pt: enLocale.messages,
  ru: enLocale.messages,
}

export function appLocaleText(appId: string, lang: Language): { name: string; sub: string } {
  const pair = BUNDLES[lang]?.apps?.[appId] || BUNDLES.en?.apps?.[appId]
  if (pair) return { name: pair[0], sub: pair[1] }
  return { name: appId, sub: '' }
}

export function fmt(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`))
}

export type MessageKey = keyof DesktopMessages
export function t(lang: Language, key: MessageKey, values?: Record<string, string | number>) {
  const template = MESSAGES[lang][key]
  return values ? fmt(template, values) : template
}
export function translator(lang: Language) {
  return Object.assign((key: MessageKey, values?: Record<string, string | number>) => t(lang, key, values), {
    locale: lang,
  })
}
export function localized(value: Record<string, string>, lang: Language) {
  return value[lang] ?? value[lang.split('-')[0]] ?? value.en
}
