import type { DesktopMessages, Language } from '../lib/i18n'
import { appById, appName } from '../apps/catalog'
import type { OpenWindow } from '../lib/types'
import AppIcon from '../kit/AppIcon'
import { cancelAppPrefetch, scheduleAppPrefetch } from './prefetch'

interface Props {
  launcherOpen: boolean
  m: DesktopMessages
  setCtxOpen: React.Dispatch<React.SetStateAction<boolean>>
  setLauncherOpen: React.Dispatch<React.SetStateAction<boolean>>
  setSearch: React.Dispatch<React.SetStateAction<string>>
  launcherInputRef: React.RefObject<HTMLInputElement>
  dockAppIds: string[]
  windows: OpenWindow[]
  activeWin: OpenWindow | null
  lang: Language
  platformBase: string
  launchApp: (
    appId: string,
    filePath?: string,
    opts?: { background?: boolean; reload?: boolean; fileId?: string },
  ) => string | undefined
  minimizeWindow: (id: string) => void
  focusWindow: (id: string) => void
  timeStr: string
  dateStr: string
  weekdayStr: string
  mobileActiveTab: '' | 'wins' | 'home' | 'ai'
  closeOverlays: () => void
  minAll: () => void
  setMobileSheet: React.Dispatch<React.SetStateAction<'wins' | 'desk-menu' | null>>
  visionOpen: boolean
  visionRunning: boolean
  onToggleVision: () => void
}
export function Taskbar({
  launcherOpen,
  m,
  setCtxOpen,
  setLauncherOpen,
  setSearch,
  launcherInputRef,
  dockAppIds,
  windows,
  activeWin,
  lang,
  platformBase,
  launchApp,
  minimizeWindow,
  focusWindow,
  timeStr,
  dateStr,
  weekdayStr,
  mobileActiveTab,
  closeOverlays,
  minAll,
  setMobileSheet,
  visionOpen,
  visionRunning,
  onToggleVision,
}: Props) {
  return (
    <>
      {/* PC 通栏底部任务栏 */}
      <nav id="bar" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          id="start"
          className={launcherOpen ? 'on' : ''}
          title={m.startApps}
          onClick={() => {
            setCtxOpen(false)
            setLauncherOpen((v) => {
              const next = !v
              if (next) {
                setSearch('')
                setTimeout(() => launcherInputRef.current?.focus(), 40)
              }
              return next
            })
          }}
        >
          <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
            <rect x="0.5" y="0.5" width="10.2" height="10.2" rx="2.6" />
            <rect x="13.3" y="0.5" width="10.2" height="10.2" rx="2.6" />
            <rect x="0.5" y="13.3" width="10.2" height="10.2" rx="2.6" />
            <rect x="13.3" y="13.3" width="10.2" height="10.2" rx="2.6" />
          </svg>
        </button>

        <div id="apps">
          {dockAppIds.map((id) => {
            const meta = appById(id)
            if (!meta) return null
            const mine = windows.filter((w) => w.appId === id)
            const isRun = mine.length > 0
            const isAct = !!activeWin && activeWin.appId === id
            return (
              <button
                key={id}
                type="button"
                className={`d ${isRun ? 'run' : ''} ${isAct ? 'act' : ''}`}
                data-n={appName(meta, lang)}
                onMouseEnter={() => scheduleAppPrefetch(id, platformBase)}
                onMouseLeave={() => cancelAppPrefetch(id)}
                onClick={() => {
                  if (!mine.length) return launchApp(id)
                  if (activeWin && activeWin.appId === id && mine.length === 1) return minimizeWindow(activeWin.id)
                  const idx = activeWin ? mine.findIndex((w) => w.id === activeWin.id) : -1
                  focusWindow(mine[(idx + 1) % mine.length].id)
                }}
              >
                <AppIcon id={id} size={30} />
              </button>
            )
          })}
        </div>

        <div id="tray">
          <button type="button" className="t clock" id="t-clock" onClick={() => launchApp('calendar')}>
            <b>{timeStr}</b>
            <span>
              {dateStr} {weekdayStr}
            </span>
          </button>
          <span className="tray-sep" aria-hidden="true" />
          <button
            type="button"
            id="t-vision"
            className={`vision-trigger ${visionOpen ? 'open' : ''} ${visionRunning ? 'running' : ''}`}
            title={m.visionButton}
            aria-label={m.visionButton}
            onClick={(e) => {
              e.stopPropagation()
              onToggleVision()
            }}
          >
            <span className="vision-orb" aria-hidden="true" />
          </button>
        </div>
      </nav>

      {/* 移动端 3 键极简底栏：桌面 · 助理 · 窗口 */}
      <nav id="mbar" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          data-m="home"
          className={mobileActiveTab === 'home' ? 'on' : ''}
          onClick={() => {
            closeOverlays()
            minAll()
          }}
        >
          <svg
            viewBox="0 0 24 24"
            width="22"
            height="22"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5z" />
          </svg>
          <span>{m.backHome}</span>
        </button>

        <button
          type="button"
          data-m="ai"
          className={mobileActiveTab === 'ai' ? 'on' : ''}
          onClick={() => {
            closeOverlays()
            launchApp('assistant')
          }}
        >
          <i className="ring" />
          <span>{appName('assistant', lang)}</span>
        </button>

        <button
          type="button"
          data-m="wins"
          className={mobileActiveTab === 'wins' ? 'on' : ''}
          onClick={() => {
            setLauncherOpen(false)
            setMobileSheet((cur) => (cur === 'wins' ? null : 'wins'))
          }}
        >
          <svg
            viewBox="0 0 24 24"
            width="22"
            height="22"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="4" y="7" width="12" height="12" rx="2.5" />
            <path d="M8 7V5.5A2.5 2.5 0 0 1 10.5 3H18.5A2.5 2.5 0 0 1 21 5.5V13.5A2.5 2.5 0 0 1 18.5 16H16" />
          </svg>
          {windows.length > 0 && <em>{windows.length}</em>}
          <span>{m.tasks}</span>
        </button>
      </nav>
    </>
  )
}
