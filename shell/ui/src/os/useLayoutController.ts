import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { cachedRead, localRecord } from '../lib/offline'
import type { Language } from '../lib/i18n'
import type { OpenWindow } from '../lib/types'
import type { WallpaperId } from './wallpapers'

export type Workspace = {
  windows: OpenWindow[]
  focusedId: string | null
  lang: Language
  wallpaper: WallpaperId
}

// 只有桌面需要布局标识和快照，独立标签页不参加布局同步。
export function useLayoutController(
  user: string | undefined,
  form: 'desktop' | 'mobile',
  { windows, focusedId, lang, wallpaper }: Workspace,
  restore: (workspace: Workspace) => void,
  loadError: (message: string) => void,
  saveError: (message: string) => void,
) {
  const [loaded, setLoaded] = useState('')
  const client = useRef('')
  const pending = useRef(new Map<string, Workspace>())
  const key = user ? user + '.' + form : ''
  const flushPending = useRef<(() => void) | null>(null)
  useEffect(
    () => () => {
      flushPending.current?.()
      flushPending.current = null
    },
    [key],
  )
  const seq = useRef(Date.now())
  const workspaceReady = !!user && loaded === key

  useEffect(() => {
    setLoaded('')
    if (!user) return
    client.current = sessionStorage.getItem('wandesk.workspace') || crypto.randomUUID()
    sessionStorage.setItem('wandesk.workspace', client.current)
    let active = true
    const url = `/api/desktop/workspace?client_id=${client.current}&form=${form}`
    const local = pending.current.get(key)
    const read = local
      ? Promise.resolve({ workspace: local })
      : cachedRead('workspace:' + form, () => api<{ workspace: Workspace | null }>(url))
    read
      .then(({ workspace }) => {
        if (!active) return
        restore(workspace ?? { windows: [], focusedId: null, lang, wallpaper })
        setLoaded(key)
      })
      .catch((err) => {
        if (active) loadError(err.message)
      })
    return () => {
      active = false
    }
  }, [user, form, key, restore, loadError])

  useEffect(() => {
    if (!workspaceReady || !user) return
    seq.current = Math.max(seq.current + 1, Date.now())
    const body = {
      client_id: client.current,
      client_seq: seq.current,
      form,
      windows,
      focusedId,
      lang,
      wallpaper,
    }
    const snapshot = { windows, focusedId, lang, wallpaper }
    pending.current.set(key, snapshot)
    void localRecord('cache', user, 'workspace:' + form, 'put', { workspace: snapshot }).catch(() => {})
    let saved = false
    const save = () => {
      if (saved) return
      saved = true
      void api('/api/desktop/workspace', { method: 'PUT', keepalive: true, body })
        .then(() => {
          if (pending.current.get(key) === snapshot) pending.current.delete(key)
        })
        .catch((err) => saveError(err.message))
    }
    const timer = window.setTimeout(save, 450)
    const flush = () => {
      clearTimeout(timer)
      save()
    }
    flushPending.current = flush
    window.addEventListener('pagehide', flush)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pagehide', flush)
    }
  }, [workspaceReady, form, windows, focusedId, lang, wallpaper, saveError])

  return { restored: workspaceReady, workspaceReady }
}
