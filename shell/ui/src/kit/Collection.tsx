import { translator } from '../lib/i18n'
import { useState, useEffect, useCallback, useRef, useId, type ReactNode } from 'react'
import { api } from '../lib/api'
import { ConfirmDialog, Glyph, WinDialog, type GlyphName } from './UiKit'
import type { AppHostContext } from '../apps/AppHost'
import './collection.css'

export type Props = { ctx: AppHostContext }
export type Label = ReturnType<typeof translator>
export function useCollection<T extends { id: string }>(domain: string, ctx: AppHostContext) {
  const t = translator(ctx.lang)
  const url = '/api/desktop/' + domain
  const [items, setItems] = useState<T[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [editing, edit] = useState<Partial<T> | null>(null)
  const [removing, remove] = useState<T | null>(null)
  const seq = useRef(0)
  const refresh = useCallback(async () => {
    const n = ++seq.current
    try {
      const result = await api<{ items: T[] }>(url)
      if (seq.current === n) {
        setItems(result.items)
        setLoaded(true)
      }
    } catch (e) {
      if (seq.current === n) setError((e as Error).message)
    }
  }, [url])
  useEffect(() => {
    void refresh()
    const update = () => {
      if (!document.hidden) void refresh()
    }
    window.addEventListener('focus', update)
    window.addEventListener('wandesk:library', update)
    const timer = domain === 'schedule' ? window.setInterval(update, 10000) : undefined
    return () => {
      seq.current++
      clearInterval(timer)
      window.removeEventListener('focus', update)
      window.removeEventListener('wandesk:library', update)
    }
  }, [domain, refresh])
  async function mutate(path: string, method: string, body?: object) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await api<{ item?: T }>(url + path, { method, body })
      edit(null)
      await refresh()
      return result.item
    } catch (e) {
      const message = (e as Error).message
      setError(message === 'Pinned memory limit exceeded' ? t('uiPinnedMemoryLimitExceeded') : message)
    } finally {
      setBusy(false)
    }
  }
  const patch = (row: T, changes: object) => mutate('/' + row.id, 'PATCH', changes)
  const save = (body: object) => (editing?.id ? mutate('/' + editing.id, 'PATCH', body) : mutate('', 'POST', body))
  const create = () => {
    setError('')
    edit({})
  }
  const actions = (
    <ConfirmDialog
      open={!!removing}
      title={t('uiDeleteThisItem')}
      message={
        domain === 'schedule' ? t('uiRunHistoryWillBeDeletedConversationMessagesWill') : t('uiThisCannotBeUndone')
      }
      danger
      confirmLabel={t('uiDelete')}
      cancelLabel={t('uiCancel')}
      onConfirm={() => removing && void mutate('/' + removing.id, 'DELETE')}
      onClose={() => remove(null)}
    />
  )
  const status = (
    <>
      {actions}
      {!editing && error && (
        <p className="hint" role="alert">
          {error}{' '}
          <button
            onClick={() => {
              setError('')
              void refresh()
            }}
          >
            {t('uiRefresh')}
          </button>
        </p>
      )}
    </>
  )
  const matches = (...fields: string[]) => fields.join(' ').toLowerCase().includes(query.trim().toLowerCase())
  function toolbar(search: string, label: string, seg?: ReactNode, extra?: ReactNode) {
    return (
      <>
        <label className="search">
          <Glyph name="search" size={14} />
          <input
            className="inp"
            type="search"
            placeholder={search}
            aria-label={search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {seg}
        <span className="sp" />
        <button className="btn pri" onClick={create}>
          <Glyph name="plus" size={14} />
          {label}
        </button>
        {extra}
      </>
    )
  }
  function empty(icon: GlyphName, title: string, hint: string, label: string) {
    return (
      <div className="empty">
        {!loaded ? (
          error ? null : (
            <i className="spinner" />
          )
        ) : items.length ? (
          <>
            <span className="dot">
              <Glyph name="search" size={24} />
            </span>
            <b>{t('uiNoMatches')}</b>
          </>
        ) : (
          <>
            <span className="dot">
              <Glyph name={icon} size={24} />
            </span>
            <b>{title}</b>
            <p>{hint}</p>
            <button className="btn pri" onClick={create}>
              {label}
            </button>
          </>
        )}
      </div>
    )
  }
  return {
    t,
    items,
    editing,
    edit,
    remove,
    save,
    patch,
    mutate,
    refresh,
    toolbar,
    matches,
    empty,
    status,
    busy,
    query,
    setQuery,
    setError,
    dialog: {
      t,
      busy,
      error,
      close: () => {
        edit(null)
        setError('')
      },
    },
  }
}

export function Editor({
  t,
  title,
  close,
  busy,
  error,
  children,
  save,
  invalid,
}: {
  t: Label
  title: string
  close: () => void
  busy: boolean
  error: string
  children: ReactNode
  save: (data: FormData) => void
  invalid?: boolean
}) {
  const form = useId()
  return (
    <WinDialog
      open
      wide
      title={title}
      onClose={close}
      footer={
        <>
          <button className="btn" onClick={close}>
            {t('uiCancel')}
          </button>
          <button type="submit" form={form} className="btn pri" disabled={busy || invalid}>
            {t('uiSave')}
          </button>
        </>
      }
    >
      <form
        id={form}
        onSubmit={(e) => {
          e.preventDefault()
          save(new FormData(e.currentTarget))
        }}
      >
        {children}
        {error && (
          <p className="hint" role="alert">
            {error}
          </p>
        )}
      </form>
    </WinDialog>
  )
}
export function Toggle({ title, on, change }: { title: string; on: number; change: () => void }) {
  return <button className="sw" type="button" role="switch" aria-label={title} aria-checked={!!on} onClick={change} />
}
