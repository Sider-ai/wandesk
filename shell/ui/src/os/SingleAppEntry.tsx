import { useEffect, useState } from 'react'
import { appById, appName, setDesktopCatalog } from '../apps/catalog'
import AppIcon from '../kit/AppIcon'
import BootScreen from '../kit/BootScreen'
import { desktopMe, fsApi, storeApi } from '../lib/api'
import { MESSAGES, type Language } from '../lib/i18n'
import type { DesktopMe, OpenWindow } from '../lib/types'
import { DesktopShell } from './DesktopShell'

export type SingleAppSession = { account: DesktopMe; window: OpenWindow }

export function SingleAppEntry({
  appId,
  lang,
  onLogout,
}: {
  appId: string
  lang: Language
  onLogout: () => void
}) {
  const m = MESSAGES[lang]
  const [session, setSession] = useState<SingleAppSession>()
  const [pendingInstall, setPendingInstall] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function open() {
      const account = await desktopMe()
      if (!active) return
      setDesktopCatalog(account.hosted_apps, account.miniapps, account.installed_apps)
      const app = appById(appId)
      if (!app) throw new Error(m.appUnavailable)
      document.title = appName(app, lang) + ' · Wandesk'
      if (!account.installed_apps.includes(appId)) {
        if (!app.listed) throw new Error(m.appUnavailable)
        setPendingInstall(true)
        return
      }
      const fileId = new URL(location.href).searchParams.get('file')
      // 仅按当前账户解析文件，应用链接不能替任意应用授予文件访问权。
      const file = fileId ? await fsApi.byId(fileId).catch(() => null) : null
      if (!active) return
      if (
        fileId &&
        (!file || (appId !== 'files' && !app.extensions.some((ext) => file.path.toLowerCase().endsWith(ext))))
      )
        throw new Error(m.fileUnavailable)
      setSession({
        account,
        window: {
          id: crypto.randomUUID(),
          appId,
          fileId: file?.id,
          filePath: file?.path,
          minimized: false,
          maximized: true,
          x: 0,
          y: 0,
          w: innerWidth,
          h: innerHeight,
          z: 20,
        },
      })
    }
    void open().catch((err) => {
      if (active) setError(err.message)
    })
    return () => {
      active = false
    }
  }, [appId, lang, m])

  async function install() {
    setBusy(true)
    try {
      await storeApi.install(appId)
      location.reload()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  if (session) return <DesktopShell single={session} onLogout={onLogout} />
  if (!pendingInstall && !error) return <BootScreen />
  return (
    <main className="boot-shell app-entry">
      {pendingInstall && (
        <>
          <AppIcon id={appId} size={64} />
          <strong>{appName(appId, lang)}</strong>
          <button className="boot-btn" disabled={busy} onClick={install}>
            {busy ? m.storeInstalling : m.storeInstall}
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <a href="/">{m.backToDesktop}</a>
    </main>
  )
}
