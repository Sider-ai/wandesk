import { t as translate } from '../../lib/i18n'
import { AssistantClient, type AssistantEvent } from './AssistantClient'
import type { SessionMeta, AgentRow, StepEntry, TurnBlock, Block, WindowAssistantContext } from './model'
import { stepLabel } from './TurnSteps'
import { assistantLabels } from './labels'
import { useSessions } from './useSessions'
import { SessionSidebar } from './SessionSidebar'
import { MessageList } from './MessageList'
import { Composer } from './Composer'
import type { DesktopConnection } from '../../os/DesktopConnection'
import { activeUser } from '../../lib/offline'
import { updateDraft, useDraft, type Submission } from './draft'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { appForFile, appName } from '../catalog'
import { fmt, MESSAGES, type Language } from '../../lib/i18n'
import FileManager from '../files'
import { ConfirmDialog, Glyph, PromptDialog, WinDialog } from '../../kit/UiKit'
import { describeAiError, openAiSettings } from '../../lib/aiErrors'

interface AssistantAppProps {
  windowId: string
  lang: Language
  onOpenApp: (appId: string, filePath?: string, opts?: { background?: boolean; reload?: boolean }) => void
  connection: DesktopConnection
  onAppsChanged?: () => void
  onFileWritten?: (path: string) => void
  windowContext?: WindowAssistantContext
  target?: { prompt?: string; session?: string }
  compact?: boolean
  onCloseSidebar?: () => void
}

const ACTIVE_STATES = new Set(['queued', 'preparing', 'responding', 'tools', 'compacting', 'stopping'])

function extractRowText(row: AgentRow): string {
  const item = row.item
  if (!item) return ''
  if (typeof item.content === 'string') return item.content
  if (Array.isArray(item.content)) {
    return item.content
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .filter(Boolean)
      .join('\n')
  }
  if (typeof item.text === 'string') return item.text
  if (row.display?.text) return row.display.text
  return ''
}

