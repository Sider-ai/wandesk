import { t as translate } from '../../lib/i18n'
import type { SessionMeta, AgentRow } from './model'
import type { DesktopMessages } from '../../lib/i18n'
import type { assistantLabels } from './labels'
import { clearDragVisuals, hideDropLine, markDropTarget, moveDragChip, showDropLine } from './dragVisuals'
import { useEffect, useMemo, useRef, useState } from 'react'
import { type Language } from '../../lib/i18n'
import { Glyph } from '../../kit/UiKit'

interface Props {
  sessions: SessionMeta[]
  lang: Language
  msg: DesktopMessages
  t: ReturnType<typeof assistantLabels>
  setMenuId: React.Dispatch<React.SetStateAction<string | null>>
  updateSession: (s: SessionMeta, data: Record<string, unknown>) => Promise<void>
  activeId: string | null
  navigation: React.MutableRefObject<number>
  setActiveId: React.Dispatch<React.SetStateAction<string | null>>
  isCompact: boolean
  setSidebarOpen: React.Dispatch<React.SetStateAction<boolean>>
  menuId: string | null
  renameSession: (s: SessionMeta) => void
  deleteSession: (s: SessionMeta) => void
  sidebarOpen: boolean
  setRows: React.Dispatch<React.SetStateAction<AgentRow[]>>
  clearBuffer: () => void
  setStreamText: React.Dispatch<React.SetStateAction<string>>
  setLiveTools: React.Dispatch<React.SetStateAction<{ call_id: string; name: string; summary?: string }[]>>
  cursor: string | null
  loadSessions: (selectFirstIfNone?: boolean, after?: string) => Promise<void>
}
export function SessionSidebar({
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
}: Props) {
  const filteredSessions = sessions
  const pinnedSessions = useMemo(() => filteredSessions.filter((s) => s.pin_rank), [filteredSessions])
  const unpinnedGroups = useMemo(() => {
    const now = new Date()
    const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    const yesterday0 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime()
    const week0 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7).getTime()
    const buckets: Array<{ label: string; items: SessionMeta[] }> = [
      { label: new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(0, 'day'), items: [] },
      { label: new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(-1, 'day'), items: [] },
      { label: msg.asLastWeek, items: [] },
      { label: msg.asOlder, items: [] },
    ]
    for (const s of filteredSessions) {
      if (s.pin_rank) continue
      const ts = s.updated_at || s.created_at || 0
      if (ts >= today0) buckets[0].items.push(s)
      else if (ts >= yesterday0) buckets[1].items.push(s)
      else if (ts >= week0) buckets[2].items.push(s)
      else buckets[3].items.push(s)
    }
    return buckets.filter((b) => b.items.length > 0)
  }, [filteredSessions, lang, msg])

  type DragState = {
    id: string
    title: string
    wasPinned: boolean
    pointerId: number
    isTouch: boolean
    armed: boolean
    startX: number
    startY: number
    el: HTMLElement
    listEl: HTMLElement | null
    moved: boolean
    target: { pin: false } | { pin: true; index: number } | null
    timer: number | null
  }
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const suppressClickRef = useRef(false)

  const clearDragTimer = (state: DragState | null) => {
    if (state?.timer !== null && state?.timer !== undefined) {
      window.clearTimeout(state.timer)
      state.timer = null
    }
  }
  useEffect(() => {
    return () => {
      clearDragTimer(dragRef.current)
      clearDragVisuals()
    }
  }, [])

  const sectionAt = (x: number, y: number, listEl: HTMLElement | null): 'pinned' | 'recent' | null => {
    if (!listEl) return null
    for (const group of ['pinned', 'recent'] as const) {
      const box = listEl.querySelector<HTMLElement>(`[data-group="${group}"]`)?.getBoundingClientRect()
      if (box && x >= box.left - 16 && x <= box.right + 16 && y >= box.top - 6 && y <= box.bottom + 6) {
        return group
      }
    }
    return null
  }

  const onRowPointerDown = (event: React.PointerEvent<HTMLElement>, row: SessionMeta) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('.ai-conv-more, .ai-conv-menu')) return
    suppressClickRef.current = false
    clearDragTimer(dragRef.current)
    const el = event.currentTarget as HTMLElement
    const listEl = el.closest<HTMLElement>('.ai-side-list')
    const isTouch = event.pointerType === 'touch'
    const state: DragState = {
      id: row.id,
      title: row.title || t.untitled,
      wasPinned: row.pin_rank > 0,
      pointerId: event.pointerId,
      isTouch,
      armed: !isTouch,
      startX: event.clientX,
      startY: event.clientY,
      el,
      listEl,
      moved: false,
      target: null,
      timer: null,
    }
    dragRef.current = state
    if (isTouch) {
      state.timer = window.setTimeout(() => {
        if (dragRef.current !== state) return
        state.timer = null
        state.armed = true
        state.moved = true
        window.getSelection()?.removeAllRanges()
        try {
          state.el.setPointerCapture(state.pointerId)
        } catch {}
        setDraggingId(state.id)
        setMenuId(null)
        moveDragChip(state.title, state.startX, state.startY)
      }, 350)
    }
  }

  const onRowPointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const state = dragRef.current
    if (!state) return
    if (!state.armed) {
      if (Math.hypot(event.clientX - state.startX, event.clientY - state.startY) > 6) {
        clearDragTimer(state)
        dragRef.current = null
      }
      return
    }
    if (!state.moved && Math.abs(event.clientY - state.startY) < 6) return
    if (!state.moved) {
      state.moved = true
      window.getSelection()?.removeAllRanges()
      try {
        state.el.setPointerCapture(state.pointerId)
      } catch {}
      setDraggingId(state.id)
      setMenuId(null)
    }
    moveDragChip(state.title, event.clientX, event.clientY)
    const section = sectionAt(event.clientX, event.clientY, state.listEl)
    if (!section) {
      state.target = null
      hideDropLine()
      markDropTarget(null)
      return
    }
    if (section === 'recent') {
      state.target = { pin: false }
      hideDropLine()
      markDropTarget(state.wasPinned ? (state.listEl?.querySelector('[data-group="recent"]') ?? null) : null)
      return
    }
    markDropTarget(null)
    const pinnedGroup = state.listEl?.querySelector<HTMLElement>('[data-group="pinned"]') ?? null
    const pinnedRowEls = [...(pinnedGroup?.querySelectorAll<HTMLElement>('[data-session-id]') ?? [])].filter(
      (el) => el.dataset.sessionId !== state.id,
    )
    const rects = pinnedRowEls.map((el) => el.getBoundingClientRect())
    let slot = 0
    for (const rect of rects) {
      if (rect.top + rect.height / 2 < event.clientY) slot += 1
    }
    state.target = { pin: true, index: slot }
    const box = pinnedGroup?.getBoundingClientRect()
    if (!rects.length || !box) {
      hideDropLine()
      markDropTarget(pinnedGroup)
      return
    }
    const y = slot < rects.length ? rects[slot].top - 1 : rects[rects.length - 1].bottom + 1
    showDropLine(box.left + 8, y, box.width - 16)
  }

  const cancelDrag = () => {
    clearDragTimer(dragRef.current)
    suppressClickRef.current = Boolean(dragRef.current?.moved)
    dragRef.current = null
    setDraggingId(null)
    clearDragVisuals()
  }

  const onRowPointerUp = (event: React.PointerEvent<HTMLElement>) => {
    clearDragTimer(dragRef.current)
    if (dragRef.current?.moved) onRowPointerMove(event)
    const state = dragRef.current
    suppressClickRef.current = Boolean(state?.moved)
    dragRef.current = null
    setDraggingId(null)
    clearDragVisuals()
    if (!state || !state.moved || !state.target) return
    const movedSession = sessions.find((s) => s.id === state.id)
    if (!movedSession) return

    const currentPinnedIds = pinnedSessions.map((s) => s.id)
    if (!state.target.pin) {
      if (state.wasPinned) {
        void updateSession(movedSession, { pinned: false })
      }
      return
    }
    const without = currentPinnedIds.filter((id) => id !== state.id)
    const insertAt = Math.max(0, Math.min(state.target.index, without.length))
    without.splice(insertAt, 0, state.id)
    const unchanged =
      state.wasPinned &&
      without.length === currentPinnedIds.length &&
      without.every((id, idx) => id === currentPinnedIds[idx])
    if (!unchanged) {
      void updateSession(movedSession, { pinned_ids: without })
    }
  }

  const renderSessionRow = (s: SessionMeta) => {
    const isSelected = s.id === activeId
    const isDragging = draggingId === s.id
    return (
      <div
        key={s.id}
        data-session-id={s.id}
        onPointerDown={(e) => onRowPointerDown(e, s)}
        onPointerMove={onRowPointerMove}
        onPointerUp={onRowPointerUp}
        onPointerCancel={cancelDrag}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('.ai-conv-more, .ai-conv-menu')) return
          if (suppressClickRef.current) {
            suppressClickRef.current = false
            return
          }
          navigation.current++
          setActiveId(s.id)
          setMenuId(null)
          if (isCompact) setSidebarOpen(false)
        }}
        className={`ai-conv-row ${isSelected ? 'active' : ''} ${isDragging ? 'dragging' : ''}`}
      >
        <button type="button" className="ai-conv-btn">
          {Boolean(s.unread) && <span className="ai-conv-unread" aria-hidden="true" />}
          <span className="ai-conv-title">{s.title || t.untitled}</span>
        </button>
        <button
          type="button"
          className="ai-conv-more"
          aria-label={`${msg.asActions} · ${s.title || t.untitled}`}
          aria-expanded={menuId === s.id}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setMenuId(null)
          }}
          onClick={(e) => {
            e.stopPropagation()
            setMenuId((cur) => (cur === s.id ? null : s.id))
          }}
        >
          ⋯
        </button>
        {menuId === s.id && (
          <div
            className="ai-conv-menu"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setMenuId(null)
                ;(e.currentTarget.previousElementSibling as HTMLElement)?.focus()
              }
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button type="button" onClick={() => updateSession(s, { pinned: !s.pin_rank })}>
              {s.pin_rank ? t.unpin : t.pin}
            </button>
            <button type="button" onClick={() => renameSession(s)}>
              {t.rename}
            </button>
            <button type="button" className="danger" onClick={() => deleteSession(s)}>
              {t.remove}
            </button>
          </div>
        )}
      </div>
    )
  }
  return (
    <>
      <aside className={`ai-side ${sidebarOpen ? 'open' : 'closed'}`}>
        <div className="ai-side-top">
          <div className="ai-side-top-row">
            <button
              type="button"
              className="ai-new-btn"
              onClick={() => {
                navigation.current++
                setActiveId(null)
                setRows([])
                clearBuffer()
                setStreamText('')
                setLiveTools([])
                if (isCompact) setSidebarOpen(false)
              }}
            >
              <Glyph name="edit" size={14} />
              <span>{t.newChat}</span>
            </button>
            {isCompact && (
              <button
                type="button"
                className="ai-icon-btn"
                title={msg.close}
                aria-label={msg.close}
                onClick={() => setSidebarOpen(false)}
              >
                <Glyph name="x" size={16} />
              </button>
            )}
          </div>
        </div>

        <div className="ai-side-list">
          {(pinnedSessions.length > 0 || draggingId !== null) && (
            <div className="ai-side-group" data-group="pinned">
              <div className="ai-side-label">{t.pinned}</div>
              {pinnedSessions.map(renderSessionRow)}
              {pinnedSessions.length === 0 && (
                <div className="ai-side-drop-hint">{translate(lang, 'uiDropHereToPin')}</div>
              )}
            </div>
          )}
          <div className="ai-side-recent" data-group="recent">
            {unpinnedGroups.map((g) => (
              <div key={g.label} className="ai-side-group">
                <div className="ai-side-label">{g.label}</div>
                {g.items.map(renderSessionRow)}
              </div>
            ))}
          </div>
          {cursor && (
            <button type="button" className="ai-side-more" onClick={() => loadSessions(false, cursor)}>
              {msg.asEarlier}
            </button>
          )}
          {filteredSessions.length === 0 && <div className="ai-side-empty">{t.noSessions}</div>}
        </div>
      </aside>
    </>
  )
}
