import { t } from '../../lib/i18n'
import { splitExt } from './useUploadManager'
import { FileTree } from './FileTree'
import { FileList } from './FileList'
import { useUploadManager } from './useUploadManager'
import { UploadProgress } from './UploadProgress'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { desktopMe, fsApi } from '../../lib/api'
import { appName, editorAppForFile, isInternalAppDataPath, shouldQuickPreview } from '../catalog'
import FilePreviewModal from './FilePreviewModal'
import type { DesktopMessages, Language } from '../../lib/i18n'
import type { FsEntry } from '../../lib/types'
import {
  calcMenuPos,
  ConfirmDialog,
  fmtFileSize,
  Glyph,
  PromptDialog,
  WinDialog,
  WinMenu,
  WinToast,
  type MenuEntry,
  type ToastState,
} from '../../kit/UiKit'

interface FileManagerProps {
  lang: Language
  m: DesktopMessages
  mode?: 'browse' | 'open' | 'save'
  openedPath?: string
  suggestedName?: string
  multiple?: boolean
  directory?: boolean
  onPickMany?: (items: FsEntry[]) => void
  acceptExts?: string[]
  onOpenFile?: (entry: FsEntry) => void
  onOpenApp?: (appId: string, filePath?: string) => void
  onPickFile?: (entry: FsEntry) => void
  onSaveFile?: (targetPath: string, baseRevision?: string) => Promise<void> | void
  onCancel?: () => void
}

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024

const SYSTEM_FOLDERS: Array<{ path: string; name: string; key: keyof DesktopMessages }> = [
  { path: '/Desktop', name: 'Desktop', key: 'folderDesktop' },
  { path: '/Documents', name: 'Documents', key: 'folderDocuments' },
  { path: '/Spreadsheets', name: 'Spreadsheets', key: 'folderSpreadsheets' },
  { path: '/Presentations', name: 'Presentations', key: 'folderPresentations' },
  { path: '/Whiteboards', name: 'Whiteboards', key: 'folderWhiteboards' },
  { path: '/Notes', name: 'Notes', key: 'folderNotes' },
  { path: '/Images', name: 'Images', key: 'folderImages' },
]

const SYSTEM_FOLDER_SET = new Set(SYSTEM_FOLDERS.map((f) => f.path))

