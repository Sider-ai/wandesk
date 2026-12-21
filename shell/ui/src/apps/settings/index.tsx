import { t } from '../../lib/i18n'
import { useRef, useState, type ReactNode } from 'react'
import { storeApi } from '../../lib/api'
import { SUPPORTED_LANGUAGES, type DesktopMessages, type Language } from '../../lib/i18n'
import type { DesktopMe } from '../../lib/types'
import type { WallpaperId } from '../../os/wallpapers'
import { ConfirmDialog, Glyph, WinToast, type ToastState } from '../../kit/UiKit'
import AppIcon from '../../kit/AppIcon'
import { appName } from '../catalog'
import type { ThemeMode } from '../AppHost'
import { Appearance, Wallpapers } from './Appearance'
import { ModelProviderSettings } from './ModelProviderSettings'
import FileSettings from './FileSettings'
import { pages, pageIds, parentOf, type SettingsPage, type SettingsLocation } from './pages'
import './settings.css'

interface Props {
  lang: Language
  setLang: (value: Language) => void
  theme: ThemeMode
  setTheme: (value: ThemeMode) => void
  isDark: boolean
  wallpaper: WallpaperId
  setWallpaper: (value: WallpaperId) => void
  me: DesktopMe | null
  m: DesktopMessages
  location: SettingsLocation
  onNavigate: (location: SettingsLocation) => void
  onResetLayout: () => Promise<void>
  onOpenApp: (id: string) => void
  installedApps: string[]
  hiddenApps: ReadonlySet<string>
  onShowIcon: (id: string, visible: boolean) => void
  onInstalledChange: (next: string[]) => void
  initialOrder?: { id: string; cancelled: boolean } | null
  onClearInitialOrder?: () => void
  onHostAction: (action: 'reload' | 'logout' | 'navigate', url?: string) => void
}

function PageRow({ children, onClick, value }: { children: ReactNode; onClick: () => void; value?: ReactNode }) {
  return (
    <button type="button" className="set-row" onClick={onClick}>
      <b>{children}</b>
      <span className="settings-end">
        {value}
        <Glyph name="chev" />
      </span>
    </button>
  )
}

function PageIcon({ page }: { page: SettingsPage }) {
  return (
    <span className="settings-badge" style={{ background: pages[page].color }}>
      <Glyph name={pages[page].icon} size={16} />
    </span>
  )
}

interface Confirmation {
  title: string
  message: string
  label: string
  run: () => Promise<void>
}

