import { t } from '../../lib/i18n'
import { useMemo, useRef, useState } from 'react'
import { storeApi } from '../../lib/api'
import { APP_CATEGORIES, appName, appSub, getAllApps, type AppCategory, type DesktopAppMeta } from '../catalog'
import { type DesktopMessages, type Language } from '../../lib/i18n'
import AppIcon from '../../kit/AppIcon'
import { ConfirmDialog, Glyph, WinDialog, WinToast, type ToastState } from '../../kit/UiKit'

interface StoreAppProps {
  lang: Language
  m: DesktopMessages
  installedApps: string[]
  onInstalledChange: (next: string[]) => void
  onOpenApp: (appId: string) => void
}

type StoreTab = 'personal' | 'all' | 'installed' | AppCategory

export default function StoreApp({ lang, m, installedApps, onInstalledChange, onOpenApp }: StoreAppProps) {
  const [tab, setTab] = useState<StoreTab>('personal')
  const [rawSearch, setRawSearch] = useState('')
  const [search, setSearch] = useState('')
  const composingRef = useRef(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [failedOp, setFailedOp] = useState<{ app: DesktopAppMeta; mode: 'install' | 'uninstall' } | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [confirmUninstall, setConfirmUninstall] = useState<DesktopAppMeta | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)

  const installedSet = useMemo(() => new Set(installedApps), [installedApps])
  const catalog = useMemo(() => getAllApps().filter((app) => app.runtime === 'iframe'), [installedSet])
  const listed = useMemo(() => catalog.filter((app) => app.listed !== false), [catalog])
  const installed = useMemo(() => catalog.filter((app) => installedSet.has(app.id)), [catalog, installedSet])
  const tabApps = tab === 'installed' ? installed : listed
  const selectedApp = tabApps.find((app) => app.id === selectedId)

  const counts = useMemo(() => {
    const map: Record<string, number> = {
      all: listed.length,
      personal: listed.filter((app) => app.personal).length,
      installed: installed.length,
    }
    for (const app of listed) map[app.category] = (map[app.category] || 0) + 1
    return map
  }, [listed, installed])

  const query = search.trim().toLowerCase()

  const visibleApps = useMemo(() => {
    return tabApps.filter((app) => {
      if (!query) {
        if (tab === 'personal') return Boolean(app.personal)
        if (tab !== 'all' && tab !== 'installed' && app.category !== tab) return false
        return true
      }
      const locName = appName(app, lang).toLowerCase()
      const locSub = appSub(app, lang).toLowerCase()
      const exts = app.extensions.join(' ').toLowerCase()
      return (
        app.id.toLowerCase().includes(query) ||
        locName.includes(query) ||
        locSub.includes(query) ||
        exts.includes(query) ||
        app.name.en.toLowerCase().includes(query) ||
        app.name.zh.toLowerCase().includes(query)
      )
    })
  }, [tabApps, tab, query, lang])

  const sections = useMemo(() => {
    if (query) {
      return [{ id: 'search', title: t(lang, 'uiSearchResults'), apps: visibleApps }]
    }
    if (tab !== 'all') {
      const cat = APP_CATEGORIES.find((c) => c.id === tab)
      const title =
        tab === 'personal'
          ? t(lang, 'uiPersonalApps')
          : tab === 'installed'
            ? m.storeInstalledTab
            : cat
              ? m[cat.key]
              : m.catAll
      return [{ id: tab, title, apps: visibleApps }]
    }
    return APP_CATEGORIES.filter((c) => c.id !== 'all')
      .map((c) => ({
        id: c.id,
        title: m[c.key],
        apps: visibleApps.filter((a) => a.category === c.id),
      }))
      .filter((sec) => sec.apps.length > 0)
  }, [query, tab, visibleApps, lang, m])

  const showToast = (text: string, actionLabel?: string, onAction?: () => void) => {
    setToast({ id: Date.now(), text, actionLabel, onAction })
  }

  const handleInstall = async (app: DesktopAppMeta) => {
    if (busyId) return
    setBusyId(app.id)
    setFailedOp(null)
    try {
      const res = await storeApi.install(app.id)
      onInstalledChange(res.installed_apps)
      const name = appName(app, lang)
      showToast(t(lang, 'uiInstalled', { v0: name }), m.storeOpen, () => onOpenApp(app.id))
    } catch {
      setFailedOp({ app, mode: 'install' })
    } finally {
      setBusyId(null)
    }
  }

  const handleUninstall = async (app: DesktopAppMeta) => {
    if (busyId) return
    setBusyId(app.id)
    setFailedOp(null)
    try {
      const res = await storeApi.uninstall(app.id)
      onInstalledChange(res.installed_apps)
      setSelectedId(null)
      const name = appName(app, lang)
      showToast(t(lang, 'uiDeleted', { v0: name }))
    } catch {
      setFailedOp({ app, mode: 'uninstall' })
    } finally {
      setBusyId(null)
    }
  }

  const navItems: Array<{ id: StoreTab; label: string; count: number; sepAfter?: boolean }> = [
    { id: 'personal', label: t(lang, 'uiPersonal2'), count: counts.personal },
    { id: 'all', label: m.catAll, count: counts.all || 0 },
    { id: 'installed', label: m.storeInstalledTab, count: counts.installed || 0, sepAfter: true },
    ...APP_CATEGORIES.filter((c) => c.id !== 'all').map((c) => ({
      id: c.id as StoreTab,
      label: m[c.key],
      count: counts[c.id] || 0,
    })),
  ]

  const catLabel = (cat: AppCategory) => {
    const found = APP_CATEGORIES.find((c) => c.id === cat)
    return found ? m[found.key] : cat
  }

  return (
    <div className="sto">
      <div className="sto-top">
        <div className="search">
          <Glyph name="search" size={15} />
          <input
            type="search"
            className="inp"
            value={rawSearch}
            placeholder={m.storeSearch}
            onCompositionStart={() => {
              composingRef.current = true
            }}
            onCompositionEnd={(e) => {
              composingRef.current = false
              setSearch(e.currentTarget.value)
            }}
            onChange={(e) => {
              setRawSearch(e.target.value)
              if (!composingRef.current) setSearch(e.target.value)
            }}
          />
        </div>
      </div>

      <div className="sto-pills">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            className={tab === item.id && !query ? 'on' : ''}
            onClick={() => {
              setTab(item.id)
              setRawSearch('')
              setSearch('')
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="sto-body">
        <aside className="sto-side">
          {navItems.map((item) => (
            <div key={item.id}>
              <button
                type="button"
                className={tab === item.id && !query ? 'on' : ''}
                onClick={() => {
                  setTab(item.id)
                  setRawSearch('')
                  setSearch('')
                }}
              >
                <span>{item.label}</span>
                <em>{item.count}</em>
              </button>
              {item.sepAfter && <hr />}
            </div>
          ))}
        </aside>

        <div className="sto-main">
          {failedOp && (
            <div className="note">
              <span>
                {failedOp.mode === 'install'
                  ? t(lang, 'uiFailedToInstall', { v0: appName(failedOp.app, lang) })
                  : t(lang, 'uiFailedToUninstall', { v0: appName(failedOp.app, lang) })}
              </span>
              <button
                type="button"
                onClick={() =>
                  failedOp.mode === 'install' ? void handleInstall(failedOp.app) : void handleUninstall(failedOp.app)
                }
              >
                {t(lang, 'uiRetry')}
              </button>
            </div>
          )}

          {visibleApps.length === 0 ? (
            <div className="empty">
              <div className="dot">
                <Glyph name={query ? 'search' : 'bag'} size={22} />
              </div>
              <b>{query ? m.storeNoMatch : t(lang, 'uiNoInstalledApps')}</b>
              <p>
                {query
                  ? t(lang, 'uiTryADifferentKeywordOrBrowseByCategory')
                  : t(lang, 'uiBrowseAllAppsToInstallWhatYouNeed')}
              </p>
              {query ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setRawSearch('')
                    setSearch('')
                  }}
                >
                  {t(lang, 'uiClearSearch')}
                </button>
              ) : (
                <button type="button" className="btn pri" onClick={() => setTab('all')}>
                  {t(lang, 'uiBrowseAllApps')}
                </button>
              )}
            </div>
          ) : (
            sections.map((sec) => (
              <section key={sec.id} className="sto-sec">
                <h4>{sec.title}</h4>
                <div className="sto-grid">
                  {sec.apps.map((app) => {
                    const isInstalled = installedSet.has(app.id)
                    const isBusy = busyId === app.id
                    return (
                      <div key={app.id} className="sto-card" onClick={() => setSelectedId(app.id)}>
                        <AppIcon id={app.id} size={44} />
                        <div>
                          <b>{appName(app, lang)}</b>
                          <small>{appSub(app, lang)}</small>
                        </div>
                        <div onClick={(e) => e.stopPropagation()}>
                          {isBusy ? (
                            <button type="button" className="btn" disabled>
                              <span className="spinner" style={{ width: 12, height: 12 }} />
                            </button>
                          ) : isInstalled ? (
                            tab === 'installed' ? (
                              <button type="button" className="btn danger" onClick={() => setConfirmUninstall(app)}>
                                {m.storeUninstall}
                              </button>
                            ) : (
                              <button type="button" className="btn" onClick={() => onOpenApp(app.id)}>
                                {m.storeOpen}
                              </button>
                            )
                          ) : (
                            <button
                              type="button"
                              className="btn pri"
                              disabled={!!busyId}
                              onClick={() => void handleInstall(app)}
                            >
                              {m.storeInstall}
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      </div>

      {/* 应用详情弹窗（去掉 APP.md 源码，改展示三项事实与两句对助手说） */}
      <WinDialog
        open={!!selectedApp}
        title={selectedApp ? appName(selectedApp, lang) : ''}
        onClose={() => setSelectedId(null)}
        footer={
          selectedApp ? (
            installedSet.has(selectedApp.id) ? (
              <>
                <button
                  type="button"
                  className="btn danger"
                  disabled={!!busyId}
                  onClick={() => setConfirmUninstall(selectedApp)}
                >
                  {m.storeUninstall}
                </button>
                <button
                  type="button"
                  className="btn pri"
                  onClick={() => {
                    onOpenApp(selectedApp.id)
                    setSelectedId(null)
                  }}
                >
                  {m.storeOpen}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn pri"
                disabled={!!busyId}
                onClick={() => void handleInstall(selectedApp)}
              >
                {busyId === selectedApp.id ? m.storeInstalling : m.storeInstall}
              </button>
            )
          ) : null
        }
      >
        {selectedApp && (
          <>
            <div className="sto-det-head">
              <AppIcon id={selectedApp.id} size={56} />
              <div>
                <b>{appName(selectedApp, lang)}</b>
                <small>{appSub(selectedApp, lang)}</small>
              </div>
            </div>

            <dl className="sto-facts">
              <dt>{t(lang, 'uiCategory2')}</dt>
              <dd>{catLabel(selectedApp.category)}</dd>
              <dt>{t(lang, 'uiFileTypes')}</dt>
              <dd>
                {selectedApp.extensions.length ? selectedApp.extensions.join('  ') : t(lang, 'uiCreateInsideApp')}
              </dd>
              <dt>{t(lang, 'uiPrice')}</dt>
              <dd>{t(lang, 'uiFree')}</dd>
            </dl>

            <div className="sto-prompts">
              <h6>{t(lang, 'uiTryAskingAssistant')}</h6>
              {[
                t(lang, 'uiCreateANewItemIn', { v0: appName(selectedApp, lang) }),
                t(lang, 'uiOpenAndOrganizeRecentItems', { v0: appName(selectedApp, lang) }),
              ].map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  onClick={() => {
                    if (!installedSet.has(selectedApp.id)) {
                      showToast(t(lang, 'uiInstallFirst', { v0: appName(selectedApp, lang) }))
                      return
                    }
                    setSelectedId(null)
                    onOpenApp('assistant')
                  }}
                >
                  <Glyph name="spark" size={14} />
                  <span>{phrase}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </WinDialog>

      <ConfirmDialog
        open={!!confirmUninstall}
        title={confirmUninstall ? t(lang, 'uiUninstall', { v0: appName(confirmUninstall, lang) }) : ''}
        message={t(lang, 'uiThisPermanentlyDeletesTheAppAndItsPrivate')}
        confirmLabel={m.storeUninstall}
        cancelLabel={t(lang, 'uiCancel')}
        danger
        onConfirm={() => {
          if (confirmUninstall) void handleUninstall(confirmUninstall)
        }}
        onClose={() => setConfirmUninstall(null)}
      />

      <WinToast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  )
}

export function NativeApp({ ctx }: import('../AppHost').AppHostProps) {
  return (
    <StoreApp
      lang={ctx.lang}
      m={ctx.m}
      installedApps={ctx.installedApps}
      onInstalledChange={ctx.onInstalledChange}
      onOpenApp={(appId) => ctx.onOpenApp(appId)}
    />
  )
}
