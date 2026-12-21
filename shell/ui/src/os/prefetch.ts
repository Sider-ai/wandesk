// 桌面应用静默预取与共享词典预热（把“点击后等加载”变成“悬停预拉、点击秒开”）
import { appOrigin } from '@wandesk/shared/apps/origin'
import { appById } from '../apps/catalog'

const prefetchedApps = new Set<string>()
const prefetchedUrls = new Set<string>()
const hoverTimers = new Map<string, number>()

function addPrefetchLink(href: string, as?: string) {
  if (!href || prefetchedUrls.has(href)) return
  prefetchedUrls.add(href)
  const link = document.createElement('link')
  link.rel = 'prefetch'
  link.href = href
  if (as) link.as = as
  document.head.appendChild(link)
}

function resolveAssetUrl(raw: string, appBaseUrl: string): string | null {
  try {
    const u = new URL(raw, appBaseUrl)
    if (u.origin !== new URL(appBaseUrl).origin) return null
    return u.href
  } catch {
    return null
  }
}

export function prefetchAppNow(appId: string, platformBase: string) {
  if (!appId || prefetchedApps.has(appId)) return
  const meta = appById(appId)
  if (!meta || meta.runtime !== 'iframe') return
  prefetchedApps.add(appId)

  const base = appOrigin(platformBase,appId)
  const appUrl = `${base}/apps/${appId}/`
  void fetch(appUrl, { credentials: 'same-origin' })
    .then(async r => ({html:r.ok ? await r.text() : '',releaseUrl:r.url}))
    .then(({html,releaseUrl}) => {
      if (!html) return
      const urls: Array<{ href: string; as: string }> = []
      const scriptRe = /<script\b[^>]*\bsrc=["']([^"']+)["']/gi
      const linkRe = /<link\b[^>]*\brel=["'](?:stylesheet|modulepreload)["'][^>]*\bhref=["']([^"']+)["']|<link\b[^>]*\bhref=["']([^"']+)["'][^>]*\brel=["'](?:stylesheet|modulepreload)["']/gi
      let m: RegExpExecArray | null
      while ((m = scriptRe.exec(html)) && urls.length < 6) {
        const href = resolveAssetUrl(m[1], releaseUrl)
        if (href && !href.endsWith('/apps/wandesk-sdk.js')) urls.push({ href, as: 'script' })
      }
      while ((m = linkRe.exec(html)) && urls.length < 8) {
        const raw = m[1] || m[2]
        const href = resolveAssetUrl(raw, releaseUrl)
        if (href) urls.push({ href, as: raw.endsWith('.css') ? 'style' : 'script' })
      }
      for (const item of urls) addPrefetchLink(item.href, item.as)
    })
    .catch(() => {})
}

export function scheduleAppPrefetch(appId: string, platformBase: string, delayMs = 80) {
  if (prefetchedApps.has(appId)) return
  const meta = appById(appId)
  if (!meta || meta.runtime !== 'iframe') return
  cancelAppPrefetch(appId)
  const timer = window.setTimeout(() => {
    hoverTimers.delete(appId)
    prefetchAppNow(appId, platformBase)
  }, delayMs)
  hoverTimers.set(appId, timer)
}

export function cancelAppPrefetch(appId: string) {
  const timer = hoverTimers.get(appId)
  if (timer != null) {
    clearTimeout(timer)
    hoverTimers.delete(appId)
  }
}