export default function SettingsApp(props: Props) {
  const { lang, m, me, location, onNavigate } = props
  const title = (id: SettingsPage) =>
    id === 'account'
      ? (lang.startsWith('zh') ? 'AI 模型（BYOK）' : 'AI Model (BYOK)')
      : t(lang, pages[id].title)
  const current = location.page ?? 'account'
  const parent = parentOf(current)
  const query = location.search.trim().toLowerCase()
  const user = me?.user
  const name = user?.name || user?.email || 'Wandesk'
  const avatar = (size: string) => (
    <span className={'settings-avatar ' + size}>{Array.from(name)[0].toUpperCase()}</span>
  )
  const go = (page: SettingsPage | null) => onNavigate({ page, search: '' })
  const results = pageIds.filter((id) =>
    [title(id), t(lang, pages[id].keywords)].join(' ').toLowerCase().includes(query),
  )
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  const pending = useRef(false)
  const notice = (text: string) => setToast({ id: Date.now(), text })

  async function confirm() {
    if (!confirmation || pending.current) return
    pending.current = true
    try {
      await confirmation.run()
      setConfirmation(null)
    } catch (error) {
      notice((error as Error).message)
    } finally {
      pending.current = false
    }
  }

  function searchResults() {
    return (
      <div className="set-box">
        {results.length ? (
          results.map((id) => (
            <PageRow key={id} onClick={() => go(id)} value={parentOf(id) && title(parentOf(id)!)}>
              {title(id)}
            </PageRow>
          ))
        ) : (
          <p className="settings-empty">{t(lang, 'uiNoMatchingSettings')}</p>
        )}
      </div>
    )
  }

  function content() {
    switch (current) {
      case 'appearance':
        return <Appearance theme={props.theme} setTheme={props.setTheme} lang={lang} />
      case 'wallpaper':
        return <Wallpapers value={props.wallpaper} onChange={props.setWallpaper} dark={props.isDark} lang={lang} />
      case 'account':
        return <ModelProviderSettings lang={lang}/>
      case 'language':
        return (
          <div className="set-box">
            <label className="set-row">
              <b>{m.settingsLanguage}</b>
              <select
                className="settings-select"
                value={lang}
                onChange={(e) => props.setLang(e.target.value as Language)}
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeLabel}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )
      case 'desk':
        return (
          <div className="set-box">
            <PageRow
              onClick={() => go('icons')}
              value={props.installedApps.filter((id) => !props.hiddenApps.has(id)).length}
            >
              {title('icons')}
            </PageRow>
            <div className="set-row">
              <div>
                <b>{m.deskLayout}</b>
              </div>
              <button
                className="btn"
                onClick={() =>
                  void props
                    .onResetLayout()
                    .then(() => notice(t(lang, 'uiDesktopLayoutRestored')))
                    .catch((err) => notice(err.message))
                }
              >
                {m.restoreDefault}
              </button>
            </div>
          </div>
        )
      case 'icons':
        return (
          <div className="set-box">
            {props.installedApps.map((id) => (
              <div className="set-row" key={id}>
                <AppIcon id={id} size={28} />
                <div>
                  <b>{appName(id, lang)}</b>
                </div>
                <button
                  role="switch"
                  aria-label={appName(id, lang)}
                  aria-checked={!props.hiddenApps.has(id)}
                  className="settings-toggle"
                  onClick={() => props.onShowIcon(id, props.hiddenApps.has(id))}
                />
              </div>
            ))}
          </div>
        )
      case 'files':
        return <FileSettings lang={lang} openFiles={() => props.onOpenApp('files')} />
      case 'apps':
        return (
          <>
            <div className="set-box">
              <PageRow value={props.installedApps.length} onClick={() => props.onOpenApp('store')}>
                {t(lang, 'uiInstalledApps')}
              </PageRow>
            </div>
            <section className="set-sec">
              <h3>{t(lang, 'uiMyMiniApps')}</h3>
              <div className="set-box">
                {me?.miniapps.length ? (
                  me.miniapps.map((app) => (
                    <div className="set-row" key={app.id}>
                      <AppIcon id={app.id} size={28} />
                      <div>
                        <b>{appName(app, lang)}</b>
                      </div>
                      <button
                        className="btn"
                        onClick={() =>
                          setConfirmation({
                            title: t(lang, 'uiDeleteMiniApp2'),
                            message: t(lang, 'uiThisWillDelete') + appName(app, lang) + t(lang, 'uiAndItsAppData'),
                            label: t(lang, 'uiDelete'),
                            run: async () => {
                              const res = await storeApi.uninstall(app.id)
                              props.onInstalledChange(res.installed_apps)
                            },
                          })
                        }
                      >
                        {t(lang, 'uiDelete')}
                      </button>
                    </div>
                  ))
                ) : (
                  <p className="settings-empty">{t(lang, 'uiNoMiniAppsYet')}</p>
                )}
              </div>
            </section>
          </>
        )
      case 'about':
        return (
          <>
            <div className="set-box settings-profile">
              <AppIcon id="assistant" size={44} />
              <b>Wandesk</b>
            </div>
            <div className="set-box">
              {(
                [
                  ['/open-source.html', t(lang, 'uiOpenSourceNotices')],
                  ['/privacy.html', t(lang, 'uiPrivacy')],
                  ['/terms.html', t(lang, 'uiTermsOfService')],
                ] as const
              ).map(([href, label]) => (
                <a className="set-row" key={href} href={href} target="_blank" rel="noopener noreferrer">
                  <b>{label}</b>
                  <Glyph name="ext" />
                </a>
              ))}
            </div>
            <div className="set-box">
              <PageRow onClick={() => props.onHostAction('reload')}>{m.reloadDesktop}</PageRow>
            </div>
          </>
        )
    }
  }

  return (
    <div className="settings-shell">
      <div className="settings-layout" data-detail={location.page !== null && !query}>
        <aside className="settings-side">
          <label className="settings-find">
            <Glyph name="search" size={15} />
            <input
              type="search"
              value={location.search}
              placeholder={t(lang, 'uiSearchSettings')}
              aria-label={t(lang, 'uiSearchSettings')}
              onChange={(e) => onNavigate({ ...location, search: e.target.value })}
            />
          </label>
          <nav aria-label={t(lang, 'uiSettingsCategories')}>
            {pageIds
              .filter((id) => !parentOf(id))
              .map((id) => (
                <button
                  type="button"
                  key={id}
                  aria-current={!query && (parent ?? current) === id ? 'page' : undefined}
                  onClick={() => go(id)}
                >
                  {id === 'account' ? (
                    <>
                      {avatar('')}
                      <span>
                        <b>{name}</b>
                        <small>{title(id)}</small>
                      </span>
                    </>
                  ) : (
                    <>
                      <PageIcon page={id} />
                      <span>{title(id)}</span>
                    </>
                  )}
                </button>
              ))}
          </nav>
          {query && <div className="settings-mobile-results">{searchResults()}</div>}
        </aside>
        <main className="settings-pane" key={query ? 'search' : current}>
          <header className="settings-heading">
            <button className="settings-back" aria-label={t(lang, 'uiBack2')} onClick={() => go(parent ?? null)}>
              <Glyph name="back" />
            </button>
            {parent && !query && (
              <button className="settings-crumb" onClick={() => go(parent)}>
                {title(parent)}
                <Glyph name="chev" />
              </button>
            )}
            <h2>{query ? t(lang, 'uiSearchResults') : title(current)}</h2>
          </header>
          {query ? searchResults() : content()}
        </main>
      </div>
      <ConfirmDialog
        open={!!confirmation}
        danger
        title={confirmation?.title ?? ''}
        message={confirmation?.message ?? ''}
        confirmLabel={confirmation?.label ?? ''}
        cancelLabel={t(lang, 'uiCancel')}
        onConfirm={() => void confirm()}
        onClose={() => {
          if (!pending.current) setConfirmation(null)
        }}
      />
      <WinToast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  )
}

export function NativeApp({ ctx }: import('../AppHost').AppHostProps) {
  return (
    <SettingsApp
      lang={ctx.lang}
      setLang={ctx.setLang}
      theme={ctx.theme}
      setTheme={ctx.setTheme}
      isDark={ctx.isDark}
      wallpaper={ctx.wallpaper}
      setWallpaper={ctx.setWallpaper}
      me={ctx.me}
      m={ctx.m}
      location={ctx.settingsLocation}
      onNavigate={ctx.setSettingsLocation}
      installedApps={ctx.installedApps}
      onInstalledChange={ctx.onInstalledChange}
      hiddenApps={ctx.hiddenApps}
      onShowIcon={ctx.onShowIcon}
      onOpenApp={ctx.onOpenApp}
      onResetLayout={ctx.onResetLayout}
      initialOrder={ctx.initialOrder}
      onClearInitialOrder={ctx.onClearInitialOrder}
      onHostAction={ctx.onHostAction}
    />
  )
}