export default function AssistantApp({
  windowId,
  lang,
  onOpenApp,
  connection,
  onAppsChanged,
  onFileWritten,
  windowContext,
  target,
  compact = false,
  onCloseSidebar,
}: AssistantAppProps) {
  const [hasLlmKey, setHasLlmKey] = useState<boolean | null>(null)
  useEffect(() => {
    let alive = true
    const checkLlm = () => {
      void fetch('/api/desktop/services/llm')
        .then((r) => (r.ok ? r.json() : null))
        .then((c) => {
          if (alive && c) setHasLlmKey(Boolean(c.has_key))
        })
        .catch(() => {})
    }
    checkLlm()
    window.addEventListener('wandesk-model', checkLlm)
    return () => {
      alive = false
      window.removeEventListener('wandesk-model', checkLlm)
    }
  }, [])
  const msg = MESSAGES[lang]
  const t = assistantLabels(msg)
  const {
    activeId,
    sessions,
    sessionsLoaded,
    loadSessions,
    setActiveId,
    setSessions,
    cursor,
    markUserSessionChoice,
  } = useSessions({ windowId, compact })

  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth <= 760)
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth <= 760)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const isCompact = Boolean(compact || narrow)
  const [sidebarOpen, setSidebarOpen] = useState(!isCompact)
  const [menuId, setMenuId] = useState<string | null>(null)

  const [rows, setRows] = useState<AgentRow[]>([])
  const [status, setStatus] = useState<string>('idle')
  const [streamText, setStreamText] = useState('')
  const [liveTools, setLiveTools] = useState<Array<{ call_id: string; name: string; summary?: string }>>([])

  const [branches, setBranches] = useState<Array<{ id: number; title: string; active: number }>>([])
  const branch = branches.find((b) => b.active)?.id || 1
  const viewedBranch = useRef(1)
  const head = useRef(0)
  const draftPrefix = `assistant:${activeUser()}:`
  const draftKey = draftPrefix + (activeId ? activeId + ':' + branch : `new:${windowId}`)
  const { text: input, files: attachedPaths, pending } = useDraft(draftKey)
  const setInput = (text: string) => {
    if (text.trim()) markUserSessionChoice()
    updateDraft(draftKey, (d) => ({ ...d, text }))
  }
  const setAttachedPaths = (change: (files: string[]) => string[]) =>
    updateDraft(draftKey, (d) => ({ ...d, files: change(d.files) }))
  const [filePickerOpen, setFilePickerOpen] = useState(false)
  const [renameTarget, setRenameTarget] = useState<SessionMeta | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<SessionMeta | null>(null)

  const [queue, setQueue] = useState<Array<{ request_id: string; text: string; files: string[] }>>([])
  const [runId, setRunId] = useState<string | null>(null)
  const [uploads, setUploads] = useState<Record<string, number>>({})
  const uploading = !!uploads[draftKey]
  const [sendingKey, setSendingKey] = useState('')
  const sending = sendingKey === draftKey
  const [error, setError] = useState('')
  const streamBuffer = useRef('')
  const streamFrame = useRef<number | null>(null)
  const clearBuffer = () => {
    if (streamFrame.current !== null) cancelAnimationFrame(streamFrame.current)
    streamFrame.current = null
    streamBuffer.current = ''
  }
  const [wsConnected, setWsConnected] = useState(false)
  const [showConnecting, setShowConnecting] = useState(false)
  useEffect(() => {
    setShowConnecting(false)
    if (!activeId || wsConnected) return
    const timer = window.setTimeout(() => setShowConnecting(true), 2500)
    return () => clearTimeout(timer)
  }, [activeId, wsConnected])
  const [copiedId, setCopiedId] = useState<number | null>(null)
  const [viewEpoch, refreshView] = useState(0)
  const [showScrollBtn, setShowScrollBtn] = useState(false)

  const composingRef = useRef(false)
  const listRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const onOpenAppRef = useRef(onOpenApp)
  onOpenAppRef.current = onOpenApp
  const onAppsChangedRef = useRef(onAppsChanged)
  onAppsChangedRef.current = onAppsChanged
  const onFileWrittenRef = useRef(onFileWritten)
  onFileWrittenRef.current = onFileWritten

  const activeSession = useMemo(() => sessions.find((s) => s.id === activeId) || null, [sessions, activeId])
  const busy = sending || ACTIVE_STATES.has(status)

  // 窄屏或窗口侧边栏模式下默认折叠会话列表
  useEffect(() => {
    if (isCompact) setSidebarOpen(false)
  }, [compact])

  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) {
        refreshView((n) => n + 1)
        loadSessions()
      }
    }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [loadSessions])

  const activeIdRef = useRef<string | null>(activeId)
  activeIdRef.current = activeId
  const eventSeq = useRef(-1)
  const bottomPinned = useRef(true)
  const [olderCursor, setOlderCursor] = useState<number | null>(null)
  const [loadedId, setLoadedId] = useState<string | null>(null)
  const olderRequest = useRef<symbol | null>(null)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const prependAnchor = useRef<{ node: HTMLElement; top: number } | null>(null)
  // Apply a snapshot, then replay only changes the server had not included yet.
  const syncing = useRef<Array<{ seq: number; apply: () => void }> | null>(null)
  const inFlight = useRef(new Set<string>())

  const mergeRows = useCallback((incoming: AgentRow[]) => {
    if (!Array.isArray(incoming) || incoming.length === 0) return
    setRows((prev) => {
      const map = new Map<number, AgentRow>()
      for (const r of prev) map.set(r.id, r)
      for (const r of incoming) map.set(r.id, r)
      return [...map.values()].sort((a, b) => a.id - b.id)
    })
  }, [])

  const fetchMessages = useCallback(
    async (sid: string) => {
      const changes: NonNullable<typeof syncing.current> = []
      syncing.current = changes
      try {
        const r = await AssistantClient.request(sid, `/messages`, { credentials: 'same-origin' })
        if (r.status === 401) {
          return
        }
        if (r.status === 404 && activeIdRef.current === sid) {
          setActiveId(null)
          return
        }
        if (!r.ok) throw new Error(t.retry)
        const data = await r.json()
        if (activeIdRef.current !== sid || syncing.current !== changes) return
        setLoadedId(sid)
        viewedBranch.current = data.branches.find((b: { active: number }) => b.active).id
        setBranches(data.branches)
        head.current = data.head
        olderRequest.current = null
        prependAnchor.current = null
        setLoadingOlder(false)
        setOlderCursor(data.more ? data.rows[0].id : null)
        setRows(data.rows)
        const snapshot = data.snapshot
        eventSeq.current = Math.max(eventSeq.current, snapshot.seq)
        setQueue(snapshot.queue)
        setRunId(snapshot.run_id)
        setStatus(snapshot.status)
        clearBuffer()
        setStreamText(snapshot.streams.map((stream: { text: string }) => stream.text).join(''))
        setLiveTools(snapshot.tools)
        setError(snapshot.error?.code === 'credits_exhausted' ? 'credits_exhausted' : '')
        for (const change of changes) {
          if (change.seq > snapshot.seq) change.apply()
        }
      } catch {
        if (syncing.current === changes) setError(t.retry)
      } finally {
        if (syncing.current === changes) syncing.current = null
      }
    },
    [t.retry],
  )

  const loadOlder = async () => {
    if (!olderCursor || !activeId || olderRequest.current) return
    const request = Symbol()
    olderRequest.current = request
    setLoadingOlder(true)
    try {
      const response = await AssistantClient.request(activeId, `/messages?before=${olderCursor}`)
      if (!response.ok) throw new Error()
      const data = await response.json()
      if (
        olderRequest.current !== request ||
        activeIdRef.current !== activeId ||
        !data.branches.some((b: { id: number; active: number }) => b.active && b.id === viewedBranch.current)
      )
        return
      const feed = listRef.current
      const top = feed?.getBoundingClientRect().top ?? 0
      const node = Array.from(feed?.querySelectorAll<HTMLElement>('[data-history-row]') ?? []).find(
        (row) => row.getBoundingClientRect().bottom > top,
      )
      if (node) prependAnchor.current = { node, top: node.getBoundingClientRect().top }
      mergeRows(data.rows)
      setOlderCursor(data.more ? data.rows[0].id : null)
    } catch {
      if (olderRequest.current === request) setError(t.retry)
    } finally {
      if (olderRequest.current === request) {
        olderRequest.current = null
        setLoadingOlder(false)
      }
    }
  }

  // 切换会话时加载快照，并订阅桌面连接上的该会话事件。
  useEffect(() => {
    viewedBranch.current = 1
    head.current = 0
    setBranches([])
    eventSeq.current = -1
    syncing.current = null
    setShowScrollBtn(false)
    setLoadedId(null)
    bottomPinned.current = true
    olderRequest.current = null
    prependAnchor.current = null
    setLoadingOlder(false)
    setOlderCursor(null)
    setRows([])
    setQueue([])
    setRunId(null)
    setStatus('idle')
    setStreamText('')
    setLiveTools([])
    setError('')
    if (!activeId) return
    let closed = false
    let initial = true
    const unsubscribe = connection.subscribe({
      onConnection(connected) {
        setWsConnected(connected)
        if (initial || connected) fetchMessages(activeId)
        initial = false
      },
      onMessage(message) {
        const msg = message as AssistantEvent
        if (closed || activeIdRef.current !== activeId || msg?.session_id !== activeId) return
        const seq = msg.seq ?? (msg.type === 'snapshot' ? msg.snapshot.seq : undefined)
        if (typeof seq !== 'number' || seq <= eventSeq.current) return
        const gap = eventSeq.current >= 0 && seq > eventSeq.current + 1
        eventSeq.current = seq
        const finished = msg.type === 'state' && !ACTIVE_STATES.has(msg.status)
        if (gap || msg.type === 'branch' || finished) void fetchMessages(activeId)
        if (finished) loadSessions(false)
        if (msg.type === 'messages' && msg.rows?.some((row: AgentRow) => row.item?.type === 'function_call_output'))
          window.dispatchEvent(new Event('wandesk:library'))
        if (msg.type === 'event' && msg.event === 'desktop_action') {
          if (msg.data?.type === 'file_written' && msg.data.path) onFileWrittenRef.current?.(String(msg.data.path))
          if (msg.data?.type === 'apps_changed') onAppsChangedRef.current?.()
          return
        }
        const apply = () => {
          if (msg.type === 'queue') setQueue(msg.queue)
          if (msg.type === 'snapshot' && msg.snapshot) {
            setQueue(msg.snapshot.queue)
            setError(msg.snapshot.error?.code === 'credits_exhausted' ? 'credits_exhausted' : '')
            setRunId(msg.snapshot.run_id || null)
            setStatus(msg.snapshot.status || 'idle')
            const streams = msg.snapshot.streams || []
            clearBuffer()
            setStreamText(streams.map((s) => s.text || '').join(''))
            setLiveTools(msg.snapshot.tools || [])
            return
          }
          if (msg.type === 'state') {
            setQueue(msg.queue)
            const next = msg.status
            setRunId(msg.run_id || null)
            setStatus(next)
            if (!ACTIVE_STATES.has(next)) {
              clearBuffer()
              setStreamText('')
              setLiveTools([])
            }
            return
          }
          if (msg.type === 'messages' && Array.isArray(msg.rows)) {
            mergeRows(msg.rows)
            if (msg.stream_id) {
              clearBuffer()
              setStreamText('')
            }
            return
          }
          if (msg.type === 'event') {
            if (msg.event === 'message' && msg.data?.delta) {
              streamBuffer.current += msg.data.delta
              if (streamFrame.current === null)
                streamFrame.current = requestAnimationFrame(() => {
                  const chunk = streamBuffer.current
                  streamBuffer.current = ''
                  streamFrame.current = null
                  if (!closed && activeIdRef.current === activeId) setStreamText((prev) => prev + chunk)
                })
            } else if (msg.event === 'function_call' && msg.data) {
              setLiveTools((prev) => [
                ...prev.filter((x) => x.call_id !== msg.data.call_id),
                {
                  call_id: msg.data.call_id,
                  name: msg.data.name,
                  summary: typeof msg.data.summary === 'string' ? msg.data.summary : undefined,
                },
              ])
            }
          }
        }
        syncing.current?.push({ seq, apply })
        apply()
      },
    })
    return () => {
      closed = true
      syncing.current = null
      clearBuffer()
      unsubscribe()
    }
  }, [activeId, connection, mergeRows, fetchMessages, loadSessions])

  useLayoutEffect(() => {
    const el = listRef.current
    if (!el) return
    const anchor = prependAnchor.current
    prependAnchor.current = null
    if (anchor?.node.isConnected) {
      el.scrollTop += anchor.node.getBoundingClientRect().top - anchor.top
      bottomPinned.current = false
      return
    }
    if (rows.length === 0 && !pending && !streamText && liveTools.length === 0) {
      el.scrollTop = 0
      setShowScrollBtn(false)
      return
    }
    if (bottomPinned.current) el.scrollTop = el.scrollHeight
  }, [activeId, rows.length, Boolean(pending), streamText, liveTools.length])

  useEffect(() => {
    const row = [...rows].reverse().find((r) => r.item?.role === 'assistant')
    if (
      !activeId ||
      loadedId !== activeId ||
      !row ||
      showScrollBtn ||
      document.hidden ||
      !listRef.current?.getClientRects().length ||
      !document.hasFocus() ||
      branch !== viewedBranch.current
    )
      return
    const controller = new AbortController()
    AssistantClient.request(activeId, `/read`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ branch, id: row.id }),
    })
      .then((r) => {
        if (r.ok) setSessions((prev) => prev.map((s) => (s.id === activeId ? { ...s, unread: 0 } : s)))
      })
      .catch(() => {})
    return () => controller.abort()
  }, [rows.at(-1)?.id, activeId, loadedId, branch, showScrollBtn, viewEpoch])

  // 自动调整输入框高度
  useEffect(() => {
    const ta = textareaRef.current
    if (!ta) return
    ta.style.height = 'auto'
    ta.style.height = `${Math.min(180, Math.max(40, ta.scrollHeight))}px`
  }, [input])

  const scrollToBottom = () => {
    const el = listRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }

  const navigation = useRef(0)
  useEffect(() => {
    if (!target) return
    navigation.current++
    if (target.session) {
      setActiveId(target.session)
      void loadSessions()
    } else if (target.prompt) {
      const prompt = target.prompt
      updateDraft(draftKey, (d) => ({ ...d, text: d.text ? d.text + '\n' + prompt : prompt }))
    }
    setSidebarOpen(false)
    const frame = requestAnimationFrame(() => textareaRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [target])
  const createSession = useCallback(async (id: string): Promise<SessionMeta | null> => {
    const openedAt = navigation.current
    try {
      const res = await AssistantClient.request(null, '', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      if (!res.ok) return null
      const data = await res.json()
      if (data.session) {
        setSessions((prev) => [data.session, ...prev.filter((s) => s.id !== data.session.id)])
        if (!activeIdRef.current && navigation.current === openedAt) {
          activeIdRef.current = data.session.id
          setActiveId(data.session.id)
        }
        return data.session
      }
    } catch {}
    return null
  }, [])

  const renameSession = (s: SessionMeta) => {
    setMenuId(null)
    setRenameTarget(s)
  }

  const commitRenameSession = async (s: SessionMeta, next: string) => {
    setRenameTarget(null)
    const res = await AssistantClient.request(s.id, ``, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: next.trim().slice(0, 120) }),
    })
    if (res.ok) {
      const data = await res.json()
      if (data.session) {
        setSessions((prev) => prev.map((x) => (x.id === s.id ? data.session : x)))
      }
    }
  }

  const updateSession = async (s: SessionMeta, data: Record<string, unknown>) => {
    setMenuId(null)
    const res = await AssistantClient.request(s.id, ``, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    })
    if (res.ok) loadSessions(false)
  }

  const deleteSession = (s: SessionMeta) => {
    setMenuId(null)
    setDeleteTarget(s)
  }

  const commitDeleteSession = async (s: SessionMeta) => {
    setDeleteTarget(null)
    const res = await AssistantClient.request(s.id, ``, {
      method: 'DELETE',
      credentials: 'same-origin',
    })
    if (res.ok) {
      setSessions((prev) => {
        const next = prev.filter((x) => x.id !== s.id)
        if (activeId === s.id) setActiveId(next[0]?.id || null)
        return next
      })
    }
  }

  const submitPrompt = async (textOverride?: string, retry?: Submission) => {
    const text = (textOverride ?? input).trim()
    if (uploading || inFlight.current.has(draftKey) || (!retry && (pending || (!text && !attachedPaths.length)))) return
    const submission = retry || {
      request_id: crypto.randomUUID(),
      text,
      selection: {
        app: windowContext?.appId,
        files: [...new Set([windowContext?.filePath, ...attachedPaths].filter((p): p is string => !!p))],
      },
    }
    let key = draftKey
    let sid = activeId
    inFlight.current.add(key)
    setSendingKey(key)
    setError('')
    if (!retry) updateDraft(key, () => ({ text: '', files: [], pending: submission }))
    try {
      if (!sid) {
        const session = await createSession(submission.request_id)
        if (!session) throw new Error(t.retry)
        sid = session.id
        key = draftPrefix + sid + ':1'
        inFlight.current.add(key)
        setSendingKey(key)
        updateDraft(draftKey, (d) => ({ ...d, pending: undefined }))
        updateDraft(key, (d) => ({ ...d, pending: submission }))
      }
      await connection.connect()
      const response = await AssistantClient.request(sid, `/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...submission,
          branch: activeId ? branch : 1,
          client_id: connection.clientId,
          source_window_id: windowContext ? windowId : undefined,
        }),
      })
      if (response.status === 401) window.dispatchEvent(new Event('wandesk:auth-expired'))
      const data = await response.json()
      if (!response.ok) {
        if (response.status >= 400 && response.status < 500 && response.status !== 401) {
          updateDraft(key, (d) => ({
            ...d,
            pending: undefined,
            text: [submission.text, d.text].filter(Boolean).join('\n'),
            files: [
              ...new Set([
                ...submission.selection.files.filter((path) => path !== windowContext?.filePath),
                ...d.files,
              ]),
            ],
          }))
          throw new Error(data.code === 'credits_exhausted' ? data.code : msg.asSendFailed)
        }
        throw new Error(msg.asNotConfirmed)
      }
      if (activeIdRef.current === sid) await fetchMessages(sid)
      loadSessions(false)
    } catch (err) {
      if (activeIdRef.current === sid)
        setError(
          [msg.asSendFailed, 'credits_exhausted'].includes((err as Error).message)
            ? (err as Error).message
            : msg.asNotConfirmed,
        )
    } finally {
      inFlight.current.delete(key)
      inFlight.current.delete(draftKey)
      setSendingKey((current) => (current === key ? '' : current))
    }
  }

  useEffect(() => {
    if (
      pending &&
      (queue.some((q) => q.request_id === pending.request_id) ||
        rows.some((row) => row.request_id === pending.request_id))
    )
      updateDraft(draftKey, (d) => (d.pending?.request_id === pending.request_id ? { ...d, pending: undefined } : d))
  }, [pending?.request_id, rows, queue, draftKey])

  const [recallTarget, setRecallTarget] = useState<{ id: number; text: string; files?: string[] } | null>(null)
  const [recalling, setRecalling] = useState(false)

  const forkConversation = async (
    opts: { through?: number; before?: number },
    draft?: { text: string; files?: string[] },
  ) => {
    if (!activeId) return
    const res = await AssistantClient.request(activeId, `/branch`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'fork', ...opts }),
    })
    if (!res.ok) {
      if (activeIdRef.current === activeId) setError(t.retry)
      return
    }
    const { session } = await res.json()
    if (!session?.id) return
    if (draft) {
      updateDraft(draftPrefix + session.id + ':1', () => ({
        text: draft.text,
        files: draft.files || [],
      }))
    }
    setSessions((prev) => [session, ...prev.filter((s) => s.id !== session.id)])
    navigation.current++
    setActiveId(session.id)
    setRows([])
    clearBuffer()
    setStreamText('')
    setLiveTools([])
    if (draft) window.setTimeout(() => textareaRef.current?.focus(), 60)
  }

  const recallMessage = async (target: { id: number; text: string; files?: string[] }, asNewConversation: boolean) => {
    if (!activeId) return
    setRecalling(true)
    try {
      if (asNewConversation) {
        await forkConversation({ before: target.id }, { text: target.text, files: target.files })
        setRecallTarget(null)
        return
      }
      const res = await AssistantClient.request(activeId, `/branch`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'recall', user: target.id }),
      })
      if (!res.ok) {
        if (activeIdRef.current === activeId) setError(t.retry)
        return
      }
      updateDraft(draftKey, () => ({
        text: target.text,
        files: target.files || [],
      }))
      setRecallTarget(null)
      if (activeIdRef.current === activeId) await fetchMessages(activeId)
      window.setTimeout(() => textareaRef.current?.focus(), 60)
    } finally {
      setRecalling(false)
    }
  }

  const removeQueued = async (q: (typeof queue)[number], edit: boolean) => {
    const response = await AssistantClient.request(activeId, `/cancel-queued`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ request_id: q.request_id }),
    })
    if (response.ok && edit) {
      updateDraft(draftKey, (d) => ({
        ...d,
        text: [q.text, d.text].filter(Boolean).join('\n'),
        files: [...new Set([...q.files, ...d.files])],
      }))
      window.setTimeout(() => textareaRef.current?.focus(), 0)
    }
    if (activeId && activeIdRef.current === activeId) await fetchMessages(activeId)
  }

  const reorderQueue = async (order: string[]) => {
    if (!activeId || order.length < 2) return
    setQueue((prev) => {
      const byId = new Map(prev.map((q) => [q.request_id, q]))
      const next = order.map((id) => byId.get(id)).filter((x): x is (typeof prev)[number] => !!x)
      for (const item of prev) if (!next.some((x) => x.request_id === item.request_id)) next.push(item)
      return next
    })
    await AssistantClient.request(activeId, `/cancel-queued`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ order }),
    })
  }

  const interruptWithQueued = async (q: (typeof queue)[number]) => {
    if (!activeId) return
    const rest = queue.filter((x) => x.request_id !== q.request_id).map((x) => x.request_id)
    if (queue[0]?.request_id !== q.request_id) {
      await reorderQueue([q.request_id, ...rest])
    }
    if (runId && ACTIVE_STATES.has(status)) {
      await stopRun()
    }
  }

  const queueListRef = useRef<HTMLDivElement>(null)
  const queueDrag = useRef<{ id: string; from: number; startY: number; moved: boolean; slot: number | null } | null>(
    null,
  )
  const [queueDraggingId, setQueueDraggingId] = useState('')
  const [queueDropSlot, setQueueDropSlot] = useState<number | null>(null)

  const onQueueDown = (event: React.PointerEvent<HTMLElement>, itemId: string, index: number) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('.ai-queue-ops')) return
    queueDrag.current = { id: itemId, from: index, startY: event.clientY, moved: false, slot: null }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {}
  }

  const onQueueMove = (event: React.PointerEvent<HTMLElement>) => {
    const state = queueDrag.current
    if (!state) return
    if (!state.moved && Math.abs(event.clientY - state.startY) < 4) return
    if (!state.moved) {
      state.moved = true
      setQueueDraggingId(state.id)
    }
    const listNode = queueListRef.current
    if (!listNode) return
    const nodes = [...listNode.querySelectorAll<HTMLElement>('.ai-queue-item')]
    let slot = 0
    for (const node of nodes) {
      const rect = node.getBoundingClientRect()
      if (rect.top + rect.height / 2 < event.clientY) slot += 1
    }
    state.slot = slot
    setQueueDropSlot(slot)
  }

  const resetQueueDrag = () => {
    queueDrag.current = null
    setQueueDraggingId('')
    setQueueDropSlot(null)
  }

  const onQueueUp = () => {
    const state = queueDrag.current
    if (!state) return
    const { from, slot, moved } = state
    resetQueueDrag()
    if (!moved || slot === null) return
    const target = slot > from ? slot - 1 : slot
    if (target !== from) {
      const ids = queue.map((q) => q.request_id)
      const [item] = ids.splice(from, 1)
      ids.splice(target, 0, item)
      void reorderQueue(ids)
    }
  }

  const stopRun = async () => {
    if (!activeId || !runId) return
    try {
      const response = await AssistantClient.request(activeId, `/stop`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ run_id: runId }),
      })
      if (!response.ok) await fetchMessages(activeId)
    } catch {
      if (activeIdRef.current === activeId) setError(msg.asNotConfirmed)
    }
  }

  const visibleItems = useMemo(() => {
    let lastUserId = 0
    const outputsByCallId = new Map<string, AgentRow['item']>()
    for (const row of rows) {
      if (row.kind === 'user') lastUserId = row.id
      if (row.item?.type === 'function_call_output' && row.item.call_id) outputsByCallId.set(row.item.call_id, row.item)
    }
    const list: Block[] = []
    let turnStarted = 0

    const ensureTurn = (r: AgentRow): TurnBlock => {
      const prev = list[list.length - 1]
      if (prev && prev.kind === 'turn') {
        if (r.created_at > prev.ended) prev.ended = r.created_at
        if (typeof r.credits === 'number') prev.credits = r.credits
        return prev
      }
      const next: TurnBlock = {
        kind: 'turn',
        id: r.id,
        started: turnStarted || r.created_at,
        ended: r.created_at,
        parts: [],
        cards: [],
        credits: typeof r.credits === 'number' ? r.credits : null,
        lastAssistantId: 0,
      }
      list.push(next)
      return next
    }

    for (const r of rows) {
      if (r.kind === 'user' && r.item?.type === 'message') {
        turnStarted = r.created_at
        const text = extractRowText(r)
        list.push({ kind: 'user', id: r.id, created: r.created_at, text, files: r.files })
      } else if (r.item?.type === 'function_call') {
        const turn = ensureTurn(r)
        const cid = r.item.call_id || ''
        const output = cid ? outputsByCallId.get(cid) : undefined
        const waiting = !output && ACTIVE_STATES.has(status) && r.id > lastUserId
        let argSummary = ''
        if (!r.item.summary && typeof r.item.arguments === 'string') {
          try {
            const parsed = JSON.parse(r.item.arguments)
            if (typeof parsed?.summary === 'string') argSummary = parsed.summary.trim()
          } catch {}
        }
        const entry: StepEntry = {
          key: `t-${r.id}`,
          label: r.item.summary || argSummary || stepLabel(r.item.name, lang),
          toolName: r.item.name,
          input: r.item.arguments,
          output: output?.output,
          error: output?.error,
          done: !waiting,
          failed: output?.failed,
          unconfirmed: output ? output.unconfirmed : !waiting,
        }
        const lastPart = turn.parts[turn.parts.length - 1]
        if (lastPart && lastPart.kind === 'steps') {
          lastPart.steps.push(entry)
        } else {
          turn.parts.push({ kind: 'steps', id: r.id, steps: [entry] })
        }
        if (!output || output.failed || output.unconfirmed) continue
        const filePaths: string[] = []
        if (r.item.name === 'write_file' && output.filePath) {
          filePaths.push(output.filePath)
        } else if (r.item.name === 'sandbox_run' || r.item.name === 'generate_image') {
          if (output.filePath) filePaths.push(output.filePath)
          if (typeof output.output === 'string') {
            try {
              const parsed = JSON.parse(output.output)
              if (parsed && typeof parsed === 'object') {
                if (typeof parsed.path === 'string' && parsed.path.startsWith('/')) filePaths.push(parsed.path)
                if (Array.isArray(parsed.saved_files)) {
                  for (const sf of parsed.saved_files) {
                    if (typeof sf === 'string' && sf.startsWith('/')) filePaths.push(sf)
                    else if (sf && typeof sf === 'object' && typeof sf.path === 'string' && sf.path.startsWith('/'))
                      filePaths.push(sf.path)
                  }
                }
              }
            } catch {}
          }
        }
        if (filePaths.length > 0) {
          for (const path of [...new Set(filePaths)]) {
            const appId = appForFile(path).id
            if (!turn.cards.some((card) => card.key === path)) {
              turn.cards.push({
                key: path,
                appId,
                filePath: path,
                title: path.split('/').pop() || appName(appId, lang),
                sub: path,
              })
            }
          }
        } else if (r.item.name === 'desktop' && output.appId) {
          const appId = output.appId
          if (!turn.cards.some((card) => card.key === appId)) {
            turn.cards.push({
              key: appId,
              appId,
              title: appName(appId, lang),
              sub: '',
            })
          }
        }
      } else if (r.kind === 'assistant' && r.item?.type === 'message') {
        const text = extractRowText(r)
        if (text) {
          const turn = ensureTurn(r)
          turn.parts.push({ kind: 'text', id: r.id, created: r.created_at, text })
          turn.lastAssistantId = r.id
        }
      } else if (r.kind === 'status' && r.display?.text) {
        list.push({
          kind: 'status',
          id: r.id,
          text:
            r.source === 'compaction'
              ? msg.asCompaction
              : r.item?.code === 'stopped'
                ? msg.asStopped
                : r.item?.code === 'credits_exhausted'
                  ? msg.asNoCredits
                  : r.display.text || msg.asIncomplete,
        })
      }
    }
    return list
  }, [rows, lang, msg, status])

  const historySegments = useMemo(() => {
    const dates = new Map(rows.map((row) => [row.id, new Date(row.created_at)]))
    const formatter = new Intl.DateTimeFormat(lang, { dateStyle: 'long' })
    const segments: { key: string; date: string; showDate: boolean; items: typeof visibleItems }[] = []
    let previousDay = ''
    for (const item of visibleItems) {
      const day = formatter.format(dates.get(item.id)!)
      const key = day + '/' + Math.floor(item.id / 24)
      if (segments[segments.length - 1]?.key !== key) {
        segments.push({ key, date: day, showDate: day !== previousDay, items: [] })
        previousDay = day
      }
      segments[segments.length - 1].items.push(item)
    }
    return segments
  }, [rows, visibleItems, lang])

  const copyMessage = (id: number, text: string) => {
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopiedId(id)
        window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1400)
      })
      .catch(() => {})
  }

  const formatClock = useCallback(
    (ts: number) => new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }).format(ts),
    [lang],
  )

  const liveSteps: StepEntry[] = useMemo(() => {
    const out: StepEntry[] = []
    for (const lt of liveTools) {
      if (rows.some((r) => r.item?.call_id === lt.call_id)) continue
      out.push({
        key: `live-${lt.call_id}`,
        label: lt.summary || stepLabel(lt.name, lang),
        toolName: lt.name,
        done: false,
      })
    }
    return out
  }, [liveTools, rows, lang])

  const isCreditsExhausted = false
  const describedError = useMemo(() => (error ? describeAiError(error, lang) : null), [error, lang])

  return (
    <div className={`ai-shell ${isCompact ? 'compact' : ''}`} onClick={() => setMenuId(null)}>
      <SessionSidebar
        {...{
          sessions,
          lang,
          msg,
          t,
          setMenuId,
          updateSession,
          activeId,
          navigation,
          setActiveId,
          isCompact,
          setSidebarOpen,
          menuId,
          renameSession,
          deleteSession,
          sidebarOpen,
          setRows,
          clearBuffer,
          setStreamText,
          setLiveTools,
          cursor,
          loadSessions,
        }}
      />

      <div className="ai-main">
        <header className="ai-head">
          <div className="ai-head-left">
            {isCompact ? (
              <span
                className="ring"
                style={{ width: 18, height: 18, ['--rw' as string]: '2.6px', flexShrink: 0 }}
                aria-hidden="true"
              />
            ) : (
              <button
                type="button"
                className="ai-icon-btn"
                onClick={() => setSidebarOpen((v) => !v)}
                title={msg.asHistory}
                aria-label={msg.asHistory}
                aria-expanded={sidebarOpen}
              >
                <Glyph name="side" size={16} />
              </button>
            )}
            <button
              type="button"
              className="ai-head-title"
              onClick={() => activeSession && renameSession(activeSession)}
              title={activeSession ? t.rename : t.brand}
            >
              {activeSession ? activeSession.title || t.untitled : t.brand}
            </button>
          </div>
          <div className="ai-head-right">
            {(isCompact || !sidebarOpen) && (
              <button
                type="button"
                className="ai-icon-btn"
                title={t.newChat}
                aria-label={t.newChat}
                onClick={() => {
                  navigation.current++
                  setActiveId(null)
                  setRows([])
                  clearBuffer()
                  setStreamText('')
                  setLiveTools([])
                }}
              >
                <Glyph name="edit" size={16} />
              </button>
            )}
            {isCompact && (
              <button
                type="button"
                className="ai-icon-btn"
                title={msg.asHistory}
                aria-label={msg.asHistory}
                onClick={() => setSidebarOpen((v) => !v)}
              >
                <Glyph name="clock" size={16} />
              </button>
            )}
            {onCloseSidebar && (
              <button
                type="button"
                className="ai-icon-btn"
                title={msg.close}
                aria-label={msg.close}
                onClick={onCloseSidebar}
              >
                <Glyph name="x" size={16} />
              </button>
            )}
          </div>
        </header>

        {showConnecting && (
          <div style={{ padding: '8px 14px 0' }}>
            <div className="note info">
              <span className="spinner" />
              <span>{t.connecting}</span>
            </div>
          </div>
        )}

        <MessageList
          {...{
            listRef,
            bottomPinned,
            setShowScrollBtn,
            olderCursor,
            loadingOlder,
            loadOlder,
            msg,
            activeId,
            loadedId,
            initializing: !sessionsLoaded && !activeId && !compact,
            visibleItems,
            pending,
            streamText,
            liveSteps,
            windowContext,
            t,
            submitPrompt,
            historySegments,
            busy,
            queue,
            setRecallTarget,
            formatClock,
            lang,
            onOpenAppRef,
            copiedId,
            copyMessage,
            forkConversation,
            rows,
            sending,
            isCreditsExhausted,
          }}
        />

        {hasLlmKey === false && !error && (
          <div role="status" className="ai-error" style={{ background: 'color-mix(in srgb, #f59e0b 12%, var(--surface))', borderColor: 'color-mix(in srgb, #f59e0b 32%, transparent)', color: 'var(--ink)' }}>
            <span style={{ flex: 1 }}>
              {lang.startsWith('zh')
                ? '尚未配置 AI 模型密钥（BYOK）。填写你自己的 API Key（支持 OpenAI、Claude、DeepSeek、Ollama 等）后即可开始对话。'
                : 'No API key configured yet. Add your own key (OpenAI, Claude, DeepSeek, Ollama, etc.) in Settings to start chatting.'}
            </span>
            <button
              type="button"
              className="btn pri"
              style={{ flex: 'none', height: 28, padding: '0 10px', fontSize: 12 }}
              onClick={openAiSettings}
            >
              {lang.startsWith('zh') ? '去配置 Key' : 'Configure Key'}
            </button>
          </div>
        )}

        {describedError && (
          <div role="alert" className="ai-error" style={{ alignItems: 'flex-start', gap: 10 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{describedError.title}</div>
              <div style={{ fontSize: 12, opacity: 0.9, marginTop: 2, lineHeight: 1.45 }}>
                {describedError.hint}
              </div>
            </div>
            {describedError.action === 'settings' && (
              <button
                type="button"
                className="btn pri"
                style={{ flex: 'none', height: 28, padding: '0 10px', fontSize: 12 }}
                onClick={openAiSettings}
              >
                {lang.startsWith('zh') ? '打开 AI 设置' : 'AI Settings'}
              </button>
            )}
            <button type="button" aria-label={msg.close} onClick={() => setError('')}>
              <Glyph name="x" size={14} />
            </button>
          </div>
        )}

        <Composer
          {...{
            showScrollBtn,
            t,
            scrollToBottom,
            windowContext,
            attachedPaths,
            setAttachedPaths,
            queue,
            msg,
            queueListRef,
            queueDropSlot,
            queueDraggingId,
            onQueueDown,
            onQueueMove,
            onQueueUp,
            resetQueueDrag,
            queueDrag,
            lang,
            status,
            interruptWithQueued,
            removeQueued,
            submitPrompt,
            setUploads,
            draftKey,
            activeIdRef,
            activeId,
            setError,
            textareaRef,
            input,
            setInput,
            composingRef,
            setFilePickerOpen,
            runId,
            ACTIVE_STATES,
            stopRun,
            uploading,
            pending,
            busy,
          }}
        />
      </div>

      {/* 引用文件直接复用 FileManager open 模式 */}
      <WinDialog open={filePickerOpen} title={t.chooseFile} wide onClose={() => setFilePickerOpen(false)}>
        <div style={{ height: 380, margin: '4px -20px -4px' }}>
          <FileManager
            lang={lang}
            m={msg}
            mode="open"
            onPickFile={(entry) => {
              setAttachedPaths((prev) => (prev.includes(entry.path) ? prev : [...prev, entry.path]))
              setFilePickerOpen(false)
            }}
            onCancel={() => setFilePickerOpen(false)}
          />
        </div>
      </WinDialog>

      <PromptDialog
        open={!!renameTarget}
        title={t.rename}
        initialValue={renameTarget?.title || ''}
        confirmLabel={msg.save}
        cancelLabel={msg.cancel}
        validate={(v) => (!v ? ' ' : v.length > 120 ? '120' : '')}
        onConfirm={(next) => renameTarget && void commitRenameSession(renameTarget, next)}
        onClose={() => setRenameTarget(null)}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        title={t.remove}
        message={fmt(msg.asRemoveConfirm, { title: deleteTarget?.title || t.untitled })}
        confirmLabel={t.remove}
        cancelLabel={msg.cancel}
        danger
        onConfirm={() => deleteTarget && void commitDeleteSession(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
      />

      <WinDialog
        open={!!recallTarget}
        title={translate(lang, 'uiRecallMessage2')}
        onClose={() => {
          if (!recalling) setRecallTarget(null)
        }}
        footer={
          <>
            <button
              type="button"
              className="btn danger"
              disabled={recalling || busy}
              onClick={() => recallTarget && void recallMessage(recallTarget, false)}
            >
              {translate(lang, 'uiRecallHere')}
            </button>
            <button
              type="button"
              className="btn pri"
              disabled={recalling}
              onClick={() => recallTarget && void recallMessage(recallTarget, true)}
            >
              {translate(lang, 'uiContinueInNewChat')}
            </button>
          </>
        }
      >
        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: 'var(--ink-2)' }}>
          {translate(lang, 'uiRecallingHereDeletesThisMessageAndEverythingAfter')}
        </p>
      </WinDialog>
    </div>
  )
}

export function NativeApp({ ctx, win }: import('../AppHost').AppHostProps) {
  return (
    <AssistantApp
      windowId={win.id}
      lang={ctx.lang}
      onOpenApp={ctx.onOpenApp}
      connection={ctx.connection}
      onAppsChanged={ctx.onAppsChanged}
      onFileWritten={ctx.onFileWritten}
    />
  )
}
