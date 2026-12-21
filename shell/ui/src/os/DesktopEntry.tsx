import { appEntryPath } from '@wandesk/shared/apps/entry'
import { SingleAppEntry } from './SingleAppEntry'
import { useEffect, useState, type Ref } from 'react'
import { detectLanguage, loadLocale } from '../lib/i18n'
import BootScreen from '../kit/BootScreen'
import { DesktopShell } from './DesktopShell'
import './os.css'
import '../kit/ui.css'

export default function DesktopEntry({ onLogout, onReady }: { onLogout: () => void; onReady?: Ref<HTMLDivElement> }) {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let alive = true
    void loadLocale(detectLanguage()).finally(() => {
      if (alive) setReady(true)
    })
    return () => {
      alive = false
    }
  }, [])

  if (!ready) return <BootScreen />

  const appId = appEntryPath.exec(location.pathname)?.[1]
  if (appId) return <SingleAppEntry appId={appId} lang={detectLanguage()} onLogout={onLogout} />
  return <DesktopShell onLogout={onLogout} onReady={onReady} />
}
