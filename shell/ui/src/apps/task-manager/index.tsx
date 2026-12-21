import { t } from '../../lib/i18n'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fsApi, tasksApi } from '../../lib/api'
import { appById, appName } from '../catalog'
import { intlLocaleFor, type DesktopMessages, type Language } from '../../lib/i18n'
import type { FsEntry, TaskItem, TaskSummary } from '../../lib/types'
import AppIcon from '../../kit/AppIcon'
import MarkdownView from '../../kit/MarkdownView'
import {
  calcMenuPos,
  ConfirmDialog,
  explainError,
  fmtDurationSec,
  fmtSmartTime,
  Glyph,
  WinMenu,
  WinToast,
  type MenuEntry,
  type ToastState,
} from '../../kit/UiKit'

interface TasksAppProps {
  lang: Language
  m: DesktopMessages
  onOpenApp: (appId: string) => void
  onOpenFile: (entry: FsEntry) => void
}

function dayGroupLabel(ts: number, lang: Language): string {
  const d = new Date(ts)
  const now = new Date()
  const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (ts >= today0) return t(lang, 'uiToday')
  if (ts >= today0 - 86400000) return t(lang, 'uiYesterday2')
  return d.toLocaleDateString(intlLocaleFor(lang), { month: 'short', day: 'numeric' })
}