export default function FileManager({
  lang,
  m,
  mode = 'browse',
  openedPath,
  suggestedName = 'Untitled',
  acceptExts,
  multiple,
  directory,
  onPickMany,
  onOpenFile,
  onOpenApp,
  onPickFile,
  onSaveFile,
  onCancel,
}: FileManagerProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const composingRef = useRef(false)

  const [cwd, setCwd] = useState<string>('/')
  const [history, setHistory] = useState<string[]>([])
  const [items, setItems] = useState<FsEntry[]>([])
  const [matches, setMatches] = useState<FsEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
  const [lastSelectedIdx, setLastSelectedIdx] = useState<number>(-1)
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list')
  const [sortBy, setSortBy] = useState<'name' | 'mtime' | 'size'>('name')
  const [sortAsc, setSortAsc] = useState(true)
  const [rawSearch, setRawSearch] = useState('')
  const [search, setSearch] = useState('')
  const [draggingDrop, setDraggingDrop] = useState(false)

  // Save mode
  const initialSplit = useMemo(() => splitExt(suggestedName), [suggestedName])
  const [saveStem, setSaveStem] = useState(initialSplit.stem)
  const saveExt = initialSplit.ext

  // Overlays
  const [menuState, setMenuState] = useState<{ pos: { left: number; top: number }; items: MenuEntry[] } | null>(null)
  const [newFolderOpen, setNewFolderOpen] = useState(false)
  const [renameTarget, setRenameTarget] = useState<FsEntry | null>(null)
  const [deleteTargets, setDeleteTargets] = useState<FsEntry[]>([])
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false)
  const [moveTargets, setMoveTargets] = useState<FsEntry[]>([])
  const [confirmOverwrite, setConfirmOverwrite] = useState<FsEntry | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [previewEntry, setPreviewEntry] = useState<FsEntry | null>(null)
  const [showHidden, setShowHidden] = useState(false)

  const showToast = useCallback((text: string, actionLabel?: string, onAction?: () => void) => {
    setToast({ id: Date.now(), text, actionLabel, onAction })
  }, [])

  const displayName = useCallback(
    (entryPath: string, fallbackName: string) => {
      const sys = SYSTEM_FOLDERS.find((f) => f.path === entryPath)
      return sys ? String(m[sys.key]) : fallbackName
    },
    [m],
  )

  const loadSeqRef = useRef(0)
  const cwdRef = useRef(cwd)
  cwdRef.current = cwd

  const loadDir = useCallback(async (dir: string, pushHist = false) => {
    const seq = ++loadSeqRef.current
    setLoading(true)
    setLoadFailed(false)
    setSelectedPaths(new Set())
    setLastSelectedIdx(-1)
    if (pushHist) {
      setRawSearch('')
      setSearch('')
    }
    if (pushHist) setHistory((h) => [...h, cwdRef.current])
    try {
      if (dir === 'recent') {
        const info = await desktopMe()
        if (loadSeqRef.current !== seq) return
        const rec = info.recent || []
        setCwd('recent')
        setItems(rec)
      } else if (dir === 'trash') {
        const res = await fsApi.listTrash()
        if (loadSeqRef.current !== seq) return
        setCwd('trash')
        setItems(res.items || [])
      } else {
        let res: { path: string; items: FsEntry[] }
        try {
          res = await fsApi.list(dir)
        } catch (err) {
          if (dir === '/Desktop' && (err as { status?: number })?.status === 404) {
            await fsApi.mkdir('/Desktop').catch(() => {})
            res = await fsApi.list('/Desktop')
          } else {
            throw err
          }
        }
        if (loadSeqRef.current !== seq) return
        setCwd(res.path || '/')
        setItems(res.items || [])
      }
    } catch {
      if (loadSeqRef.current === seq) setLoadFailed(true)
    } finally {
      if (loadSeqRef.current === seq) setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    if (!openedPath) {
      void loadDir('/')
      return () => {
        active = false
      }
    }
    void fsApi
      .stat(openedPath)
      .then((entry) => {
        if (!active) return
        if (entry.is_dir) {
          void loadDir(entry.path)
        } else {
          void loadDir(entry.path.replace(/\/[^/]+$/, '') || '/')
          setPreviewEntry(entry)
        }
      })
      .catch((err) => {
        if (!active) return
        void loadDir(openedPath.replace(/\/[^/]+$/, '') || '/')
        showToast(err.message)
      })
    return () => {
      active = false
    }
  }, [openedPath, loadDir, showToast])

  const matchesAccept = useCallback(
    (entry: FsEntry) => {
      if (directory) return entry.is_dir
      if (entry.is_dir || !acceptExts || !acceptExts.length) return true
      const lower = entry.name.toLowerCase()
      const mime = entry.mime.toLowerCase().split(';')[0]
      return acceptExts.some((ext) => {
        const filter = ext.toLowerCase()
        return filter.endsWith('/*')
          ? mime.startsWith(filter.slice(0, -1))
          : filter.includes('/')
            ? mime === filter
            : lower.endsWith(filter)
      })
    },
    [acceptExts, directory],
  )

  const hiddenCount = useMemo(() => items.filter((it) => isInternalAppDataPath(it.path)).length, [items])

  useEffect(() => {
    let active = true
    setMatches([])
    if (!search.trim() || mode !== 'browse') return
    const timer = setTimeout(async () => {
      try {
        let cursor: string | null = null
        do {
          const page = await fsApi.search(search.trim(), cursor || '', 'text')
          if (!active) return
          setMatches((previous) => [...previous, ...page.items])
          cursor = page.next
        } while (cursor)
      } catch (err) {
        if (active) showToast((err as Error).message)
      }
    }, 200)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [search, mode, items, showToast])

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    const source = q && mode === 'browse' ? matches : items
    const base = showHidden ? source : source.filter((it) => !isInternalAppDataPath(it.path))
    const filtered =
      q && mode !== 'browse'
        ? base.filter((it) => {
            const disp = displayName(it.path, it.name).toLowerCase()
            return disp.includes(q) || it.name.toLowerCase().includes(q)
          })
        : base

    return [...filtered].sort((a, b) => {
      if (a.is_dir !== b.is_dir) return a.is_dir ? -1 : 1
      let cmp = 0
      if (sortBy === 'name') cmp = displayName(a.path, a.name).localeCompare(displayName(b.path, b.name))
      else if (sortBy === 'mtime') cmp = (a.mtime || 0) - (b.mtime || 0)
      else cmp = (a.size || 0) - (b.size || 0)
      return sortAsc ? cmp : -cmp
    })
  }, [items, matches, mode, search, sortBy, sortAsc, displayName, showHidden])

  const selectedEntries = useMemo(
    () => visibleItems.filter((it) => selectedPaths.has(it.path)),
    [visibleItems, selectedPaths],
  )

  const uniqueNameInCwd = useCallback(
    (name: string) => {
      const existing = new Set(items.map((it) => it.name.toLowerCase()))
      if (!existing.has(name.toLowerCase())) return name
      const { stem, ext } = splitExt(name)
      let i = 2
      while (existing.has(`${stem} (${i})${ext}`.toLowerCase())) i += 1
      return `${stem} (${i})${ext}`
    },
    [items],
  )

  const { handleUploadFiles, uploads, busyUploads, failedUploads, setUploadFold, uploadFold, setUploads, uploadOne } =
    useUploadManager({ cwdRef, loadDir, lang, items, MAX_UPLOAD_BYTES })

  const handleActivate = useCallback(
    (entry: FsEntry) => {
      if (entry.is_dir) {
        void loadDir(entry.path, true)
        return
      }
      if (!matchesAccept(entry)) return
      if (mode === 'open') {
        onPickFile?.(entry)
      } else if (mode === 'save') {
        setSaveStem(splitExt(entry.name).stem)
      } else if (shouldQuickPreview(entry.path)) {
        setPreviewEntry(entry)
      } else {
        onOpenFile?.(entry)
      }
    },
    [loadDir, matchesAccept, mode, onOpenFile, onPickFile],
  )

  const handleCreateFolder = async (name: string) => {
    const dir = cwd === 'recent' ? '/' : cwd
    const target = dir === '/' ? `/${name}` : `${dir}/${name}`
    try {
      await fsApi.mkdir(target)
      setNewFolderOpen(false)
      showToast(t(lang, 'uiCreatedFolder', { v0: name }))
      await loadDir(dir)
    } catch {
      showToast(t(lang, 'uiFailedToCreateFolder'))
    }
  }

  const handleRename = async (entry: FsEntry, nextName: string) => {
    const parent = entry.path.replace(/\/[^/]+$/, '') || ''
    const to = `${parent}/${nextName}`
    try {
      await fsApi.rename(entry.path, to)
      setRenameTarget(null)
      showToast(t(lang, 'uiRenamedTo', { v0: nextName }))
      await loadDir(cwd)
    } catch {
      showToast(t(lang, 'uiRenameFailed'))
    }
  }

  const handleDuplicate = async (entry: FsEntry) => {
    const { stem, ext } = splitExt(entry.name)
    const copyName = uniqueNameInCwd(`${stem}${t(lang, 'uiCopy2')}${ext}`)
    const parent = entry.path.replace(/\/[^/]+$/, '') || ''
    try {
      await fsApi.copy(entry.path, `${parent}/${copyName}`)
      showToast(t(lang, 'uiDuplicatedAs', { v0: copyName }))
      await loadDir(cwd)
    } catch {
      showToast(t(lang, 'uiDuplicateFailed'))
    }
  }

  const handleDownload = async (entry: FsEntry) => {
    if (entry.is_dir) return
    try {
      const { bytes, type } = await fsApi.readBytes(entry.path)
      const blob = new Blob(
        [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
        { type },
      )
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = entry.name
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      showToast(t(lang, 'uiDownloadFailed'))
    }
  }

  const handleMoveTo = async (targetDir: string) => {
    const list = moveTargets
    setMoveTargets([])
    try {
      for (const entry of list) {
        if (SYSTEM_FOLDER_SET.has(entry.path)) continue
        const dest = targetDir === '/' ? `/${entry.name}` : `${targetDir}/${entry.name}`
        if (dest === entry.path) continue
        await fsApi.rename(entry.path, dest)
      }
      showToast(t(lang, 'uiMovedTo', { v0: displayName(targetDir, m.allFiles) }))
      await loadDir(cwd)
    } catch {
      showToast(t(lang, 'uiMoveFailed'))
    }
  }

  const handleDeleteConfirmed = async () => {
    const list = deleteTargets
    setDeleteTargets([])
    try {
      for (const entry of list) {
        if (SYSTEM_FOLDER_SET.has(entry.path)) continue
        await fsApi.del(entry.path, entry.is_dir)
      }
      showToast(t(lang, 'uiDeletedItemS', { v0: list.length }))
      await loadDir(cwd)
    } catch {
      showToast(t(lang, 'uiDeleteFailed'))
    }
  }

  const requestProtectOrRun = (entry: FsEntry, fn: () => void) => {
    if (SYSTEM_FOLDER_SET.has(entry.path)) {
      showToast(t(lang, 'uiSystemFoldersCannotBeModified'))
      return
    }
    fn()
  }

  const openEntryMenu = (anchor: HTMLElement | { clientX: number; clientY: number }, entry: FsEntry) => {
    const isSys = SYSTEM_FOLDER_SET.has(entry.path)
    const editor = entry.is_dir ? null : editorAppForFile(entry.path)
    const itemsList: MenuEntry[] = [
      ...(entry.is_dir
        ? [
            {
              label: m.open,
              icon: 'ext' as const,
              onClick: () => handleActivate(entry),
            },
          ]
        : [
            {
              label: t(lang, 'uiCopyFileLink'),
              icon: 'ext' as const,
              onClick: () => {
                const url = new URL('/', location.origin)
                url.searchParams.set('file', entry.id)
                void navigator.clipboard.writeText(url.href).then(
                  () => showToast(t(lang, 'uiFileLinkCopied')),
                  (err) => showToast(err.message),
                )
              },
            },
            {
              label: t(lang, 'uiQuickLook'),
              icon: 'ext' as const,
              onClick: () => setPreviewEntry(entry),
            },
            ...(editor
              ? [
                  {
                    label: t(lang, 'uiOpenIn2', { v0: appName(editor, lang) }),
                    icon: 'ext' as const,
                    onClick: () => (onOpenApp ? onOpenApp(editor.id, entry.path) : onOpenFile?.(entry)),
                  },
                ]
              : []),
          ]),
      { kind: 'sep' },
      {
        label: m.rename,
        icon: 'pen',
        disabled: isSys,
        onClick: () => requestProtectOrRun(entry, () => setRenameTarget(entry)),
      },
      {
        label: t(lang, 'uiMoveTo'),
        icon: 'move',
        disabled: isSys,
        onClick: () => requestProtectOrRun(entry, () => setMoveTargets([entry])),
      },
      {
        label: t(lang, 'uiDuplicate'),
        icon: 'copy',
        onClick: () => void handleDuplicate(entry),
      },
      {
        label: t(lang, 'uiDownload'),
        icon: 'download',
        disabled: entry.is_dir,
        onClick: () => void handleDownload(entry),
      },
      { kind: 'sep' },
      {
        label: m.delete,
        icon: 'trash',
        danger: true,
        disabled: isSys,
        onClick: () => requestProtectOrRun(entry, () => setDeleteTargets([entry])),
      },
    ]
    setMenuState({ pos: calcMenuPos(anchor, rootRef.current, 184, 240), items: itemsList })
  }

  const handleRowSelect = (e: React.MouseEvent, entry: FsEntry, idx: number) => {
    if (!matchesAccept(entry)) return
    if (mode !== 'browse' && !multiple) {
      setSelectedPaths(new Set([entry.path]))
      setLastSelectedIdx(idx)
      if (mode === 'save' && !entry.is_dir) setSaveStem(splitExt(entry.name).stem)
      return
    }
    if (e.shiftKey && lastSelectedIdx >= 0 && lastSelectedIdx < visibleItems.length) {
      const start = Math.max(0, Math.min(lastSelectedIdx, idx))
      const end = Math.min(visibleItems.length - 1, Math.max(lastSelectedIdx, idx))
      const next = new Set(selectedPaths)
      for (let i = start; i <= end; i += 1) {
        if (visibleItems[i]) next.add(visibleItems[i].path)
      }
      setSelectedPaths(next)
    } else if (e.metaKey || e.ctrlKey) {
      const next = new Set(selectedPaths)
      if (next.has(entry.path)) next.delete(entry.path)
      else next.add(entry.path)
      setSelectedPaths(next)
      setLastSelectedIdx(idx)
    } else {
      setSelectedPaths(new Set([entry.path]))
      setLastSelectedIdx(idx)
    }
  }

  // 键盘快捷键
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input, textarea')) return
    if (e.key === 'Escape') {
      setSelectedPaths(new Set())
      setMenuState(null)
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a' && mode === 'browse') {
      e.preventDefault()
      setSelectedPaths(new Set(visibleItems.map((it) => it.path)))
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!visibleItems.length) return
      e.preventDefault()
      const nextIdx =
        lastSelectedIdx < 0
          ? 0
          : Math.max(0, Math.min(visibleItems.length - 1, lastSelectedIdx + (e.key === 'ArrowDown' ? 1 : -1)))
      setLastSelectedIdx(nextIdx)
      setSelectedPaths(new Set([visibleItems[nextIdx].path]))
    } else if (e.key === ' ' && mode === 'browse' && selectedEntries.length === 1 && !selectedEntries[0].is_dir) {
      e.preventDefault()
      setPreviewEntry(selectedEntries[0])
    } else if (e.key === 'Enter' && selectedEntries.length === 1) {
      handleActivate(selectedEntries[0])
    } else if (e.key === 'F2' && mode === 'browse' && selectedEntries.length === 1) {
      requestProtectOrRun(selectedEntries[0], () => setRenameTarget(selectedEntries[0]))
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && mode === 'browse' && selectedEntries.length > 0) {
      const removable = selectedEntries.filter((it) => !SYSTEM_FOLDER_SET.has(it.path))
      if (removable.length) setDeleteTargets(removable)
    }
  }

  const saveSelection = async (path: string, revision?: string) => {
    try {
      await onSaveFile?.(path, revision)
    } catch (err) {
      showToast((err as Error).message)
      void loadDir(cwd)
    }
  }

  const submitSave = () => {
    const clean = saveStem.trim()
    if (!clean || cwd === 'recent') return
    if (/[\\/]/.test(clean) || clean === '.' || clean === '..') {
      setToast({ id: Date.now(), text: t(lang, 'uiFilenameCannotContainOr') })
      return
    }
    const fullName = `${clean}${saveExt}`
    const targetPath = cwd === '/' ? `/${fullName}` : `${cwd}/${fullName}`
    const existing = items.find((it) => !it.is_dir && it.path === targetPath)
    if (existing) {
      setConfirmOverwrite(existing)
      return
    }
    void saveSelection(targetPath)
  }

  const breadcrumbs = cwd === '/' || cwd === 'recent' ? [] : cwd.split('/').filter(Boolean)
  const totalSelectedSize = selectedEntries.reduce((acc, it) => acc + (it.size || 0), 0)

  return (
    <div
      ref={rootRef}
      tabIndex={0}
      className={`fm-app ${draggingDrop ? 'dragging' : ''}`}
      onKeyDown={handleKeyDown}
      onDragOver={(e) => {
        if (mode !== 'browse') return
        e.preventDefault()
        setDraggingDrop(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDraggingDrop(false)
      }}
      onDrop={(e) => {
        if (mode !== 'browse') return
        e.preventDefault()
        setDraggingDrop(false)
        handleUploadFiles(e.dataTransfer.files)
      }}
    >
      <div className="fm-drop">
        <Glyph name="upload" size={28} />
        <b>{t(lang, 'uiDropFilesToUpload')}</b>
      </div>

      {/* 左侧边栏 */}
      <FileTree {...{ cwd, loadDir, lang, m, SYSTEM_FOLDERS, mode }} />

      {/* 右侧主区 */}
      <div className="fm-main">
        <header className="fm-bar">
          {mode === 'browse' && selectedEntries.length > 0 ? (
            <div className="fm-sel-bar">
              <b>{t(lang, 'uiSelected', { v0: selectedEntries.length })}</b>
              {selectedEntries.length === 1 && (
                <button type="button" className="btn" onClick={() => handleActivate(selectedEntries[0])}>
                  {m.open}
                </button>
              )}
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const movable = selectedEntries.filter((it) => !SYSTEM_FOLDER_SET.has(it.path))
                  if (!movable.length) showToast(t(lang, 'uiCannotMoveSystemFolders'))
                  else setMoveTargets(movable)
                }}
              >
                <Glyph name="move" size={14} />
                <span>{t(lang, 'uiMove')}</span>
              </button>
              {selectedEntries.length === 1 && !selectedEntries[0].is_dir && (
                <button type="button" className="btn" onClick={() => void handleDownload(selectedEntries[0])}>
                  <Glyph name="download" size={14} />
                  <span>{t(lang, 'uiDownload')}</span>
                </button>
              )}
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  const removable = selectedEntries.filter((it) => !SYSTEM_FOLDER_SET.has(it.path))
                  if (!removable.length) showToast(t(lang, 'uiCannotDeleteSystemFolders'))
                  else setDeleteTargets(removable)
                }}
              >
                <Glyph name="trash" size={14} />
                <span>{m.delete}</span>
              </button>
              <span className="sp" />
              <button
                type="button"
                className="ico"
                aria-label={t(lang, 'uiClear')}
                onClick={() => setSelectedPaths(new Set())}
              >
                <Glyph name="x" size={15} />
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                className="ico"
                disabled={history.length === 0}
                aria-label={t(lang, 'uiBack')}
                onClick={() => {
                  const prev = history[history.length - 1]
                  if (!prev) return
                  setHistory((h) => h.slice(0, -1))
                  void loadDir(prev, false)
                }}
              >
                <Glyph name="back" size={16} />
              </button>

              {/* 手机端目录切换菜单 */}
              <button
                type="button"
                className="fm-mob-dir"
                onClick={(e) => {
                  const itemsList: MenuEntry[] = [
                    {
                      label: t(lang, 'uiRecent'),
                      icon: 'clock',
                      checked: cwd === 'recent',
                      onClick: () => void loadDir('recent', true),
                    },
                    { label: m.allFiles, icon: 'folder', checked: cwd === '/', onClick: () => void loadDir('/', true) },
                    { kind: 'sep' },
                    ...SYSTEM_FOLDERS.map((f) => ({
                      label: String(m[f.key]),
                      icon: 'folder' as const,
                      checked: cwd === f.path,
                      onClick: () => void loadDir(f.path, true),
                    })),
                    ...(mode === 'browse'
                      ? [
                          { kind: 'sep' as const },
                          {
                            label: t(lang, 'uiTrash'),
                            icon: 'trash' as const,
                            checked: cwd === 'trash',
                            onClick: () => void loadDir('trash', true),
                          },
                        ]
                      : []),
                  ]
                  setMenuState({ pos: calcMenuPos(e.currentTarget, rootRef.current, 184, 320), items: itemsList })
                }}
              >
                <span>
                  {cwd === 'recent'
                    ? t(lang, 'uiRecent')
                    : cwd === 'trash'
                      ? t(lang, 'uiTrash')
                      : cwd === '/'
                        ? m.allFiles
                        : displayName(cwd, breadcrumbs[breadcrumbs.length - 1] || m.allFiles)}
                </span>
                <Glyph name="chevd" size={14} />
              </button>

              {/* 桌面面包屑 */}
              <div className="fm-crumbs">
                {cwd === 'recent' ? (
                  <button type="button" className="cur">
                    {t(lang, 'uiRecent')}
                  </button>
                ) : cwd === 'trash' ? (
                  <button type="button" className="cur">
                    {t(lang, 'uiTrash')}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className={breadcrumbs.length === 0 ? 'cur' : ''}
                      onClick={() => void loadDir('/', true)}
                    >
                      {m.allFiles}
                    </button>
                    {breadcrumbs.map((seg, i) => {
                      const target = '/' + breadcrumbs.slice(0, i + 1).join('/')
                      const isLast = i === breadcrumbs.length - 1
                      return (
                        <span key={target} style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          <Glyph name="chev" size={13} />
                          <button
                            type="button"
                            className={isLast ? 'cur' : ''}
                            onClick={() => void loadDir(target, true)}
                          >
                            {displayName(target, seg)}
                          </button>
                        </span>
                      )
                    })}
                  </>
                )}
              </div>

              <span className="sp" />

              <div className="search">
                <Glyph name="search" size={14} />
                <input
                  type="search"
                  className="inp"
                  value={rawSearch}
                  placeholder={mode === 'browse' ? t(lang, 'uiSearchAllFiles') : t(lang, 'uiFilter')}
                  onCompositionStart={() => {
                    composingRef.current = true
                  }}
                  onCompositionEnd={(e) => {
                    composingRef.current = false
                    setSearch(e.currentTarget.value)
                  }}
                  onChange={(e) => {
                    setRawSearch(e.target.value)
                    if (!composingRef.current) setSearch(e.target.value)
                  }}
                />
              </div>

              <button
                type="button"
                className="ico"
                aria-label={t(lang, 'uiToggleView')}
                onClick={() => setViewMode((v) => (v === 'list' ? 'grid' : 'list'))}
              >
                <Glyph name={viewMode === 'list' ? 'grid' : 'list'} size={16} />
              </button>

              {mode === 'browse' && cwd === 'trash' && items.length > 0 && (
                <button type="button" className="btn danger" onClick={() => setConfirmEmptyTrash(true)}>
                  {t(lang, 'uiEmptyTrash')}
                </button>
              )}
              {(mode === 'browse' || mode === 'save') && cwd !== 'recent' && cwd !== 'trash' && (
                <button type="button" className="ico" title={m.newFolder} onClick={() => setNewFolderOpen(true)}>
                  <Glyph name="folderPlus" size={17} />
                </button>
              )}
              {mode === 'browse' && cwd !== 'recent' && cwd !== 'trash' && (
                <>
                  <button type="button" className="btn pri" onClick={() => fileInputRef.current?.click()}>
                    <Glyph name="upload" size={14} />
                    <span>{m.upload}</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    hidden
                    onChange={(e) => {
                      handleUploadFiles(e.target.files)
                      e.target.value = ''
                    }}
                  />
                </>
              )}
            </>
          )}
        </header>

        <FileList
          {...{
            setSelectedPaths,
            loading,
            loadFailed,
            loadDir,
            cwd,
            visibleItems,
            search,
            m,
            mode,
            fileInputRef,
            lang,
            showToast,
            viewMode,
            setSortAsc,
            sortBy,
            sortAsc,
            setSortBy,
            selectedPaths,
            matchesAccept,
            handleRowSelect,
            handleActivate,
            openEntryMenu,
            displayName,
          }}
        />

        {/* 底部状态栏（browse 模式）或 open / save 操作底栏 */}
        {mode === 'browse' ? (
          <footer className="fm-status">
            <span>
              {selectedEntries.length > 0
                ? t(lang, 'uiSelected', { v0: selectedEntries.length })
                : t(lang, 'uiItems', { v0: visibleItems.length })}
              {selectedEntries.length > 0 && totalSelectedSize > 0 && ' · ' + fmtFileSize(totalSelectedSize)}
            </span>
            {(hiddenCount > 0 || showHidden) && (
              <button type="button" className="fm-hidden-toggle" onClick={() => setShowHidden((v) => !v)}>
                {showHidden ? t(lang, 'uiHideAppData') : t(lang, 'uiShowHiddenAppData', { v0: hiddenCount })}
              </button>
            )}
          </footer>
        ) : mode === 'open' ? (
          <footer className="fm-foot">
            <span className="who">
              {selectedEntries.length === 1 && !selectedEntries[0].is_dir
                ? selectedEntries[0].name
                : acceptExts?.length
                  ? `${t(lang, 'uiSupported')}${acceptExts.join(' ')}`
                  : t(lang, 'uiSelectAFile')}
            </span>
            <button type="button" className="btn" onClick={onCancel}>
              {t(lang, 'uiCancel')}
            </button>
            <button
              type="button"
              className="btn pri"
              disabled={
                directory
                  ? (cwd === 'recent' && !selectedEntries.length) || selectedEntries.some((it) => !it.is_dir)
                  : !selectedEntries.length || selectedEntries.some((it) => it.is_dir || !matchesAccept(it))
              }
              onClick={async () => {
                try {
                  if (directory) onPickFile?.(selectedEntries[0] || (await fsApi.stat(cwd)))
                  else if (multiple) onPickMany?.(selectedEntries)
                  else onPickFile?.(selectedEntries[0])
                } catch (err) {
                  showToast((err as Error).message)
                }
              }}
            >
              {m.open}
            </button>
          </footer>
        ) : (
          <footer className="fm-foot">
            <div className="fm-save-box">
              <input
                value={saveStem}
                onChange={(e) => setSaveStem(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) submitSave()
                }}
              />
              {saveExt && <span>{saveExt}</span>}
            </div>
            <button type="button" className="btn" onClick={onCancel}>
              {t(lang, 'uiCancel')}
            </button>
            <button
              type="button"
              className="btn pri"
              disabled={!saveStem.trim() || cwd === 'recent'}
              onClick={submitSave}
            >
              {m.save}
            </button>
          </footer>
        )}
      </div>

      {/* 上传进度浮卡（不闪，复用同一 DOM 节点） */}
      <UploadProgress
        {...{ uploads, busyUploads, lang, failedUploads, setUploadFold, uploadFold, setUploads, uploadOne }}
      />

      {/* 菜单与对话框 */}
      <WinMenu
        open={!!menuState}
        pos={menuState?.pos || null}
        items={menuState?.items || []}
        onClose={() => setMenuState(null)}
      />

      <PromptDialog
        open={newFolderOpen}
        title={m.newFolder}
        initialValue=""
        placeholder={t(lang, 'uiFolderName')}
        confirmLabel={t(lang, 'uiCreate')}
        cancelLabel={t(lang, 'uiCancel')}
        validate={(v) => (!v ? ' ' : v.includes('/') ? t(lang, 'uiCannotContain') : '')}
        onConfirm={(name) => void handleCreateFolder(name)}
        onClose={() => setNewFolderOpen(false)}
      />

      <PromptDialog
        open={!!renameTarget}
        title={m.rename}
        initialValue={renameTarget?.name || ''}
        confirmLabel={t(lang, 'uiRename')}
        cancelLabel={t(lang, 'uiCancel')}
        selectStem={!!renameTarget && !renameTarget.is_dir}
        validate={(v) => (!v ? ' ' : v.includes('/') ? t(lang, 'uiCannotContain') : '')}
        onConfirm={(next) => renameTarget && void handleRename(renameTarget, next)}
        onClose={() => setRenameTarget(null)}
      />

      <ConfirmDialog
        open={deleteTargets.length > 0}
        title={
          deleteTargets.length === 1
            ? t(lang, 'uiDelete4', { v0: deleteTargets[0].name })
            : t(lang, 'uiDeleteItems', { v0: deleteTargets.length })
        }
        message={t(lang, 'uiMoveToTrashConfirm')}
        confirmLabel={m.delete}
        cancelLabel={t(lang, 'uiCancel')}
        danger
        onConfirm={() => void handleDeleteConfirmed()}
        onClose={() => setDeleteTargets([])}
      />

      <WinDialog open={moveTargets.length > 0} title={t(lang, 'uiMoveTo')} onClose={() => setMoveTargets([])}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingBottom: 10 }}>
          {[
            { path: '/', label: m.allFiles },
            ...SYSTEM_FOLDERS.map((f) => ({ path: f.path, label: String(m[f.key]) })),
          ].map((dest) => (
            <button key={dest.path} type="button" className="mi" onClick={() => void handleMoveTo(dest.path)}>
              <Glyph name="folder" size={16} />
              <span>{dest.label}</span>
            </button>
          ))}
        </div>
      </WinDialog>

      <ConfirmDialog
        open={!!confirmOverwrite}
        title={t(lang, 'uiFileAlreadyExistsReplaceIt')}
        message={t(lang, 'uiReplacingWillOverwriteTheExistingFile')}
        confirmLabel={t(lang, 'uiReplace')}
        cancelLabel={t(lang, 'uiCancel')}
        danger
        onConfirm={() => {
          if (confirmOverwrite) void saveSelection(confirmOverwrite.path, confirmOverwrite.revision)
          setConfirmOverwrite(null)
        }}
        onClose={() => setConfirmOverwrite(null)}
      />

      <ConfirmDialog
        open={confirmEmptyTrash}
        title={t(lang, 'uiEmptyTrash')}
        message={t(lang, 'uiAllItemsInTrashWillBePermanentlyDeleted')}
        confirmLabel={t(lang, 'uiEmptyTrash')}
        cancelLabel={m.cancel}
        danger
        onConfirm={async () => {
          setConfirmEmptyTrash(false)
          try {
            await fsApi.purgeTrash()
            showToast(t(lang, 'uiTrashEmptied'))
            void loadDir('trash')
          } catch (e) {
            showToast((e as Error).message || t(lang, 'uiFailedToEmptyTrash'))
          }
        }}
        onClose={() => setConfirmEmptyTrash(false)}
      />

      {previewEntry && (
        <FilePreviewModal
          entry={previewEntry}
          siblings={visibleItems}
          lang={lang}
          onClose={() => setPreviewEntry(null)}
          onSelectEntry={(next) => setPreviewEntry(next)}
          onOpenInApp={(appId, filePath) =>
            onOpenApp ? onOpenApp(appId, filePath) : onOpenFile?.({ ...previewEntry, path: filePath })
          }
          onDownload={(ent) => void handleDownload(ent)}
        />
      )}

      <WinToast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  )
}

export function NativeApp({ ctx, win }: import('../AppHost').AppHostProps) {
  return (
    <FileManager
      openedPath={win.filePath}
      lang={ctx.lang}
      m={ctx.m}
      onOpenFile={ctx.onOpenFile}
      onOpenApp={ctx.onOpenApp}
    />
  )
}
