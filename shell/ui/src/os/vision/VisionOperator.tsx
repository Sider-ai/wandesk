import { useCallback, useEffect, useRef, useState } from 'react'
import {
  type AssistantFlowItem,
  type AssistantFlowState,
  type VisionModelId,
} from '@wandesk/shared/vision'
import AppIcon from '../../kit/AppIcon'
import {lazy,Suspense} from 'react'
const MarkdownView=lazy(()=>import('../../kit/MarkdownView'))
import { MESSAGES, intlLocaleFor, t, type Language } from '../../lib/i18n'
import { describeAiError, openAiSettings } from '../../lib/aiErrors'
import { desktopRuntime, runVisionTask } from './runTask'
import type { VisionAction } from './executeAction'
import './vision.css'

export type { VisionModelId } from '@wandesk/shared/vision'

type Level = 'bar' | 'intro' | 'peek' | 'stream'

interface Ripple {
  id: number
  x: number
  y: number
}

interface Props {
  open: boolean
  onClose: () => void
  onRunningChange: (running: boolean) => void
  onOpenSettings?: () => void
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

function formatDuration(sec: number, lang: Language): string {
  const s = Math.max(1, Math.round(sec))
  if (s < 60) return t(lang, 'flowDurSec', { s })
  return t(lang, 'flowDurMinSec', { m: Math.floor(s / 60), s: s % 60 })
}

function actionVerb(act: VisionAction, lang: Language): string {
  const m = MESSAGES[lang]
  switch (act.type) {
    case 'click': return m.visionActClick
    case 'double_click': return m.visionActDoubleClick
    case 'move': return m.visionActMove
    case 'drag': return m.visionActDrag
    case 'scroll': return m.visionActScroll
    case 'type': return m.visionActType
    case 'keypress': return (act.keys || []).join('+') || m.visionActKey
    case 'wait': return m.visionActWait
    default: return ''
  }
}

function formatLocalAction(act: VisionAction, lang: Language): string {
  const m = MESSAGES[lang]
  switch (act.type) {
    case 'screenshot': return m.visionActInspect
    case 'click': return `${m.visionActClick} (${act.x}, ${act.y})`
    case 'double_click': return `${m.visionActDoubleClick} (${act.x}, ${act.y})`
    case 'move': return `${m.visionActMove} (${act.x}, ${act.y})`
    case 'drag': return m.visionActDrag
    case 'scroll': return m.visionActScroll
    case 'type': return `${m.visionActType} "${String(act.text || '').slice(0, 22)}"`
    case 'keypress': return `${m.visionActKey} ${(act.keys || []).join('+')}`
    case 'wait': return m.visionActWait
    default: return act.type
  }
}

async function fetchFlowList(): Promise<AssistantFlowItem[]> {
  const res = await fetch('/api/desktop/assistant-flow?limit=60', { credentials: 'same-origin' })
  if (!res.ok) return []
  const data = (await res.json().catch(() => null)) as { items?: AssistantFlowItem[] } | null
  return Array.isArray(data?.items) ? data.items : []
}

async function apiStartFlow(task: string, model: string): Promise<AssistantFlowItem | null> {
  const res = await fetch('/api/desktop/assistant-flow', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ task, model }),
  })
  if (!res.ok) return null
  const data = (await res.json().catch(() => null)) as { item?: AssistantFlowItem } | null
  return data?.item ?? null
}

