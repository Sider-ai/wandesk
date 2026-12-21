import { t } from '../lib/i18n'
import type { DesktopMessages } from '../lib/i18n'
import { type AppManifest, appById, appName, SYSTEM_APP_IDS } from '../apps/catalog'
import type { SettingsPage } from '../apps/settings/pages'
import { type Language } from '../lib/i18n'
import AppIcon from '../kit/AppIcon'
import { type DeskContextTarget } from './icons/DesktopIcons'
import type { FsEntry } from '../lib/types'
import type { ThemeMode } from '../apps/AppHost'

interface Props {
  copyAppLink: (id: string) => Promise<void>
  openAppInNewTab: (id: string, fileId?: string) => void
  lang: Language
  ctxTarget: DeskContextTarget & { source?: 'desktop' | 'launcher' | 'title'; fileId?: string }
  m: DesktopMessages
  hiddenSet: Set<string>
  launchApp: (
    appId: string,
    filePath?: string,
    opts?: { background?: boolean; reload?: boolean; fileId?: string },
  ) => string | undefined
  addToDesktop: (appId: string) => void
  closeOverlays: () => void
  hideFromDesktop: (appId: string) => void
  setConfirmDeleteApp: React.Dispatch<React.SetStateAction<AppManifest | null>>
  onOpenDesktopFile: (entry: FsEntry) => void
  onNewDesktopFolder: () => void
  onUploadDesktopFiles: () => void
  onRenameDesktopEntry: (entry: FsEntry) => void
  onDeleteDesktopEntry: (entry: FsEntry) => void
  refreshDesktopFiles: () => void
  isMobile: boolean
  hasVisibleWin: boolean
  peekedRef: React.MutableRefObject<string[]>
  refreshApps: () => void
  handlePeekDesktop: () => void
  setTheme: React.Dispatch<React.SetStateAction<ThemeMode>>
  isDark: boolean
  openSettings: (page?: SettingsPage) => void
}
export function ContextMenu({
  copyAppLink,
  openAppInNewTab,
  lang,
  ctxTarget,
  m,
  hiddenSet,
  launchApp,
  addToDesktop,
  closeOverlays,
  hideFromDesktop,
  setConfirmDeleteApp,
  onOpenDesktopFile,
  onNewDesktopFolder,
  onUploadDesktopFiles,
  onRenameDesktopEntry,
  onDeleteDesktopEntry,
  refreshDesktopFiles,
  isMobile,
  hasVisibleWin,
  peekedRef,
  refreshApps,
  handlePeekDesktop,
  setTheme,
  isDark,
  openSettings,
}: Props) {
  if (ctxTarget.kind === 'file' && ctxTarget.entry) {
    const entry = ctxTarget.entry
    return (
      <>
        <button
          type="button"
          className="mi"
          onClick={() => {
            closeOverlays()
            onOpenDesktopFile(entry)
          }}
        >
          <span>{t(lang, 'uiOpen')}</span>
        </button>
        <button
          type="button"
          className="mi"
          onClick={() => {
            closeOverlays()
            launchApp('files', entry.is_dir ? entry.path : '/Desktop', { reload: true })
          }}
        >
          <span>{t(lang, 'uiShowInFiles')}</span>
        </button>
        <button
          type="button"
          className="mi"
          onClick={() => {
            closeOverlays()
            onRenameDesktopEntry(entry)
          }}
        >
          <span>{m.rename}</span>
        </button>
        <hr />
        <button
          type="button"
          className="mi danger"
          onClick={() => {
            closeOverlays()
            onDeleteDesktopEntry(entry)
          }}
        >
          <span>{t(lang, 'uiDelete')}</span>
        </button>
      </>
    )
  }

  if (ctxTarget.kind === 'app' && ctxTarget.appId) {
    const appId = ctxTarget.appId
    const target = appById(appId)
    const openNewTab = (
      <button type="button" className="mi" onClick={() => openAppInNewTab(appId, ctxTarget.fileId)}>
        <span>{m.openNewTab}</span>
      </button>
    )
    const copyLink = (
      <button type="button" className="mi" onClick={() => copyAppLink(appId)}>
        <span>{m.copyAppLink}</span>
      </button>
    )
    if (ctxTarget.source === 'title') {
      return (
        <>
          {openNewTab}
          {copyLink}
        </>
      )
    }
    const canUninstall = target && !SYSTEM_APP_IDS.has(target.id)
    const isHidden = hiddenSet.has(appId)
    return (
      <>
        <button type="button" className="mi" onClick={() => launchApp(appId)}>
          <span>{t(lang, 'uiOpen')}</span>
        </button>
        {openNewTab}
        {copyLink}
        {isHidden ? (
          <button
            type="button"
            className="mi"
            onClick={() => {
              addToDesktop(appId)
              closeOverlays()
            }}
          >
            <span>{t(lang, 'uiAddToDesktop')}</span>
          </button>
        ) : (
          <button
            type="button"
            className="mi"
            onClick={() => {
              hideFromDesktop(appId)
              closeOverlays()
            }}
          >
            <span>{t(lang, 'uiRemoveFromDesktop')}</span>
          </button>
        )}
        {canUninstall && (
          <>
            <hr />
            <button
              type="button"
              className="mi danger"
              onClick={() => {
                closeOverlays()
                if (target) setConfirmDeleteApp(target)
              }}
            >
              <span>{target?.runtime === 'miniapp' ? t(lang, 'uiDeleteMiniApp') : t(lang, 'uiUninstallApp')}</span>
            </button>
          </>
        )}
      </>
    )
  }

  // 桌面空白处菜单
  const flipSubLeft = !isMobile && ctxTarget.x > window.innerWidth - 390
  const canPeek = hasVisibleWin || peekedRef.current.length > 0
  const createApps = ['documents', 'spreadsheet', 'presentation', 'notes'].filter((id) => Boolean(appById(id)))
  return (
    <>
      <button type="button" className="mi" onClick={() => launchApp('assistant')}>
        <span>{t(lang, 'uiOpenAIAssistant')}</span>
      </button>
      {!isMobile ? (
        <div className={`mi-sub-wrap${flipSubLeft ? ' flip-left' : ''}`}>
          <button type="button" className="mi" aria-haspopup="menu">
            <span>{t(lang, 'uiNew')}</span>
            <small>▸</small>
          </button>
          <div className="mi-sub" role="menu">
            <button
              type="button"
              className="mi"
              onClick={() => {
                closeOverlays()
                onNewDesktopFolder()
              }}
            >
              <AppIcon id="files" size={16} />
              <span>{m.newFolder}</span>
            </button>
            <hr />
            {createApps.map((id) => (
              <button key={id} type="button" className="mi" onClick={() => launchApp(id)}>
                <AppIcon id={id} size={16} />
                <span>{appName(id, lang)}</span>
              </button>
            ))}
            {createApps.length > 0 && <hr />}
            <button type="button" className="mi" onClick={() => launchApp('assistant')}>
              <AppIcon id="assistant" size={16} />
              <span>{t(lang, 'uiMiniAppWithAI')}</span>
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="mi"
          onClick={() => {
            closeOverlays()
            onNewDesktopFolder()
          }}
        >
          <span>{m.newFolder}</span>
        </button>
      )}
      <button
        type="button"
        className="mi"
        onClick={() => {
          closeOverlays()
          onUploadDesktopFiles()
        }}
      >
        <span>{t(lang, 'uiUploadFromDevice')}</span>
      </button>
      <hr />
      <button
        type="button"
        className="mi"
        onClick={() => {
          refreshApps()
          refreshDesktopFiles()
          closeOverlays()
        }}
      >
        <span>{t(lang, 'uiRefresh')}</span>
      </button>
      <button
        type="button"
        className="mi"
        disabled={!canPeek}
        onClick={() => {
          handlePeekDesktop()
          closeOverlays()
        }}
      >
        <span>
          {hasVisibleWin || !peekedRef.current.length ? t(lang, 'uiShowDesktop') : t(lang, 'uiRestoreWindows')}
        </span>
      </button>
      <hr />
      <button
        type="button"
        className="mi"
        onClick={() => {
          setTheme(isDark ? 'light' : 'dark')
          closeOverlays()
        }}
      >
        <span>{t(lang, 'uiDarkMode')}</span>
        <small>{isDark ? t(lang, 'uiOn') : t(lang, 'uiOff')}</small>
      </button>
      <button type="button" className="mi" onClick={() => openSettings('appearance')}>
        <span>{t(lang, 'uiSystemSettings')}</span>
      </button>
    </>
  )
}
