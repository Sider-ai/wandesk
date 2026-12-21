import { t, detectLanguage } from '../lib/i18n'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { intlLocaleFor, type Language } from '../lib/i18n'

/* ---------- 24x24 统一 1.7px 线条图标 ---------- */
const PATHS = {
  book: '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
  mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  table: '<path d="M12 3v18"/><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/>',
  tag: '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  pause: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',

  folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h3.8l2 2h7.2a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  folderPlus:
    '<path d="M3.5 7.5a2 2 0 0 1 2-2h3.8l2 2h7.2a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M12 11v5M9.5 13.5h5"/>',
  file: '<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  minus: '<path d="M6 12h12"/>',
  max: '<rect x="6" y="6" width="12" height="12" rx="2.2"/>',
  chev: '<path d="M9.5 6l6 6-6 6"/>',
  chevd: '<path d="M6 9.5l6 6 6-6"/>',
  back: '<path d="M14.5 6l-6 6 6 6"/>',
  upload: '<path d="M12 16V5M7 10l5-5 5 5M5 19h14"/>',
  download: '<path d="M12 5v11M7 11l5 5 5-5M5 19h14"/>',
  more: '<circle cx="5.5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
  list: '<path d="M8.5 6.5H20M8.5 12H20M8.5 17.5H20M4 6.5h.01M4 12h.01M4 17.5h.01"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8"/>',
  sort: '<path d="M7 5v14M3.5 15.5L7 19l3.5-3.5M17 19V5M13.5 8.5L17 5l3.5 3.5"/>',
  pen: '<path d="M4 20l4.2-1.2L19 8l-3-3L5.2 15.8z"/>',
  copy: '<rect x="8" y="8" width="11.5" height="11.5" rx="2.2"/><path d="M5 15.5V6.5a2 2 0 0 1 2-2h8.5"/>',
  move: '<path d="M3.5 7.5a2 2 0 0 1 2-2h3.8l2 2h7.2a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M9.5 13.5h5M12.5 11l2.5 2.5-2.5 2.5"/>',
  trash:
    '<path d="M4.5 7h15M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7M6.5 7l.8 11.3a1.8 1.8 0 0 0 1.8 1.7h5.8a1.8 1.8 0 0 0 1.8-1.7L17.5 7"/>',
  tick: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3.2 2"/>',
  pin: '<path d="M9 4h6l-1 6 3.5 3.5h-11L10 10zM12 13.5V20"/>',
  reload: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4"/>',
  out: '<path d="M10 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10M14 8l4 4-4 4M18 12H9"/>',
  ext: '<path d="M13 5h6v6M19 5l-8.5 8.5M17 13.5V18a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V8.5A1.5 1.5 0 0 1 6 7h4.5"/>',
  globe:
    '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.3 3.8 5.2 3.8 8.5s-1.3 6.2-3.8 8.5c-2.5-2.3-3.8-5.2-3.8-8.5s1.3-6.2 3.8-8.5z"/>',
  image:
    '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="9.5" r="1.6"/><path d="M4.5 17l4.5-4.5 3.2 3 2.8-2.5 4.5 4"/>',
  coin: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8l4 4-4 4-4-4z"/>',
  card: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h3"/>',
  shield: '<path d="M12 3.5l7 2.5v5.5c0 4.2-2.8 7.5-7 9-4.2-1.5-7-4.8-7-9V6z"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8h.01"/>',
  alert: '<path d="M12 4.5l8.5 14.5h-17z"/><path d="M12 10v4.5M12 16.8h.01"/>',
  clip: '<path d="M19.5 11.5l-7.6 7.6a4.8 4.8 0 0 1-6.8-6.8l7.8-7.8a3.2 3.2 0 0 1 4.5 4.5l-7.7 7.7a1.6 1.6 0 0 1-2.3-2.3l7-7"/>',
  send: '<path d="M12 19V5.5M6 11l6-6 6 6"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none"/>',
  side: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/>',
  edit: '<path d="M12.5 5H7a2.5 2.5 0 0 0-2.5 2.5V17A2.5 2.5 0 0 0 7 19.5h9.5A2.5 2.5 0 0 0 19 17v-5.5M19.8 4.2a1.7 1.7 0 0 1 0 2.4L12 14.4l-3 .6.6-3 7.8-7.8a1.7 1.7 0 0 1 2.4 0z"/>',
  bag: '<path d="M6 8h12l-1 11.2a1.8 1.8 0 0 1-1.8 1.6H8.8a1.8 1.8 0 0 1-1.8-1.6z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>',
  pulse: '<path d="M3 12h4l2.5-6 4 12 2.5-6h5"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.7 9.6a2.4 2.4 0 0 1 4.6.9c0 1.6-2.3 1.9-2.3 3.4M12 16.8h.01"/>',
  arrowUp: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  arrowDown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  spark: '<path d="M12 3.5l1.7 5.3 5.3 1.7-5.3 1.7L12 17.5l-1.7-5.3L5 10.5l5.3-1.7z"/>',
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c.8-3.2 3.5-5 7-5s6.2 1.8 7 5"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  branch:
    '<circle cx="12" cy="18" r="2.5"/><circle cx="6.5" cy="6" r="2.5"/><circle cx="17.5" cy="6" r="2.5"/><path d="M17.5 8.5v2a1.5 1.5 0 0 1-1.5 1.5H8a1.5 1.5 0 0 1-1.5-1.5v-2M12 12v3.5"/>',
  grip: '<circle cx="9" cy="6.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="6.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="17.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="17.5" r="1.2" fill="currentColor" stroke="none"/>',
  bolt: '<path d="M13 3L5 14h6l-1 7 9-11h-6z"/>',
} as const