async function apiFinishFlow(
  id: string,
  payload: {
    state: Exclude<AssistantFlowState, 'running'>
    reply: string
    apps: string[]
    steps: string[]
    step_count: number
    seconds: number
  },
): Promise<AssistantFlowItem | null> {
  const res = await fetch(`/api/desktop/assistant-flow/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!res.ok) return null
  const data = (await res.json().catch(() => null)) as { item?: AssistantFlowItem } | null
  return data?.item ?? null
}

export default function VisionOperator({
  open,
  onClose,
  onRunningChange,
  onOpenSettings,
  lang,
}: Props) {
  const m = MESSAGES[lang]
  const zh = lang.startsWith('zh')
  const goSettings = () => {
    onClose()
    if (onOpenSettings) onOpenSettings()
    else openAiSettings()
  }
  const [hasLlmKey, setHasLlmKey] = useState<boolean | null>(null)
  useEffect(() => {
    let alive = true
    const check = () => {
      void fetch('/api/desktop/services/llm')
        .then((r) => (r.ok ? r.json() : null))
        .then((c) => {
          if (alive && c) setHasLlmKey(Boolean(c.has_key))
        })
        .catch(() => {})
    }
    check()
    window.addEventListener('wandesk-model', check)
    return () => {
      alive = false
      window.removeEventListener('wandesk-model', check)
    }
  }, [])
  const presets = [
    { app: 'documents', title: m.visionPresetDocTitle, text: m.visionPresetDocPrompt },
    { app: 'store', title: m.visionPresetStoreTitle, text: m.visionPresetStorePrompt },
    { app: 'calendar', title: m.visionPresetCalTitle, text: m.visionPresetCalPrompt },
  ]

  const model: VisionModelId = ""
  const [items, setItems] = useState<AssistantFlowItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [level, setLevel] = useState<Level>('bar')
  const [openId, setOpenId] = useState<string | null>(null)
  const [stepsId, setStepsId] = useState<string | null>(null)
  const [prompt, setPrompt] = useState('')
  const [running, setRunning] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [nowText, setNowText] = useState('')
  const [nowLooking, setNowLooking] = useState(true)
  const [cursor, setCursor] = useState<{ visible: boolean; x: number; y: number; tag: string }>({
    visible: false,
    x: 0,
    y: 0,
    tag: '',
  })
  const [ripples, setRipples] = useState<Ripple[]>([])

  const abortRef = useRef<AbortController | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const flowRef = useRef<HTMLDivElement | null>(null)
  const levelRef = useRef<Level>('bar')
  levelRef.current = level
  const itemsRef = useRef<AssistantFlowItem[]>([])
  itemsRef.current = items


  useEffect(() => () => abortRef.current?.abort(), [])

  useEffect(() => {
    onRunningChange(running)
  }, [running, onRunningChange])

  // Load persisted flow timeline once on mount
  useEffect(() => {
    let alive = true
    void fetchFlowList().then((list) => {
      if (!alive) return
      setItems(list)
      setLoaded(true)
    })
    return () => {
      alive = false
    }
  }, [])

  // Handle taskbar open / close transitions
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
    if (loaded && open && !running && hasLlmKey !== false && items.length === 0 && level === 'bar') {
      setLevel('intro')
    }
  }, [loaded, open, running, hasLlmKey, items.length, level])

  useEffect(() => {
    if (!running) return
    const started = Date.now()
    setElapsed(0)
    const id = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - started) / 1000))
    }, 500)
    return () => clearInterval(id)
  }, [running])

  const spawnRipple = useCallback((x: number, y: number) => {
    const id = Date.now() + Math.random()
    setRipples((prev) => [...prev, { id, x, y }])
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id))
    }, 520)
  }, [])

  const stop = useCallback(() => {
    abortRef.current?.abort()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (running) {
        stop()
      } else if (open) {
        if (levelRef.current !== 'bar') {
          setLevel('bar')
        } else {
          onClose()
        }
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


  const runTask = async (taskText: string) => {
    const task = taskText.trim()
    if (!task || running || abortRef.current) return
    if (hasLlmKey === false) {
      goSettings()
      return
    }

    const ac = new AbortController()
    abortRef.current = ac
    const startedAt = Date.now()
    const startedItem = await apiStartFlow(task, model)
    const itemId = startedItem?.id || `local_${startedAt}`
    const initialItem: AssistantFlowItem = startedItem || {
      id: itemId,
      task,
      state: 'running',
      reply: '',
      apps: [],
      steps: [],
      step_count: 0,
      credits: 0,
      seconds: 0,
      model,
      created_at: startedAt,
    }

    const touchedApps: string[] = []
    const stepTexts: string[] = []

    setItems((prev) => [...prev, initialItem])
    setOpenId(itemId)
    setStepsId(null)
    setPrompt('')
    setRunning(true)
    setNowLooking(true)
    setNowText(m.visionObserving)
    setLevel((lv) => (lv === 'stream' ? 'stream' : 'bar'))
    setCursor({
      visible: true,
      x: Math.round(window.innerWidth * 0.5),
      y: Math.round(window.innerHeight * 0.5),
      tag: '',
    })

    const updateLiveItem = (patch: Partial<AssistantFlowItem>) => {
      setItems((prev) => prev.map((it) => (it.id === itemId ? { ...it, ...patch } : it)))
    }

    const runtime = desktopRuntime(ac.signal, {
      moveTo: (x, y) => setCursor((c) => ({ ...c, visible: true, x, y })),
      rippleAt: spawnRipple,
      touchApp: (appId) => {
        if (!touchedApps.includes(appId) && touchedApps.length < 3) {
          touchedApps.push(appId)
          updateLiveItem({ apps: [...touchedApps] })
        }
      },
    })

    let finalState: Exclude<AssistantFlowState, 'running'> = 'done'
    let finalReply = ''

    try {
      const result = await runVisionTask(
        task,
        model,
        ac.signal,
        runtime,
        (text, state) => {
          if (state === 'done') {
            stepTexts.push(text)
            updateLiveItem({ steps: [...stepTexts], step_count: stepTexts.length })
          }
        },
        (_curTurn, action, summary) => {
          setNowLooking(!action)
          const label = action
            ? summary || formatLocalAction(action, lang)
            : t(lang, 'visionObservingModel', {
                model: "BYOK",
              })
          setNowText(label)
          setCursor((c) => ({ ...c, tag: action ? actionVerb(action, lang) : '' }))
        },
        {
          observing: (curTurn, modelName) =>
            t(lang, 'visionTurnObserving', { turn: curTurn, model: modelName }),
          action: (act) => formatLocalAction(act, lang),
        },
        {
          itemId: startedItem?.id,
        },
      )
      finalState = 'done'
      finalReply = result
    } catch (err) {
      if (ac.signal.aborted) {
        finalState = 'stopped'
        finalReply = ''
      } else {
        finalState = 'error'
        finalReply = (err as Error)?.message || String(err)
      }
    } finally {
      const totalSeconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000))
      if (abortRef.current === ac) {
        abortRef.current = null
        setCursor((c) => ({ ...c, visible: false, tag: '' }))
      }
      setRunning(false)

      const persisted = startedItem?.id
        ? await apiFinishFlow(startedItem.id, {
            state: finalState,
            reply: finalReply,
            apps: touchedApps,
            steps: stepTexts,
            step_count: stepTexts.length,
            seconds: totalSeconds,
          })
        : null

      updateLiveItem(
        persisted || {
          state: finalState,
          reply: finalReply,
          apps: touchedApps,
          steps: stepTexts,
          step_count: stepTexts.length,
          credits: 0,
          seconds: totalSeconds,
        },
      )
      setOpenId(itemId)
      setLevel((lv) => (lv === 'stream' ? 'stream' : 'peek'))
      if (flowRef.current) flowRef.current.scrollTop = 0
    }
  }

  const lastItem = items[items.length - 1]
  const placeholder = !items.length
    ? m.visionPlaceholder
    : lastItem && (lastItem.state === 'error' || lastItem.state === 'stopped')
      ? m.visionRetryPlaceholder
      : m.visionNextPlaceholder

  const renderItem = (it: AssistantFlowItem, idx: number) => {
    const prev = items[idx - 1]
    const next = items[idx + 1]
    const curDay = dayKey(it.created_at)
    const first = Boolean(prev && dayKey(prev.created_at) !== curDay)
    const last = !next || dayKey(next.created_at) !== curDay
    const isRun = it.state === 'running'
    const isOpen = openId === it.id
    const isStepsOpen = isRun || stepsId === it.id
    const apps = it.apps.slice(0, 3)

    const describedErr = it.state === 'error' ? describeAiError(it.reply || m.visionFailed, lang) : null
    const outText = (() => {
      if (it.state === 'done') return it.reply
      if (describedErr) return `${describedErr.title}：${describedErr.hint}`
      if (it.state === 'stopped') {
        return it.steps.length
          ? t(lang, 'flowStoppedBody', { count: it.steps.length })
          : m.flowStoppedNone
      }
      return nowText || m.visionObserving
    })()

    const badgeCls =
      it.state === 'error'
        ? 'error'
        : it.state === 'stopped'
          ? 'stopped'
            : isRun
              ? 'run'
              : ''

    return (
      <div
        key={it.id}
        className={[
          'vf-it',
          it.state === 'running' ? 'run' : it.state,
          first ? 'first' : '',
          last ? 'last' : '',
          isOpen ? 'open' : '',
          isStepsOpen ? 'steps-on' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={{ ['--n' as string]: apps.length || 1 }}
      >
        <button
          type="button"
          className="vf-row"
          onClick={() => {
            if (level === 'peek' && idx === items.length - 1) return
            setOpenId((cur) => (cur === it.id ? null : it.id))
          }}
        >
          <span className="vf-me">
            <i />
          </span>
          <span className="vf-req">{it.task}</span>
          <span className="vf-tm">{fmtHM(it.created_at)}</span>
          <span className="vf-nd">
            <span className="vf-ndi">
              {apps.length ? (
                apps.map((appId) => <AppIcon key={appId} id={appId} size={22} />)
              ) : (
                <span className={`vf-nd-ring ${isRun ? 'spin' : ''}`} aria-hidden="true" />
              )}
              {badgeCls && !(isRun && !apps.length) && (
                <i className={`vf-bdg ${badgeCls}`} aria-hidden="true">
                  {it.state === 'error' ? '×' : ''}
                </i>
              )}
            </span>
          </span>
          <span className="vf-out">
            {isOpen && it.state === 'done' ? (
              <span className="vcap-md" onClick={(e) => e.stopPropagation()}>
                <Suspense fallback={outText}><MarkdownView text={outText} lang={lang} /></Suspense>
              </span>
            ) : (
              outText
            )}
          </span>
        </button>

        <div className="vf-body">
          <div className="vf-body-in">
            {!isRun && (
              <div className="vf-foot">
                {it.steps.length > 0 ? (
                  <button
                    type="button"
                    className="vf-mt"
                    onClick={() => setStepsId((cur) => (cur === it.id ? null : it.id))}
                  >
                    <span>
                      {it.steps.length} · {formatDuration(it.seconds, lang)}
                    </span>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </button>
                ) : (
                  <span className="vf-mt0">
                    {formatDuration(it.seconds, lang)}
                  </span>
                )}
                <span className="vcap-sp" />
                {describedErr?.action === 'settings' && (
                  <button type="button" className="vf-cbtn" onClick={goSettings}>
                    {zh ? '打开 AI 设置' : 'AI Settings'}
                  </button>
                )}
                {it.state === 'error' && (
                  <button type="button" className="vf-cbtn" onClick={() => void runTask(it.task)}>
                    {m.visionRetry}
                  </button>
                )}
              </div>
            )}

            <div className="vf-steps">
              <div className="vf-steps-in">
                {it.steps.map((stepText, sIdx) => (
                  <div key={`${it.id}-${sIdx}`} className="vf-st done">
                    <i>✓</i>
                    <span>{stepText}</span>
                  </div>
                ))}
                {isRun && !nowLooking && nowText && (
                  <div className="vf-st run">
                    <i />
                    <span>{nowText}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const tailIdx = items.length - 1
  const olderNodes: React.ReactNode[] = []
  items.forEach((it, idx) => {
    const isNewDay = idx === 0 || dayKey(items[idx - 1].created_at) !== dayKey(it.created_at)
    if (isNewDay) {
      olderNodes.push(
        <div key={`day-${it.id}`} className="vf-day">
          {formatDayLabel(it.created_at, lang)}
        </div>,
      )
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
    if (idx < tailIdx) {
      olderNodes.push(renderItem(it, idx))
    }
  })

  const visible = open || running
  const upMode = level === 'intro' ? 'intro' : 'flow'

  return (
    <>
      <div
        className={`vision-desk-glow ${running ? 'active' : ''}`}
        data-vision-hud="1"
        aria-hidden="true"
      >
        <div className="vision-desk-glow-blur" />
      </div>

      {cursor.visible && (
        <div
          className="vcur"
          data-vision-hud="1"
          style={{ transform: `translate(${cursor.x}px, ${cursor.y}px)` }}
        >
          <svg width="26" height="26" viewBox="0 0 24 24">
            <path
              d="M4.5 3.5 19 11.2l-6.6 1.9-2.8 6.4L4.5 3.5Z"
              fill="#17181c"
              stroke="#ffffff"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          </svg>
          <span className="vtag">{cursor.tag}</span>
        </div>
      )}

      {ripples.map((r) => (
        <span
          key={r.id}
          className="vision-ripple"
          data-vision-hud="1"
          style={{ left: r.x, top: r.y }}
        />
      ))}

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
                  <span className="vcap-sug-go" aria-hidden="true">↵</span>
                </button>
              ))}
            </div>

            <div className="vf-flow" ref={flowRef}>
              <div className="vf-flow-in">
                {tailIdx > 0 && (
                  <button
                    type="button"
                    className="vf-more"
                    onClick={() => setLevel('stream')}
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M18 15l-6-6-6 6" />
                    </svg>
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
            <button
              type="button"
              className="vf-ringbtn"
              onClick={toggleRing}
              aria-label={m.visionToggleSteps}
            >
              <span className="vcap-ring spin" aria-hidden="true" />
            </button>
            <div className={`vcap-now ${nowLooking ? 'look' : ''}`}>
              <span>{nowText || m.visionObserving}</span>
            </div>
            <span className="vcap-meta">
              {fmtClock(elapsed)}
            </span>
            <button type="button" className="vcap-stop" onClick={stop}>
              <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
                <rect x="2" y="2" width="8" height="8" rx="1.6" />
              </svg>
              <span>{m.visionStop}</span>
            </button>
          </div>
        ) : hasLlmKey === false ? (
          <div className="vcap-row">
            <button
              type="button"
              className="vf-ringbtn"
              onClick={toggleRing}
              aria-label={m.visionToggleSteps}
            >
              <span className="vcap-ring" aria-hidden="true" />
            </button>
            <div className="vf-broke">
              <b>{zh ? '尚未配置 API Key' : 'API Key Required'}</b>
              <span>{zh ? '配置模型密钥后即可使用桌面助理' : 'Set your model key to start'}</span>
            </div>
            <button type="button" className="vf-topup" onClick={goSettings}>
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
            <button
              type="button"
              className="vf-ringbtn"
              onClick={toggleRing}
              aria-label={m.visionToggleSteps}
            >
              <span className="vcap-ring" aria-hidden="true" />
            </button>
            <input
              ref={inputRef}
              className="vcap-inp"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={placeholder}
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" className="vcap-send" disabled={!prompt.trim()} aria-label={m.visionRun}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 19V5" />
                <path d="M5 12l7-7 7 7" />
              </svg>
            </button>
          </form>
        )}
      </div>
    </>
  )
}
