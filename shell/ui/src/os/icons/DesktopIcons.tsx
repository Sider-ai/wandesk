import { useCallback, useMemo, useRef, useState } from 'react'
import { type Language } from '../../lib/i18n'
import { appName, type DesktopAppMeta } from '../../apps/catalog'
import type { FsEntry } from '../../lib/types'
import AppIcon from '../../kit/AppIcon'
import FileIcon from '../../kit/FileIcon'
import { orderedIcons, iconCells, moveIcon, type Cells, type Grid } from './icon-grid'
import { cancelAppPrefetch, prefetchAppNow, scheduleAppPrefetch } from '../prefetch'
import './icons.css'

export interface DeskContextTarget {
  x: number
  y: number
  kind: 'blank' | 'app' | 'file'
  appId?: string
  entry?: FsEntry
}

export interface DesktopIconsProps {
  isMobile: boolean
  deskSize: { w: number; h: number }
  lang: Language
  platformBase: string
  apps: DesktopAppMeta[]
  files: FsEntry[]
  savedOrder: string[]
  selectedIcon: string | null
  onSelectIcon: (id: string | null) => void
  onOpenApp: (appId: string) => void
  onOpenFile: (entry: FsEntry) => void
  onMoveFileToFolder: (entry: FsEntry, folder: FsEntry) => Promise<void>
  onDropExternalFiles: (files: File[], targetFolder?: FsEntry) => Promise<void>
  onSaveLayout: (form: 'desktop' | 'mobile', next: string[]) => Promise<void>
  onOpenMenu: (target: DeskContextTarget) => void
  onClearOverlays: () => void
}

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif|bmp)$/i

function isImageEntry(entry: FsEntry): boolean {
  if (entry.is_dir) return false
  if (entry.mime?.startsWith('image/') && entry.mime !== 'image/svg+xml') return true
  return IMAGE_EXT_RE.test(entry.name)
}

function DesktopFileIcon({ entry }: { entry: FsEntry }) {
  const [thumbFailed, setThumbFailed] = useState(false)
  if (entry.is_dir) {
    return <FileIcon isDir size={52} />
  }
  if (isImageEntry(entry) && !thumbFailed) {
    const src = `/api/desktop/fs/read?path=${encodeURIComponent(entry.path)}&rev=${encodeURIComponent(entry.revision || String(entry.mtime))}`
    return (
      <span className="ic is-thumb" style={{ width: 52, height: 52 }} aria-hidden="true">
        <img
          src={src}
          alt=""
          width={52}
          height={52}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setThumbFailed(true)}
        />
      </span>
    )
  }
  return <FileIcon path={entry.path} size={52} />
}

export function desktopFileKey(id: string) {
  return `fs:${id}`
}

