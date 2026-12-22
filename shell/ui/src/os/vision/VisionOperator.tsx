import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import AppIcon from '../../kit/AppIcon'
import MarkdownView from '../../kit/MarkdownView'
import { MESSAGES, intlLocaleFor, t, type Language } from '../../lib/i18n'
import { servicesApi } from '../../lib/api'
import type { DesktopConnection } from '../DesktopConnection'
import { AssistantClient, type AssistantEvent } from '../../apps/assistant/AssistantClient'
import { stepLabel } from '../../apps/assistant/TurnSteps'
import type { AgentRow } from '../../apps/assistant/model'
import './vision.css'

const TASKBAR_SESSION_ID = 'taskbar'
const ACTIVE_STATES = new Set(['queued', 'preparing', 'responding', 'tools', 'compacting', 'stopping'])

type Level = 'bar' | 'intro' | 'peek' | 'stream'
type FlowState = 'running' | 'done' | 'error'

interface FlowTurn {
  id: string
  task: string
  reply: string
  steps: string[]
  state: FlowState
  created_at: number
}

interface Props {
  open: boolean
  onClose: () => void
  onRunningChange: (running: boolean) => void
  onOpenSettings: () => void
  connection: DesktopConnection
  lang: Language
}

function fmtClock(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

function fmtHM(ts: number): string {
  const d = new Date(ts || Date.now())
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function dayKey(ts: number): string {
  const d = new Date(ts || Date.now())
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

function formatDayLabel(ts: number, lang: Language): string {
  const m = MESSAGES[lang]
  const d = new Date(ts || Date.now())
  const now = new Date()
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const diffDays = Math.round((startToday - startTarget) / 86_400_000)
  if (diffDays === 0) return m.flowToday
  if (diffDays === 1) return m.flowYesterday
  return new Intl.DateTimeFormat(intlLocaleFor(lang), { month: 'short', day: 'numeric' }).format(d)
}

function extractText(row: AgentRow): string {
  const item = row.item
  if (!item) return row.display?.text || ''
  if (typeof item.content === 'string') return item.content
  if (Array.isArray(item.content)) {
    return item.content
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .filter(Boolean)
      .join('\n')
  }
  if (typeof item.text === 'string') return item.text
  return row.display?.text || ''
}

function rowsToTurns(
  rows: AgentRow[],
  lang: Language,
  running: boolean,
  streamText: string,
  liveTools: Array<{ call_id: string; name: string; summary?: string }>,
): FlowTurn[] {
  const turns: FlowTurn[] = []
  let current: FlowTurn | null = null

  for (const row of rows) {
    const item = row.item
    const role = item?.role
    const type = item?.type
    if (role === 'user' || row.kind === 'user') {
      const task = (row.display?.text || extractText(row)).trim()
      if (!task) continue
      current = {
        id: String(row.id),
        task,
        reply: '',
        steps: [],
        state: 'done',
        created_at: row.created_at || Date.now(),
      }
      turns.push(current)
      continue
    }
    if (!current) continue
    if (row.kind === 'status' && row.display?.text) {
      current.reply = row.display.text
      current.state = 'error'
      continue
    }
    if (type === 'function_call') {
      const name = typeof item?.name === 'string' ? item.name : undefined
      let summary = ''
      try {
        const parsed = typeof item?.arguments === 'string' ? JSON.parse(item.arguments) : item?.arguments
        if (parsed && typeof parsed.summary === 'string') summary = parsed.summary.trim()
      } catch {}
      current.steps.push(summary || stepLabel(name, lang))
      continue
    }
    if (role === 'assistant' || type === 'message') {
      const text = extractText(row).trim()
      if (text) current.reply = current.reply ? `${current.reply}\n\n${text}` : text
    }
  }

  const last = turns[turns.length - 1]
  if (last && running) {
    last.state = 'running'
    if (streamText.trim()) {
      last.reply = last.reply ? `${last.reply}\n\n${streamText.trim()}` : streamText.trim()
    }
    for (const tool of liveTools) {
      const label = tool.summary?.trim() || stepLabel(tool.name, lang)
      if (!last.steps.includes(label)) last.steps.push(label)
    }
  }

  return turns
}

export default function VisionOperator({
  open,
  onClose,
  onRunningChange,
  onOpenSettings,
  connection,
  lang,
}: Props) {
  const m = MESSAGES[lang]
  const zh = lang.startsWith('zh')
  const presets = [
    { app: 'documents', title: m.visionPresetDocTitle, text: m.visionPresetDocPrompt },
    { app: 'store', title: m.visionPresetStoreTitle, text: m.visionPresetStorePrompt },
    { app: 'calendar', title: m.visionPresetCalTitle, text: m.visionPresetCalPrompt },
  ]

  const [hasKey, setHasKey] = useState<boolean | null>(null)
  const [rows, setRows] = useState<AgentRow[]>([])
  const [status, setStatus] = useState('idle')
  const [streamText, setStreamText] = useState('')
  const [liveTools, setLiveTools] = useState<Array<{ call_id: string; name: string; summary?: string }>>([])
  const [loaded, setLoaded] = useState(false)
  const [level, setLevel] = useState<Level>('bar')
  const [openId, setOpenId] = useState<string | null>(null)
  const [stepsId, setStepsId] = useState<string | null>(null)
  const [prompt, setPrompt] = useState('')
  const [elapsed, setElapsed] = useState(0)

  const inputRef = useRef<HTMLInputElement | null>(null)
  const flowRef = useRef<HTMLDivElement | null>(null)
  const levelRef = useRef<Level>('bar')
  levelRef.current = level
  const eventSeq = useRef(0)

  const running = ACTIVE_STATES.has(status)

  useEffect(() => {
    const check = () => {
      void servicesApi
        .getLlm()
        .then((p) => setHasKey(Boolean(p.has_key)))
        .catch(() => setHasKey(false))
    }
    check()
    window.addEventListener('wandesk-model', check)
    return () => window.removeEventListener('wandesk-model', check)
  }, [])

  const items: FlowTurn[] = useMemo(
    () => rowsToTurns(rows, lang, running, streamText, liveTools),
    [rows, lang, running, streamText, liveTools],
  )
  const itemsRef = useRef<FlowTurn[]>([])
  itemsRef.current = items

  useEffect(() => {
    onRunningChange(running)
  }, [running, onRunningChange])

  const fetchTaskbarMessages = useCallback(async () => {
    try {
      const res = await AssistantClient.request(TASKBAR_SESSION_ID, '/messages', { credentials: 'same-origin' })
      if (!res.ok) {
        setLoaded(true)
        return
      }
      const data = (await res.json()) as {
        rows?: AgentRow[]
        snapshot?: {
          seq?: number
          status?: string
          streams?: { text: string }[]
          tools?: { call_id: string; name: string; summary?: string }[]
        }
      }
      if (Array.isArray(data.rows)) setRows(data.rows)
      if (data.snapshot) {
        if (typeof data.snapshot.seq === 'number') eventSeq.current = Math.max(eventSeq.current, data.snapshot.seq)
        if (data.snapshot.status) setStatus(data.snapshot.status)
        setStreamText((data.snapshot.streams || []).map((s) => s.text || '').join(''))
        setLiveTools(data.snapshot.tools || [])
      }
    } catch {
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    let alive = true
    let initial = true
    const unsubscribe = connection.subscribe({
      onConnection(connected) {
        if (!alive) return
        if (initial || connected) void fetchTaskbarMessages()
        initial = false
      },
      onMessage(raw) {
        if (!alive) return
        const msg = raw as AssistantEvent
        if (!msg || msg.session_id !== TASKBAR_SESSION_ID) return
        const seq = msg.seq ?? (msg.type === 'snapshot' ? msg.snapshot.seq : undefined)
        if (typeof seq === 'number') {
          if (seq <= eventSeq.current) return
          eventSeq.current = seq
        }
        if (msg.type === 'snapshot') {
          setStatus(msg.snapshot.status)
          setStreamText((msg.snapshot.streams || []).map((s) => s.text || '').join(''))
          setLiveTools(msg.snapshot.tools || [])
          return
        }
        if (msg.type === 'state') {
          setStatus(msg.status)
          if (!ACTIVE_STATES.has(msg.status)) {
            setStreamText('')
            setLiveTools([])
          }
          return
        }
        if (msg.type === 'messages') {
          setRows((prev) => {
            const byId = new Map(prev.map((r) => [r.id, r]))
            for (const row of msg.rows) byId.set(row.id, row)
            return [...byId.values()].sort((a, b) => a.id - b.id)
          })
          setStreamText('')
          return
        }
        if (msg.type === 'event') {
          if (msg.event === 'message' && typeof msg.data?.delta === 'string') {
            setStreamText((prev) => prev + msg.data.delta)
          } else if (msg.event === 'function_call' && msg.data?.call_id) {
            setLiveTools((prev) =>
              prev.some((x) => x.call_id === msg.data.call_id) ? prev : [...prev, msg.data],
            )
          }
        }
      },
    })
    return () => {
      alive = false
      unsubscribe()
    }
  }, [connection, fetchTaskbarMessages])

  const prevOpen = useRef(false)
  useEffect(() => {
    if (open && !prevOpen.current) {
      if (running) {
        setLevel((lv) => (lv === 'bar' ? 'peek' : 'bar'))
      } else {
        setLevel(itemsRef.current.length ? 'bar' : 'intro')
        window.setTimeout(() => inputRef.current?.focus(), 60)
      }
    } else if (!open && prevOpen.current && !running) {
      setLevel('bar')
    }
    prevOpen.current = open
  }, [open, running])

  useEffect(() => {
    if (loaded && open && !running && items.length === 0 && level === 'bar') {
      setLevel('intro')
    }
  }, [loaded, open, running, items.length, level])

  useEffect(() => {
    if (!running) return
    const started = Date.now()
    setElapsed(0)
    const id = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - started) / 1000))
    }, 500)
    return () => clearInterval(id)
  }, [running])

  const stop = useCallback(() => {
    void AssistantClient.request(TASKBAR_SESSION_ID, '/stop', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }).catch(() => {})
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (running) {
        stop()
      } else if (open) {
        if (levelRef.current !== 'bar') setLevel('bar')
        else onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [running, open, onClose, stop])

  const toggleRing = () => {
    if (level !== 'bar') {
      setLevel('bar')
      return
    }
    if (!items.length) {
      setLevel('intro')
      return
    }
    if (running) {
      setLevel('peek')
      setOpenId(items[items.length - 1]?.id ?? null)
      return
    }
    setOpenId(null)
    setStepsId(null)
    setLevel('stream')
    if (flowRef.current) flowRef.current.scrollTop = 0
  }

  const runTask = useCallback(
    async (raw: string) => {
      const task = raw.trim()
      if (!task || running) return
      if (hasKey === false) {
        onOpenSettings()
        return
      }
      setPrompt('')
      setStreamText('')
      setLiveTools([])
      setStatus('queued')
      setLevel('peek')
      setStepsId(null)
      try {
        const res = await AssistantClient.request(TASKBAR_SESSION_ID, '/messages', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            request_id: crypto.randomUUID(),
            client_id: connection.clientId,
            text: task,
            selection: {},
          }),
        })
        if (!res.ok) {
          setStatus('idle')
          setPrompt(task)
        }
      } catch {
        setStatus('idle')
        setPrompt(task)
      }
    },
    [running, hasKey, onOpenSettings, connection.clientId],
  )

  const tailIdx = items.length - 1
  const nowStep = liveTools[liveTools.length - 1]
  const nowText = nowStep
    ? nowStep.summary?.trim() || stepLabel(nowStep.name, lang)
    : streamText.trim().slice(-60) || m.asWorking

  const renderItem = (it: FlowTurn, idx: number) => {
    const isLatest = idx === tailIdx
    const isRun = it.state === 'running'
    const isOpen = openId === it.id || (level === 'peek' && isLatest)
    const showSteps = stepsId === it.id
    const stateClass = it.state === 'running' ? 'run' : it.state === 'error' ? 'err' : 'done'

    const metaBits: string[] = []
    if (!isRun) metaBits.push(fmtHM(it.created_at))
    if (it.steps.length) metaBits.push(`${it.steps.length} · ${m.asActions}`)

    return (
      <div
        key={it.id}
        className={`vf-it ${idx === 0 ? 'first' : ''} ${isOpen ? 'open' : ''} ${showSteps ? 'steps' : ''}`}
      >
        <div
          className="vf-row"
          onClick={() => {
            if (isOpen && level === 'peek') {
              setLevel('bar')
              return
            }
            setOpenId(openId === it.id ? null : it.id)
          }}
        >
          <span className="vf-nd">
            <span className={`vf-ndi ${stateClass}`}>
              {isRun ? <span className="vf-nd-ring" aria-hidden="true" /> : <span className="vf-nd-dot" aria-hidden="true" />}
            </span>
          </span>
          <span className="vf-cmd">{it.task}</span>
          {it.reply && !isOpen && <span className="vf-out">{it.reply}</span>}
          <span className="vf-meta">{metaBits.join(' · ')}</span>
          <svg className="vf-chev" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 18l6-6-6-6" />
          </svg>
        </div>

        <div className="vf-body">
          <div className="vf-body-in">
            <div className="vf-pad">
              {it.reply ? (
                <div className="vf-ans">
                  <MarkdownView text={it.reply} lang={lang} />
                </div>
              ) : isRun ? (
                <div className="vf-ans">{nowText}</div>
              ) : null}

              <div className="vf-acts">
                {it.steps.length > 0 && (
                  <button
                    type="button"
                    className={`vf-act ${showSteps ? 'on' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      setStepsId(showSteps ? null : it.id)
                    }}
                  >
                    {`${m.asActions} (${it.steps.length})`}
                  </button>
                )}
              </div>

              {it.steps.length > 0 && (
                <div className="vf-steps">
                  <div className="vf-steps-in">
                    <div className="vf-stlist">
                      {it.steps.map((s, si) => (
                        <div key={si} className="vf-st">
                          <span className="vf-stn">{si + 1}</span>
                          <span>{s}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    )
  }

  const olderNodes: React.ReactNode[] = []
  let lastDay = ''
  items.forEach((it, idx) => {
    const dk = dayKey(it.created_at)
    if (dk !== lastDay) {
      if (idx < tailIdx) {
        olderNodes.push(
          <div key={`day-${dk}-${idx}`} className="vf-day">
            {formatDayLabel(it.created_at, lang)}
          </div>,
        )
      }
      lastDay = dk
    }
    if (idx === 0) {
      olderNodes.push(
        <div key="welcome-node" className="vf-it vf-hello first">
          <div className="vf-row">
            <span className="vf-nd">
              <span className="vf-ndi">
                <span className="vf-nd-ring" aria-hidden="true" />
              </span>
            </span>
            <span className="vf-hi">{m.flowWelcomeTitle}</span>
            <span className="vf-out">{m.flowWelcomeBody}</span>
          </div>
        </div>,
      )
    }
    if (idx < tailIdx) olderNodes.push(renderItem(it, idx))
  })

  const visible = open || running
  const upMode = level === 'intro' ? 'intro' : 'flow'

  return (
    <div
      className="vcap"
      data-view={visible ? (running ? 'running' : 'compose') : 'idle'}
      data-level={level}
      data-up={upMode}
      data-vision-hud="1"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="vf-up">
        <div className="vf-up-in">
          <div className="vf-intro">
            <div className="vcap-cap">
              <span>{m.visionSuggestionsTitle}</span>
            </div>
            {presets.map((p, i) => (
              <button
                key={p.app}
                type="button"
                className={`vcap-sug ${i === presets.length - 1 ? 'last' : ''}`}
                onClick={() => void runTask(p.text)}
              >
                <AppIcon id={p.app} size={28} />
                <span className="vcap-sug-txt">
                  <b>{p.title}</b>
                  <small>{p.text}</small>
                </span>
                <span className="vcap-sug-go" aria-hidden="true">
                  ↵
                </span>
              </button>
            ))}
          </div>

          <div className="vf-flow" ref={flowRef}>
            <div className="vf-flow-in">
              {tailIdx > 0 && (
                <button type="button" className="vf-more" onClick={() => setLevel('stream')}>
                  <span>{t(lang, 'flowEarlier', { n: tailIdx })}</span>
                </button>
              )}
              <div className="vf-older">
                <div className="vf-older-in">{olderNodes}</div>
              </div>
              {items.length > 0 && renderItem(items[tailIdx], tailIdx)}
            </div>
          </div>
        </div>
      </div>

      {running ? (
        <div className="vcap-row">
          <button type="button" className="vf-ringbtn" onClick={toggleRing} aria-label={m.visionToggleSteps}>
            <span className="vcap-ring spin" aria-hidden="true" />
          </button>
          <div className="vcap-now look">
            <span>{nowText}</span>
          </div>
          <span className="vcap-meta">{fmtClock(elapsed)}</span>
          <button type="button" className="vcap-stop" onClick={stop}>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
              <rect x="2" y="2" width="8" height="8" rx="1.6" />
            </svg>
            <span>{m.visionStop}</span>
          </button>
        </div>
      ) : hasKey === false ? (
        <div className="vcap-row">
          <button type="button" className="vf-ringbtn" onClick={toggleRing} aria-label={m.visionToggleSteps}>
            <span className="vcap-ring" aria-hidden="true" />
          </button>
          <div className="vf-broke">
            <span>{zh ? '配置模型密钥后即可使用桌面助理' : 'Set your model key to start'}</span>
          </div>
          <button type="button" className="vf-topup" onClick={onOpenSettings}>
            {zh ? '去设置' : 'Settings'}
          </button>
        </div>
      ) : (
        <form
          className="vcap-row"
          onSubmit={(e) => {
            e.preventDefault()
            void runTask(prompt)
          }}
        >
          <button type="button" className="vf-ringbtn" onClick={toggleRing} aria-label={m.visionToggleSteps}>
            <span className="vcap-ring" aria-hidden="true" />
          </button>
          <input
            ref={inputRef}
            className="vcap-inp"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={m.visionPlaceholder}
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="submit"
            className="vcap-send"
            disabled={!prompt.trim() || !loaded}
            aria-label={m.visionRun}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 19V5" />
              <path d="M5 12l7-7 7 7" />
            </svg>
          </button>
        </form>
      )}
    </div>
  )
}