export type GlyphName = keyof typeof PATHS

export function Glyph({
  name,
  size = 16,
  sw = 1.7,
  className,
}: {
  name: GlyphName
  size?: number
  sw?: number
  className?: string
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={sw}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      dangerouslySetInnerHTML={{ __html: PATHS[name] }}
    />
  )
}

/* ---------- 格式化工具 ---------- */
export function fmtSmartTime(ts: number, lang: Language): string {
  if (!ts) return '—'
  const d = new Date(ts)
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startOfYesterday = startOfToday - 86400000
  if (ts >= startOfToday) return hm
  if (ts >= startOfYesterday) return t(lang, 'uiYesterday', { v0: hm })
  if (d.getFullYear() === now.getFullYear()) {
    return d.toLocaleDateString(intlLocaleFor(lang), { month: 'short', day: 'numeric' })
  }
  return d.toLocaleDateString(intlLocaleFor(lang), { year: 'numeric', month: 'short', day: 'numeric' })
}

export function fmtFileSize(bytes: number): string {
  if (!bytes) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function fmtDurationSec(start: number, end: number | null, lang: Language): string {
  const ms = Math.max(0, (end || Date.now()) - start)
  if (ms < 1000) return t(lang, 'ui1s')
  const sec = ms / 1000
  if (sec < 60) return t(lang, 'uiS', { v0: sec.toFixed(1) })
  const m = Math.floor(sec / 60)
  const s = Math.round(sec % 60)
  return t(lang, 'uiMS', { v0: m, v1: s })
}

export function explainError(
  raw: string | null | undefined,
  lang: Language,
): {
  title: string
  detail: string
  kind: 'credit' | 'retry'
} {
  const text = String(raw || '')
  const lower = text.toLowerCase()
  if (lower.includes('timeout') || lower.includes('timed out')) {
    return {
      title: t(lang, 'uiRequestTimedOut'),
      detail: t(lang, 'uiNoCreditsChargedTryAgainInTheApp'),
      kind: 'retry',
    }
  }
  if (lower.includes('network') || lower.includes('fetch')) {
    return {
      title: t(lang, 'uiNetworkInterrupted'),
      detail: t(lang, 'uiNoCreditsChargedCheckYourConnectionAndRetry'),
      kind: 'retry',
    }
  }
  return {
    title: t(lang, 'uiTaskDidNotComplete'),
    detail: t(lang, 'uiNoCreditsChargedTryAgainInTheApp'),
    kind: 'retry',
  }
}

/* ---------- 窗口内对话框 ---------- */
export function WinDialog({
  open,
  title,
  wide,
  onClose,
  children,
  footer,
}: {
  open: boolean
  title: string
  wide?: boolean
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <div className="dlg-mask" onClick={onClose}>
      <div className={`dlg ${wide ? 'w' : ''}`} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="dlg-head">
          <h3>{title}</h3>
          <button type="button" className="ico" aria-label={t(detectLanguage(), 'close')} onClick={onClose}>
            <Glyph name="x" size={16} />
          </button>
        </div>
        <div className="dlg-body">{children}</div>
        {footer && <div className="dlg-foot">{footer}</div>}
      </div>
    </div>
  )
}

export function PromptDialog({
  open,
  title,
  initialValue,
  placeholder,
  confirmLabel,
  cancelLabel,
  selectStem,
  validate,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  initialValue: string
  placeholder?: string
  confirmLabel: string
  cancelLabel: string
  selectStem?: boolean
  validate?: (val: string) => string
  onConfirm: (val: string) => void
  onClose: () => void
}) {
  const [val, setVal] = useState(initialValue)
  const inpRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setVal(initialValue)
    window.setTimeout(() => {
      const el = inpRef.current
      if (!el) return
      el.focus()
      if (selectStem) {
        const dot = initialValue.lastIndexOf('.')
        el.setSelectionRange(0, dot > 0 ? dot : initialValue.length)
      } else {
        el.select()
      }
    }, 20)
  }, [open, initialValue, selectStem])

  const err = validate ? validate(val.trim()) : !val.trim() ? ' ' : ''
  const submit = () => {
    if (err) return
    onConfirm(val.trim())
  }

  return (
    <WinDialog
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {cancelLabel}
          </button>
          <button type="button" className="btn pri" disabled={!!err} onClick={submit}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <input
        ref={inpRef}
        className={`inp ${err && err.trim() ? 'bad' : ''}`}
        value={val}
        placeholder={placeholder}
        onChange={(e) => setVal(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            submit()
          }
        }}
      />
      <div className="hint">{err.trim()}</div>
    </WinDialog>
  )
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  danger,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  cancelLabel: string
  danger?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <WinDialog
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn pri ${danger ? 'danger' : ''}`}
            onClick={() => {
              onConfirm()
              onClose()
            }}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <p style={{ lineHeight: 1.6 }}>{message}</p>
    </WinDialog>
  )
}

/* ---------- 窗口内菜单（桌面浮层 / 窄窗口底部抽屉） ---------- */
export interface MenuEntry {
  kind?: 'item' | 'sep' | 'cap'
  label?: string
  hint?: string
  icon?: GlyphName
  iconNode?: ReactNode
  checked?: boolean
  danger?: boolean
  disabled?: boolean
  onClick?: () => void
}

export function WinMenu({
  open,
  pos,
  items,
  onClose,
}: {
  open: boolean
  pos: { left: number; top: number } | null
  items: MenuEntry[]
  onClose: () => void
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open || !pos) return null
  return (
    <>
      <div className="menu-mask" onClick={onClose} />
      <div className="menu" style={{ left: pos.left, top: pos.top }} onClick={(e) => e.stopPropagation()}>
        {items.map((item, idx) => {
          if (item.kind === 'sep') return <hr key={`sep-${idx}`} />
          if (item.kind === 'cap')
            return (
              <div key={`cap-${idx}`} className="cap">
                {item.label}
              </div>
            )
          return (
            <button
              key={`item-${idx}`}
              type="button"
              className={item.danger ? 'danger' : ''}
              disabled={item.disabled}
              onClick={() => {
                onClose()
                item.onClick?.()
              }}
            >
              {item.iconNode || (item.icon ? <Glyph name={item.icon} size={15} /> : null)}
              <span>{item.label}</span>
              {item.hint && <small>{item.hint}</small>}
              {item.checked && (
                <span className="tick">
                  <Glyph name="tick" size={14} sw={2.2} />
                </span>
              )}
            </button>
          )
        })}
      </div>
    </>
  )
}

/* ---------- 窗口内底部 Toast ---------- */
export interface ToastState {
  id: number
  text: string
  actionLabel?: string
  onAction?: () => void
}

export function WinToast({ toast, onDismiss }: { toast: ToastState | null; onDismiss: () => void }) {
  useEffect(() => {
    if (!toast) return
    const ms = toast.actionLabel ? 5200 : 2800
    const timer = window.setTimeout(onDismiss, ms)
    return () => clearTimeout(timer)
  }, [toast, onDismiss])

  if (!toast) return null
  return (
    <div className="toast-box" role="status" aria-live="polite">
      <div className="toast">
        <span>{toast.text}</span>
        {toast.actionLabel && toast.onAction && (
          <button
            type="button"
            onClick={() => {
              toast.onAction?.()
              onDismiss()
            }}
          >
            {toast.actionLabel}
          </button>
        )}
      </div>
    </div>
  )
}

/** 计算浮层菜单相对于 .win-stage 的安全坐标（防溢出边界） */
export function calcMenuPos(
  anchor: HTMLElement | { clientX: number; clientY: number },
  container: HTMLElement | null,
  estWidth = 190,
  estHeight = 220,
): { left: number; top: number } {
  const cr = container?.getBoundingClientRect() || {
    left: 0,
    top: 0,
    width: window.innerWidth,
    height: window.innerHeight,
  }
  let x = 0
  let y = 0
  if ('clientX' in anchor) {
    x = anchor.clientX - cr.left
    y = anchor.clientY - cr.top
  } else {
    const ar = anchor.getBoundingClientRect()
    x = ar.left - cr.left
    y = ar.bottom - cr.top + 4
    if (x + estWidth > cr.width - 8) x = ar.right - cr.left - estWidth
  }
  const left = Math.max(8, Math.min(x, cr.width - estWidth - 8))
  const top = y + estHeight > cr.height - 8 ? Math.max(8, y - estHeight - 36) : Math.max(8, y)
  return { left, top }
}