export function DesktopIcons({
  isMobile,
  deskSize,
  lang,
  platformBase,
  apps,
  files,
  savedOrder,
  selectedIcon,
  onSelectIcon,
  onOpenApp,
  onOpenFile,
  onMoveFileToFolder,
  onDropExternalFiles,
  onSaveLayout,
  onOpenMenu,
  onClearOverlays,
}: DesktopIconsProps) {
  const deskRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  const justDraggedRef = useRef(false)
  const blankPressTimerRef = useRef(0)
  const extDragDepthRef = useRef(0)

  const [extDragOver, setExtDragOver] = useState(false)
  const [extHoverFolderId, setExtHoverFolderId] = useState<string | null>(null)

  const [dragState, setDragState] = useState<{
    id: string
    left: number
    top: number
    dropCell: [number, number]
    liveCells: Cells
    hoverFolderId: string | null
  } | null>(null)

  const metrics = useMemo(() => {
    if (isMobile) {
      const pad = 10
      const cols = 4
      const cw = (Math.max(320, deskSize.w) - pad * 2) / cols
      const ch = 102
      return { form: 'mobile' as const, cols, rows: Infinity, cw, ch, x0: pad, y0: 0 }
    }
    const cw = 94
    const ch = 106
    const x0 = 14
    const y0 = 14
    const cols = Math.max(4, Math.floor((deskSize.w - 28) / cw))
    const rows = Math.max(4, Math.floor((deskSize.h - 20) / ch))
    return { form: 'desktop' as const, cols, rows, cw, ch, x0, y0 }
  }, [isMobile, deskSize.w, deskSize.h])

  const grid: Grid = useMemo(
    () => ({ form: metrics.form, cols: metrics.cols, rows: metrics.rows }),
    [metrics.form, metrics.cols, metrics.rows],
  )

  const fileByKey = useMemo(() => {
    const map = new Map<string, FsEntry>()
    for (const entry of files) map.set(desktopFileKey(entry.id), entry)
    return map
  }, [files])

  const allItemIds = useMemo(
    () => [...apps.map((app) => app.id), ...files.map((entry) => desktopFileKey(entry.id))],
    [apps, files],
  )

  const order = useMemo(() => orderedIcons(allItemIds, savedOrder), [allItemIds, savedOrder])
  const solvedCells = useMemo(() => iconCells(order, grid), [order, grid])
  const activeCells = dragState ? dragState.liveCells : solvedCells

  const cellRect = useCallback(
    (col: number, row: number, inset = 0) => ({
      x: metrics.x0 + col * metrics.cw + inset,
      y: metrics.y0 + row * metrics.ch + inset,
      width: metrics.cw - inset * 2,
      height: metrics.ch - inset * 2,
    }),
    [metrics],
  )

  // 计算画布最小宽高（支持电脑端应用超出一屏时向右流式延展、手机端向下无限滚动）
  const canvasBounds = useMemo(() => {
    let maxCol = metrics.cols
    let maxRow = Number.isFinite(metrics.rows) ? metrics.rows : 0
    for (const id of order) {
      const pos = activeCells[id]
      if (!pos) continue
      if (pos[0] + 1 > maxCol) maxCol = pos[0] + 1
      if (pos[1] + 1 > maxRow) maxRow = pos[1] + 1
    }
    return {
      width: isMobile ? undefined : metrics.x0 * 2 + maxCol * metrics.cw,
      height: isMobile ? metrics.y0 + maxRow * metrics.ch + 24 : undefined,
    }
  }, [activeCells, order, isMobile, metrics])

  // 纯一维流式拖拽调序（若拖放对象为桌面文件/文件夹且悬停在目标桌面文件夹中心，则移入该文件夹）
  const startItemPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>, id: string) => {
      if (e.button !== 0) return
      const deskEl = deskRef.current
      const canvasEl = canvasRef.current
      if (!deskEl || !canvasEl) return
      const startPos = solvedCells[id]
      if (!startPos) return

      const draggedEntry = fileByKey.get(id) || null
      const el = e.currentTarget
      const pointerId = e.pointerId
      const sx = e.clientX
      const sy = e.clientY
      const r0 = cellRect(startPos[0], startPos[1], 0)
      const canvasRect0 = canvasEl.getBoundingClientRect()
      const grabOffsetX = sx - (canvasRect0.left + r0.x)
      const grabOffsetY = sy - (canvasRect0.top + r0.y)

      let dragging = false
      let timer = 0
      let autoScrollRaf = 0
      let lastClientY = sy
      let latestRawCell: [number, number] = [-1, -1]
      let latestLiveCells: Cells = solvedCells
      let nextOrder = order
      let latestSlotCell: [number, number] = [startPos[0], startPos[1]]
      let latestChanged = false
      let latestHoverFolder: FsEntry | null = null

      const findHoverFolder = (clientX: number, clientY: number): FsEntry | null => {
        if (!draggedEntry) return null
        const cr = canvasEl.getBoundingClientRect()
        const px = clientX - cr.left
        const py = clientY - cr.top
        for (const entry of files) {
          if (!entry.is_dir || entry.id === draggedEntry.id) continue
          const fKey = desktopFileKey(entry.id)
          const fPos = solvedCells[fKey]
          if (!fPos) continue
          const r = cellRect(fPos[0], fPos[1], 14)
          if (px >= r.x && px <= r.x + r.width && py >= r.y && py <= r.y + r.height) {
            return entry
          }
        }
        return null
      }

      const computeAt = (clientX: number, clientY: number) => {
        const cr = canvasEl.getBoundingClientRect()
        const left = clientX - cr.left - grabOffsetX
        const top = clientY - cr.top - grabOffsetY
        const hoverFolder = findHoverFolder(clientX, clientY)
        latestHoverFolder = hoverFolder

        if (hoverFolder) {
          latestLiveCells = solvedCells
          latestChanged = false
          setDragState({
            id,
            left,
            top,
            dropCell: latestSlotCell,
            liveCells: solvedCells,
            hoverFolderId: hoverFolder.id,
          })
          return
        }

        const rawCol = Math.max(0, Math.round((left - metrics.x0) / metrics.cw))
        const rawRow = Number.isFinite(metrics.rows)
          ? Math.max(0, Math.min(metrics.rows - 1, Math.round((top - metrics.y0) / metrics.ch)))
          : Math.max(0, Math.round((top - metrics.y0) / metrics.ch))

        if (rawCol !== latestRawCell[0] || rawRow !== latestRawCell[1]) {
          latestRawCell = [rawCol, rawRow]
          nextOrder = moveIcon(order, id, [rawCol, rawRow], grid)
          latestLiveCells = iconCells(nextOrder, grid)
          latestSlotCell = latestLiveCells[id]
          latestChanged = nextOrder !== order
        }
        setDragState({
          id,
          left,
          top,
          dropCell: latestSlotCell,
          liveCells: latestLiveCells,
          hoverFolderId: null,
        })
      }

      const tickScroll = () => {
        if (!dragging || !isMobile || !deskRef.current) return
        const dr = deskRef.current.getBoundingClientRect()
        if (lastClientY < dr.top + 48) {
          deskRef.current.scrollTop -= 8
        } else if (lastClientY > dr.bottom - 48) {
          deskRef.current.scrollTop += 8
        }
        autoScrollRaf = requestAnimationFrame(tickScroll)
      }

      const beginDrag = () => {
        dragging = true
        onClearOverlays()
        try {
          el.setPointerCapture(pointerId)
        } catch {}
        computeAt(sx, sy)
        if (isMobile) autoScrollRaf = requestAnimationFrame(tickScroll)
      }

      const cleanup = () => {
        clearTimeout(timer)
        cancelAnimationFrame(autoScrollRaf)
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onCancel)
      }

      const onCancel = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return
        cleanup()
        if (dragging) setDragState(null)
      }

      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return
        lastClientY = ev.clientY
        const dx = ev.clientX - sx
        const dy = ev.clientY - sy
        if (!dragging) {
          if (isMobile) {
            if (Math.hypot(dx, dy) > 10) cleanup()
            return
          }
          if (Math.hypot(dx, dy) < 6) return
          beginDrag()
        }
        computeAt(ev.clientX, ev.clientY)
      }

      const onUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return
        cleanup()
        if (!dragging) return
        setDragState(null)

        if (draggedEntry && latestHoverFolder) {
          void onMoveFileToFolder(draggedEntry, latestHoverFolder)
        } else if (latestChanged) {
          void onSaveLayout(metrics.form, nextOrder)
        }
        justDraggedRef.current = true
        window.setTimeout(() => {
          justDraggedRef.current = false
        }, 100)
      }

      if (isMobile) {
        timer = window.setTimeout(beginDrag, 380)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onCancel)
    },
    [cellRect, fileByKey, files, order, grid, isMobile, metrics, onClearOverlays, onMoveFileToFolder, onSaveLayout, solvedCells],
  )

  // 手机端长按空白桌面 500ms 弹出菜单
  const handleBlankPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isMobile || e.button !== 0) return
    if ((e.target as HTMLElement).closest('.di')) return
    const sx = e.clientX
    const sy = e.clientY
    const pid = e.pointerId
    clearTimeout(blankPressTimerRef.current)
    const cancel = () => {
      clearTimeout(blankPressTimerRef.current)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', cancel)
      window.removeEventListener('pointercancel', cancel)
    }
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId === pid && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 10) cancel()
    }
    blankPressTimerRef.current = window.setTimeout(() => {
      cancel()
      onOpenMenu({ x: sx, y: sy, kind: 'blank' })
    }, 500)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', cancel)
    window.addEventListener('pointercancel', cancel)
  }

  const hasExternalFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files')

  const dropRect =
    dragState && !dragState.hoverFolderId ? cellRect(dragState.dropCell[0], dragState.dropCell[1], 4) : null

  return (
    <div
      id="desk"
      ref={deskRef}
      className={extDragOver && !extHoverFolderId ? 'ext-drop' : undefined}
      onPointerDown={handleBlankPointerDown}
      onDragEnter={(e) => {
        if (!hasExternalFiles(e)) return
        e.preventDefault()
        extDragDepthRef.current += 1
        setExtDragOver(true)
      }}
      onDragOver={(e) => {
        if (!hasExternalFiles(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={(e) => {
        if (!hasExternalFiles(e)) return
        extDragDepthRef.current = Math.max(0, extDragDepthRef.current - 1)
        if (extDragDepthRef.current === 0) {
          setExtDragOver(false)
          setExtHoverFolderId(null)
        }
      }}
      onDrop={(e) => {
        if (!hasExternalFiles(e)) return
        e.preventDefault()
        extDragDepthRef.current = 0
        setExtDragOver(false)
        setExtHoverFolderId(null)
        const dropped = Array.from(e.dataTransfer.files || [])
        if (dropped.length) void onDropExternalFiles(dropped)
      }}
      onContextMenu={(e) => {
        if (isMobile) return
        if ((e.target as HTMLElement).closest('.di')) return
        e.preventDefault()
        e.stopPropagation()
        onOpenMenu({
          x: Math.min(e.clientX, window.innerWidth - 210),
          y: Math.min(e.clientY, window.innerHeight - 240),
          kind: 'blank',
        })
      }}
    >
      <div
        id="icons"
        ref={canvasRef}
        style={{
          minWidth: canvasBounds.width,
          height: canvasBounds.height,
        }}
      >
        {dropRect && (
          <div
            className="desk-drop"
            style={{
              width: dropRect.width,
              height: dropRect.height,
              transform: `translate(${dropRect.x}px, ${dropRect.y}px)`,
            }}
          />
        )}

        {apps.map((app) => {
          const id = app.id
          const pos = activeCells[id]
          if (!pos) return null
          const isDragging = dragState?.id === id
          const rect = cellRect(pos[0], pos[1], 0)
          const x = isDragging ? dragState.left : rect.x
          const y = isDragging ? dragState.top : rect.y
          const isSel = selectedIcon === app.id
          return (
            <button
              key={app.id}
              type="button"
              className={`di ${isSel ? 'selected' : ''} ${isDragging ? 'drag' : ''}`}
              style={{
                width: rect.width,
                minHeight: rect.height,
                height: isSel ? 'auto' : rect.height,
                transform: `translate(${x}px, ${y}px)${isDragging ? ' scale(1.03)' : ''}`,
              }}
              onMouseEnter={() => scheduleAppPrefetch(app.id, platformBase)}
              onMouseLeave={() => cancelAppPrefetch(app.id)}
              onPointerDown={(e) => {
                if (isMobile) prefetchAppNow(app.id, platformBase)
                startItemPointerDown(e, id)
              }}
              onContextMenu={(e) => {
                if (isMobile) return
                e.preventDefault()
                e.stopPropagation()
                onSelectIcon(app.id)
                onOpenMenu({
                  x: Math.min(e.clientX, window.innerWidth - 204),
                  y: Math.min(e.clientY, window.innerHeight - 180),
                  kind: 'app',
                  appId: app.id,
                })
              }}
              onClick={(e) => {
                e.stopPropagation()
                if (justDraggedRef.current) return
                onSelectIcon(app.id)
                if (isMobile) onOpenApp(app.id)
              }}
              onDoubleClick={(e) => {
                if (isMobile) return
                e.stopPropagation()
                onSelectIcon(app.id)
                onOpenApp(app.id)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  onOpenApp(app.id)
                }
              }}
            >
              <AppIcon id={app.id} size={52} />
              <span className="di-label">{appName(app, lang)}</span>
            </button>
          )
        })}

        {files.map((entry) => {
          const key = desktopFileKey(entry.id)
          const pos = activeCells[key]
          if (!pos) return null
          const isDragging = dragState?.id === key
          const isFolderTarget =
            entry.is_dir && (dragState?.hoverFolderId === entry.id || extHoverFolderId === entry.id)
          const rect = cellRect(pos[0], pos[1], 0)
          const x = isDragging ? dragState.left : rect.x
          const y = isDragging ? dragState.top : rect.y
          const isSel = selectedIcon === key
          return (
            <button
              key={key}
              type="button"
              className={`di ${isSel ? 'selected' : ''} ${isDragging ? 'drag' : ''} ${isFolderTarget ? 'drop-target' : ''}`}
              title={entry.name}
              style={{
                width: rect.width,
                minHeight: rect.height,
                height: isSel ? 'auto' : rect.height,
                transform: `translate(${x}px, ${y}px)${isDragging ? ' scale(1.03)' : ''}`,
              }}
              onPointerDown={(e) => startItemPointerDown(e, key)}
              onDragOver={
                entry.is_dir
                  ? (e) => {
                      if (!hasExternalFiles(e)) return
                      e.preventDefault()
                      e.stopPropagation()
                      e.dataTransfer.dropEffect = 'copy'
                      if (extHoverFolderId !== entry.id) setExtHoverFolderId(entry.id)
                    }
                  : undefined
              }
              onDragLeave={
                entry.is_dir
                  ? (e) => {
                      if (!hasExternalFiles(e)) return
                      if (extHoverFolderId === entry.id) setExtHoverFolderId(null)
                    }
                  : undefined
              }
              onDrop={
                entry.is_dir
                  ? (e) => {
                      if (!hasExternalFiles(e)) return
                      e.preventDefault()
                      e.stopPropagation()
                      extDragDepthRef.current = 0
                      setExtDragOver(false)
                      setExtHoverFolderId(null)
                      const dropped = Array.from(e.dataTransfer.files || [])
                      if (dropped.length) void onDropExternalFiles(dropped, entry)
                    }
                  : undefined
              }
              onContextMenu={(e) => {
                if (isMobile) return
                e.preventDefault()
                e.stopPropagation()
                onSelectIcon(key)
                onOpenMenu({
                  x: Math.min(e.clientX, window.innerWidth - 204),
                  y: Math.min(e.clientY, window.innerHeight - 200),
                  kind: 'file',
                  entry,
                })
              }}
              onClick={(e) => {
                e.stopPropagation()
                if (justDraggedRef.current) return
                onSelectIcon(key)
                if (isMobile) onOpenFile(entry)
              }}
              onDoubleClick={(e) => {
                if (isMobile) return
                e.stopPropagation()
                onSelectIcon(key)
                onOpenFile(entry)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  onOpenFile(entry)
                }
              }}
            >
              <DesktopFileIcon entry={entry} />
              <span className="di-label">{entry.name}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