export default function TasksApp({ lang, m, onOpenApp, onOpenFile }: TasksAppProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [items, setItems] = useState<TaskItem[]>([])
  const [summary, setSummary] = useState<TaskSummary>({
    total: 0,
    running: 0,
    completed: 0,
    failed: 0,
    total_credits: 0,
  })
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [statusFilter, setStatusFilter] = useState<string>('')
  const [appFilter, setAppFilter] = useState<string>('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [expandPrompt, setExpandPrompt] = useState(false)
  const [nowTick, setNowTick] = useState(() => Date.now())
  const [menuState, setMenuState] = useState<{ pos: { left: number; top: number }; items: MenuEntry[] } | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<TaskItem | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true)
      try {
        const res = await tasksApi.list({
          status: statusFilter || undefined,
          appId: appFilter || undefined,
          limit: 120,
        })
        const list = res.tasks || []
        setItems(list)
        setSummary(res.summary)
        setLoadFailed(false)
        setSelectedId((cur) => {
          if (cur && list.some((t) => t.id === cur)) return cur
          return window.innerWidth > 640 ? list[0]?.id || null : null
        })
      } catch {
        setLoadFailed(true)
      } finally {
        if (!quiet) setLoading(false)
      }
    },
    [statusFilter, appFilter],
  )

  useEffect(() => {
    void load(false)
  }, [load])

  useEffect(() => {
    const interval = summary.running > 0 ? 3000 : 12000
    const id = window.setInterval(() => void load(true), interval)
    return () => clearInterval(id)
  }, [summary.running, load])

  useEffect(() => {
    if (summary.running <= 0) return
    const id = window.setInterval(() => setNowTick(Date.now()), 1000)
    return () => clearInterval(id)
  }, [summary.running])

  useEffect(() => {
    setExpandPrompt(false)
  }, [selectedId])

  const selected = useMemo(() => items.find((t) => t.id === selectedId) || null, [items, selectedId])

  const appOptions = useMemo(() => [...new Set(items.map((t) => t.app_id))].sort(), [items])

  const grouped = useMemo(() => {
    const groups: Array<{ day: string; items: TaskItem[] }> = []
    for (const item of items) {
      const day = dayGroupLabel(item.created_at, lang)
      const last = groups[groups.length - 1]
      if (last && last.day === day) last.items.push(item)
      else groups.push({ day, items: [item] })
    }
    return groups
  }, [items, lang])

  const hasFilters = !!(statusFilter || appFilter)
  const isTotallyEmpty = !loading && !loadFailed && summary.total === 0 && !hasFilters

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setToast({ id: Date.now(), text: t(lang, 'uiCopied') })
    } catch {}
  }

  const handleDelete = async (item: TaskItem) => {
    try {
      await tasksApi.del(item.id)
      setToast({ id: Date.now(), text: t(lang, 'uiActivityDeleted') })
      await load(true)
    } catch {}
  }

  const handleClearFinished = async () => {
    try {
      await tasksApi.clearFinished()
      setToast({ id: Date.now(), text: t(lang, 'uiClearedFinishedActivity') })
      await load(true)
    } catch {}
  }

  const openAppFilterMenu = (anchor: HTMLElement) => {
    const entries: MenuEntry[] = [
      {
        label: m.activityAllApps,
        checked: !appFilter,
        onClick: () => setAppFilter(''),
      },
      ...(appOptions.length ? [{ kind: 'sep' as const }] : []),
      ...appOptions.map((id) => ({
        label: appName(id, lang),
        iconNode: <AppIcon id={appById(id) ? id : 'assistant'} size={18} />,
        checked: appFilter === id,
        onClick: () => setAppFilter(id),
      })),
    ]
    setMenuState({ pos: calcMenuPos(anchor, rootRef.current, 190, 260), items: entries })
  }

  const openMoreMenu = (anchor: HTMLElement) => {
    const entries: MenuEntry[] = [
      {
        label: m.activityRefresh,
        icon: 'reload',
        onClick: () => void load(false),
      },
      {
        label: m.activityClear,
        icon: 'trash',
        danger: true,
        disabled: summary.completed + summary.failed === 0,
        onClick: () => setConfirmClear(true),
      },
    ]
    setMenuState({ pos: calcMenuPos(anchor, rootRef.current, 176, 100), items: entries })
  }

  const openDetailMenu = (anchor: HTMLElement, item: TaskItem) => {
    const entries: MenuEntry[] = [
      {
        label: t(lang, 'uiOpen2', { v0: appName(item.app_id, lang) }),
        icon: 'ext',
        onClick: () => onOpenApp(item.app_id),
      },
      ...(item.output_preview
        ? [
            {
              label: t(lang, 'uiCopyResult'),
              icon: 'copy' as const,
              onClick: () => void handleCopy(item.output_preview || ''),
            },
          ]
        : []),
      { kind: 'sep' },
      {
        label: t(lang, 'uiDelete'),
        icon: 'trash',
        danger: true,
        disabled: item.status === 'running',
        onClick: () => setConfirmDelete(item),
      },
    ]
    setMenuState({ pos: calcMenuPos(anchor, rootRef.current, 184, 150), items: entries })
  }

  return (
    <div ref={rootRef} className={`act-app ${selected ? 'has-sel' : ''}`}>
      <header className="act-bar">
        {!isTotallyEmpty && (
          <>
            <div className="seg">
              {[
                { id: '', label: m.activityAllStatus, n: summary.total },
                { id: 'running', label: m.activityRunning, n: summary.running },
                { id: 'completed', label: m.activityCompleted, n: summary.completed },
                { id: 'failed', label: m.activityFailed, n: summary.failed },
              ].map((item) => (
                <button
                  key={item.id || 'all'}
                  type="button"
                  className={statusFilter === item.id ? 'on' : ''}
                  onClick={() => setStatusFilter(item.id)}
                >
                  <span>{item.label}</span>
                  {item.n > 0 && <em>{item.n}</em>}
                </button>
              ))}
            </div>

            <button type="button" className="btn ghost" onClick={(e) => openAppFilterMenu(e.currentTarget)}>
              {appFilter ? <AppIcon id={appFilter} size={16} /> : null}
              <span>{appFilter ? appName(appFilter, lang) : m.activityAllApps}</span>
              <Glyph name="chevd" size={14} />
            </button>


            <button
              type="button"
              className="ico"
              aria-label={t(lang, 'uiMore')}
              onClick={(e) => openMoreMenu(e.currentTarget)}
            >
              <Glyph name="more" size={16} />
            </button>
          </>
        )}
      </header>

      {loadFailed ? (
        <div className="empty">
          <div className="dot">
            <Glyph name="alert" size={22} />
          </div>
          <b>{t(lang, 'uiFailedToLoadActivity')}</b>
          <p>{t(lang, 'uiCheckYourConnectionAndTryAgain')}</p>
          <button type="button" className="btn pri" onClick={() => void load(false)}>
            {t(lang, 'uiRetry')}
          </button>
        </div>
      ) : isTotallyEmpty ? (
        <div className="empty">
          <div className="dot">
            <Glyph name="pulse" size={22} />
          </div>
          <b>{m.activityEmpty}</b>
          <p>{m.activityEmptySub}</p>
        </div>
      ) : (
        <div className="act-body">
          <aside className="act-list">
            {loading ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 8 }}>
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="sk" style={{ height: 48 }} />
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="empty">
                <div className="dot">
                  <Glyph name="search" size={20} />
                </div>
                <b>{t(lang, 'uiNoMatchingActivity')}</b>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setStatusFilter('')
                    setAppFilter('')
                  }}
                >
                  {t(lang, 'uiClearFilters')}
                </button>
              </div>
            ) : (
              grouped.map((g) => (
                <div key={g.day}>
                  <div className="act-day">{g.day}</div>
                  {g.items.map((item) => {
                    const active = selected?.id === item.id
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`act-row ${active ? 'on' : ''}`}
                        onClick={() => setSelectedId(item.id)}
                      >
                        <AppIcon id={appById(item.app_id) ? item.app_id : 'assistant'} size={32} />
                        <div>
                          <b>{item.title}</b>
                          <small>{appName(item.app_id, lang)}</small>
                        </div>
                        {item.status === 'running' ? (
                          <span className="spinner" />
                        ) : item.status === 'failed' ? (
                          <span className="st err">{t(lang, 'uiFailed')}</span>
                        ) : (
                          <span className="st">{fmtSmartTime(item.created_at, lang)}</span>
                        )}
                      </button>
                    )
                  })}
                </div>
              ))
            )}
          </aside>

          <main className="act-detail">
            {selected ? (
              <div className="act-detail-in">
                <button
                  type="button"
                  className="btn ghost act-back"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => setSelectedId(null)}
                >
                  <Glyph name="back" size={15} />
                  <span>{t(lang, 'uiBack')}</span>
                </button>

                <div className="act-d-head">
                  <AppIcon id={appById(selected.app_id) ? selected.app_id : 'assistant'} size={40} />
                  <div>
                    <h3>{selected.title}</h3>
                    <small>
                      {appName(selected.app_id, lang)} · {fmtSmartTime(selected.created_at, lang)}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="ico"
                    aria-label={t(lang, 'uiMore')}
                    onClick={(e) => openDetailMenu(e.currentTarget, selected)}
                  >
                    <Glyph name="more" size={16} />
                  </button>
                </div>

                <div className="act-facts">
                  <div>
                    <span>{t(lang, 'uiDuration')}</span>
                    <b>
                      {selected.status === 'running'
                        ? t(lang, 'uiRunningS', { v0: Math.max(1, Math.round((nowTick - selected.created_at) / 1000)) })
                        : fmtDurationSec(selected.created_at, selected.finished_at, lang)}
                    </b>
                  </div>
                </div>

                {selected.input_preview && (
                  <div className="act-sec">
                    <h6>{t(lang, 'uiPrompt')}</h6>
                    <div className={`act-prompt ${expandPrompt ? '' : 'clamp'}`}>{selected.input_preview}</div>
                    {selected.input_preview.length > 140 && (
                      <button
                        type="button"
                        className="btn ghost"
                        style={{ marginTop: 4, height: 26, fontSize: 12 }}
                        onClick={() => setExpandPrompt((v) => !v)}
                      >
                        {expandPrompt ? t(lang, 'uiCollapse') : t(lang, 'uiShowMore')}
                      </button>
                    )}
                  </div>
                )}

                {selected.output_files?.length > 0 && (
                  <div className="act-sec">
                    <h6>{t(lang, 'uiFiles')}</h6>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {selected.output_files.map((path, i) => (
                        <button
                          key={i}
                          type="button"
                          className="btn"
                          onClick={() =>
                            void fsApi
                              .stat(path)
                              .then(onOpenFile)
                              .catch((e) => setToast({ id: Date.now(), text: (e as Error).message }))
                          }
                        >
                          <Glyph name="file" size={14} />
                          <span>{path}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="act-sec">
                  <h6>{t(lang, 'uiResult')}</h6>
                  {selected.status === 'running' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div className="sk" style={{ height: 16, width: '78%' }} />
                      <div className="sk" style={{ height: 16, width: '92%' }} />
                      <div className="sk" style={{ height: 16, width: '60%' }} />
                    </div>
                  ) : selected.status === 'failed' ? (
                    (() => {
                      const info = explainError(selected.error, lang)
                      return (
                        <div className="act-fail-card">
                          <b>{info.title}</b>
                          <p>{info.detail}</p>
                          <div style={{ marginTop: 6 }}>
                            <button
                              type="button"
                              className="btn pri"
                              onClick={() => onOpenApp(selected.app_id)}
                            >
                              {t(lang, "uiRetryIn", { v0: appName(selected.app_id, lang) })}
                            </button>
                          </div>
                        </div>
                      )
                    })()
                  ) : selected.output_preview ? (
                    <MarkdownView lang={lang} text={selected.output_preview} />
                  ) : (
                    <p style={{ color: 'var(--ink-3)', fontSize: 13 }}>{t(lang, 'uiNoOutputText')}</p>
                  )}
                </div>

                <details className="act-tech">
                  <summary>{t(lang, 'uiTechnicalDetails')}</summary>
                  <pre className="mono">
                    {JSON.stringify(
                      {
                        id: selected.id,
                        kind: selected.kind,
                        app_id: selected.app_id,
                        source_id: selected.source_id,
                        error: selected.error,
                      },
                      null,
                      2,
                    )}
                  </pre>
                </details>
              </div>
            ) : null}
          </main>
        </div>
      )}

      <WinMenu
        open={!!menuState}
        pos={menuState?.pos || null}
        items={menuState?.items || []}
        onClose={() => setMenuState(null)}
      />

      <ConfirmDialog
        open={confirmClear}
        title={t(lang, 'uiClearFinishedActivity')}
        message={t(lang, 'uiFinishedRecordsCannotBeRecoveredRunningActivityWill')}
        confirmLabel={m.activityClear}
        cancelLabel={t(lang, 'uiCancel')}
        danger
        onConfirm={() => void handleClearFinished()}
        onClose={() => setConfirmClear(false)}
      />

      <ConfirmDialog
        open={!!confirmDelete}
        title={t(lang, 'uiDeleteThisRecord')}
        message={t(lang, 'uiThisCannotBeUndone')}
        confirmLabel={t(lang, 'uiDelete')}
        cancelLabel={t(lang, 'uiCancel')}
        danger
        onConfirm={() => {
          if (confirmDelete) void handleDelete(confirmDelete)
        }}
        onClose={() => setConfirmDelete(null)}
      />

      <WinToast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  )
}

export function NativeApp({ ctx }: import('../AppHost').AppHostProps) {
  return (
    <TasksApp
      lang={ctx.lang}
      m={ctx.m}
      onOpenApp={(appId) => ctx.onOpenApp(appId)}
      onOpenFile={ctx.onOpenFile}
    />
  )
}
