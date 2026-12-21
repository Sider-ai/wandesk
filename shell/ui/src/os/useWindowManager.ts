const SNAP_GAP = 6
export const SNAP_ZONES: Record<'l' | 'r' | 't', [number, number, number, number]> = {
  l: [0, 0, 0.5, 1],
  r: [0.5, 0, 0.5, 1],
  t: [0, 0, 1, 1],
}
export function getWorkArea(isMobile: boolean) {
  const barH = isMobile ? 0 : 52
  return {
    x: SNAP_GAP,
    y: SNAP_GAP,
    w: window.innerWidth - SNAP_GAP * 2,
    h: window.innerHeight - barH - SNAP_GAP * 2,
  }
}

function rectFromFrac(fx: number, fy: number, fw: number, fh: number, isMobile: boolean) {
  const a = getWorkArea(isMobile)
  return {
    x: Math.round(a.x + fx * (a.w + SNAP_GAP)),
    y: Math.round(a.y + fy * (a.h + SNAP_GAP)),
    w: Math.round(fw * (a.w + SNAP_GAP) - SNAP_GAP),
    h: Math.round(fh * (a.h + SNAP_GAP) - SNAP_GAP),
  }
}

import type { SingleAppSession } from './SingleAppEntry'
import { useCallback, useRef, useState } from 'react'
import type { OpenWindow } from '../lib/types'

interface Props {
  single: SingleAppSession | undefined
  closeOverlays: () => void
  isMobile: boolean
}
export function useWindowManager({ single, closeOverlays, isMobile }: Props) {
  const [windows, setWindows] = useState<OpenWindow[]>(single ? [single.window] : [])
  const [focusedId, setFocusedId] = useState<string | null>(single?.window.id ?? null)
  const [snapPreview, setSnapPreview] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const [layoutMenu, setLayoutMenu] = useState<{ winId: string; x: number; y: number } | null>(null)
  const [geoWinId, setGeoWinId] = useState<string | null>(null)
  const [interacting, setInteracting] = useState(false)
  const zCounter = useRef(20)
  const windowsRef = useRef<OpenWindow[]>(windows)
  windowsRef.current = windows
  const peekedRef = useRef<string[]>([])
  const focusWindow = useCallback(
    (id: string) => {
      zCounter.current += 1
      const nextZ = zCounter.current
      setWindows((prev) => prev.map((w) => (w.id === id ? { ...w, minimized: false, z: nextZ } : w)))
      setFocusedId(id)
      closeOverlays()
    },
    [closeOverlays],
  )
  const minimizeWindow = useCallback((id: string) => {
    setWindows((prev) => {
      const next = prev.map((w) => (w.id === id ? { ...w, minimized: true } : w))
      setFocusedId((cur) => {
        if (cur !== id) return cur
        const top = next.filter((w) => !w.minimized).sort((a, b) => b.z - a.z)[0]
        return top?.id ?? null
      })
      return next
    })
  }, [])
  const animateGeo = useCallback((id: string, fn: () => void) => {
    setGeoWinId(id)
    fn()
    window.setTimeout(() => setGeoWinId((cur) => (cur === id ? null : cur)), 320)
  }, [])

  const toggleMaximize = useCallback(
    (id: string) => {
      if (isMobile) return
      animateGeo(id, () => {
        zCounter.current += 1
        const nextZ = zCounter.current
        setWindows((prev) =>
          prev.map((w) => (w.id === id ? { ...w, maximized: !w.maximized, minimized: false, z: nextZ } : w)),
        )
        setFocusedId(id)
      })
    },
    [animateGeo, isMobile],
  )

  const applySnapLayout = useCallback(
    (id: string, fx: number, fy: number, fw: number, fh: number) => {
      setLayoutMenu(null)
      const rect = rectFromFrac(fx, fy, fw, fh, isMobile)
      animateGeo(id, () => {
        zCounter.current += 1
        const nextZ = zCounter.current
        setWindows((prev) =>
          prev.map((w) => (w.id === id ? { ...w, ...rect, maximized: false, minimized: false, z: nextZ } : w)),
        )
        setFocusedId(id)
      })
    },
    [animateGeo, isMobile],
  )

  const minAll = useCallback(() => {
    setWindows((prev) => prev.map((w) => ({ ...w, minimized: true })))
    setFocusedId(null)
    closeOverlays()
  }, [closeOverlays])

  const handlePeekDesktop = useCallback(() => {
    const visible = windowsRef.current.filter((w) => !w.minimized)
    if (visible.length) {
      peekedRef.current = visible.map((w) => w.id)
      minAll()
    } else if (peekedRef.current.length) {
      const ids = new Set(peekedRef.current)
      peekedRef.current = []
      setWindows((prev) => prev.map((w) => (ids.has(w.id) ? { ...w, minimized: false } : w)))
    }
  }, [minAll])

  // 窗口拖动 + 贴边分屏预览
  const startDrag = useCallback(
    (e: React.PointerEvent, win: OpenWindow) => {
      if (single || isMobile || win.maximized || e.button !== 0) return
      if ((e.target as HTMLElement).closest('button')) return
      e.preventDefault()
      focusWindow(win.id)
      setInteracting(true)
      const startX = e.clientX
      const startY = e.clientY
      const origX = win.x
      const origY = win.y
      let activeZone: 'l' | 'r' | 't' | null = null

      const onMove = (ev: PointerEvent) => {
        const maxX = Math.max(0, window.innerWidth - 120)
        const maxY = Math.max(0, window.innerHeight - 96)
        const nx = Math.max(-win.w + 140, Math.min(origX + (ev.clientX - startX), maxX))
        const ny = Math.max(0, Math.min(origY + (ev.clientY - startY), maxY))
        setWindows((prev) => prev.map((w) => (w.id === win.id ? { ...w, x: nx, y: ny } : w)))

        activeZone = ev.clientX < 12 ? 'l' : ev.clientX > window.innerWidth - 12 ? 'r' : ev.clientY < 6 ? 't' : null
        if (activeZone) {
          const r =
            activeZone === 't'
              ? { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight - 52 }
              : rectFromFrac(...SNAP_ZONES[activeZone], false)
          setSnapPreview(r)
        } else {
          setSnapPreview(null)
        }
      }

      const onUp = (ev?: PointerEvent) => {
        const cancelled = ev?.type === 'pointercancel'
        setInteracting(false)
        setSnapPreview(null)
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        if (!cancelled && activeZone) {
          const z = activeZone
          if (z === 't') {
            animateGeo(win.id, () =>
              setWindows((prev) => prev.map((w) => (w.id === win.id ? { ...w, maximized: true } : w))),
            )
          } else {
            applySnapLayout(win.id, ...SNAP_ZONES[z])
          }
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    },
    [animateGeo, applySnapLayout, focusWindow, isMobile],
  )

  const [assistantTarget, setAssistantTarget] = useState<{
    windowId: string
    prompt?: string
    session?: string
  } | null>(null)
  const toggleWindowAi = useCallback((id: string) => {
    setWindows((prev) =>
      prev.map((w) => {
        if (w.id !== id) return w
        const nextOpen = !w.aiOpen
        return { ...w, aiOpen: nextOpen, aiMounted: w.aiMounted || nextOpen }
      }),
    )
  }, [])

  const startResizeAi = useCallback(
    (e: React.PointerEvent, win: OpenWindow) => {
      if (isMobile) return
      e.preventDefault()
      e.stopPropagation()
      setInteracting(true)
      const startX = e.clientX
      const origW = win.aiWidth || 340
      const onMove = (ev: PointerEvent) => {
        const next = Math.max(280, Math.min(540, origW + (startX - ev.clientX)))
        setWindows((prev) => prev.map((w) => (w.id === win.id ? { ...w, aiWidth: next } : w)))
      }
      const onUp = () => {
        setInteracting(false)
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    },
    [isMobile],
  )

  const startResize = useCallback(
    (e: React.PointerEvent, win: OpenWindow, dir: string) => {
      if (isMobile || win.maximized) return
      e.preventDefault()
      e.stopPropagation()
      focusWindow(win.id)
      setInteracting(true)
      const startX = e.clientX
      const startY = e.clientY
      const origX = win.x
      const origY = win.y
      const origW = win.w
      const origH = win.h
      const MIN_W = 380
      const MIN_H = 260

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX
        const dy = ev.clientY - startY
        const maxH = window.innerHeight - 52
        let nx = origX
        let ny = origY
        let nw = origW
        let nh = origH

        if (dir.includes('e')) nw = Math.max(MIN_W, Math.min(origW + dx, window.innerWidth - origX))
        if (dir.includes('s')) nh = Math.max(MIN_H, Math.min(origH + dy, maxH - origY))
        if (dir.includes('w')) {
          const right = origX + origW
          const nextX = Math.max(0, Math.min(origX + dx, right - MIN_W))
          nx = nextX
          nw = right - nextX
        }
        if (dir.includes('n')) {
          const bottom = origY + origH
          const nextY = Math.max(0, Math.min(origY + dy, bottom - MIN_H))
          ny = nextY
          nh = bottom - nextY
        }

        setWindows((prev) => prev.map((w) => (w.id === win.id ? { ...w, x: nx, y: ny, w: nw, h: nh } : w)))
      }
      const onUp = () => {
        setInteracting(false)
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    },
    [focusWindow, isMobile],
  )
  return {
    windowsRef,
    windows,
    setLayoutMenu,
    setWindows,
    setFocusedId,
    zCounter,
    focusedId,
    focusWindow,
    peekedRef,
    handlePeekDesktop,
    snapPreview,
    geoWinId,
    startDrag,
    toggleMaximize,
    toggleWindowAi,
    minimizeWindow,
    interacting,
    setAssistantTarget,
    startResizeAi,
    assistantTarget,
    startResize,
    layoutMenu,
    applySnapLayout,
    minAll,
  }
}
