import { t } from '../lib/i18n'
import { useDesktopData } from './useDesktopData'
import { getWorkArea } from './useWindowManager'
import type { CloseGuard, PickerRequest } from './useBridgeHost'
import { Taskbar } from './Taskbar'
import { ContextMenu } from './ContextMenu'
import { useBridgeHost } from './useBridgeHost'
import { useWindowManager } from './useWindowManager'
import { appEntryUrl } from '@wandesk/shared/apps/entry'
import type { SingleAppSession } from './SingleAppEntry'
import { DesktopConnection } from './DesktopConnection'
import BootScreen from '../kit/BootScreen'
import { useLayoutController, type Workspace } from './useLayoutController'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { replayDrafts, fsApi, kvApi, recordRecent, storeApi } from '../lib/api'
import {
  appById,
  appForFile,
  editorAppForFile,
  isAppInstalled,
  setInstalledAppIds,
  shouldQuickPreview,
  appName,
  appSub,
  getAllApps,
  isUserDocumentPath,
  type DesktopAppMeta,
} from '../apps/catalog'
import type { SettingsLocation, SettingsPage } from '../apps/settings/pages'
import { AppHost } from '../apps/AppHost'
const AssistantApp = lazy(() => import('../apps/assistant'))
const FileManager = lazy(() => import('../apps/files'))
import FilePreviewModal from '../apps/files/FilePreviewModal'
import { LANGUAGE_KEY } from '../lib/language'
import { detectLanguage, intlLocaleFor, loadLocale, MESSAGES, type Language } from '../lib/i18n'
import type { DesktopMe, FsEntry, OpenWindow, RecentFile } from '../lib/types'
import AppIcon from '../kit/AppIcon'
import FileIcon from '../kit/FileIcon'
import { ConfirmDialog, PromptDialog } from '../kit/UiKit'
import { splitExt } from '../apps/files/useUploadManager'
import { appOrigin } from '@wandesk/shared/apps/origin'
import { FileAccess } from './FileAccess'
import { DesktopRunner } from './DesktopRun'
import { DesktopIcons, type DeskContextTarget } from './icons/DesktopIcons'
import VisionOperator from './vision/VisionOperator'
import { normalizeWallpaperId, resolveWallpaperArt, wallpaperById, type WallpaperId } from './wallpapers'
import { SingularityWallpaper } from './SingularityWallpaper'
import SeaCanvas from '../kit/SeaCanvas'
import type { ThemeMode } from '../apps/AppHost'
import { cancelAppPrefetch, prefetchAppNow, scheduleAppPrefetch } from './prefetch'

const PINNED_DOCK_IDS = ['assistant', 'files'] as const
function useIsMobile() {
  const [mobile, setMobile] = useState(() => window.innerWidth <= 760)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 760px)')
    const onChange = () => setMobile(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return mobile
}

export function DesktopShell({
  single,
  onLogout,
  onReady,
}: { single?: SingleAppSession; onLogout?: () => void; onReady?: React.Ref<HTMLDivElement> } = {}) {
  const isMobile = useIsMobile()
  const [lang, setLangState] = useState<Language>(detectLanguage)
  const setLang = useCallback((next: Language) => {
    void loadLocale(next).then(() => setLangState(next))
  }, [])
  const [wallpaper, setWallpaper] = useState<WallpaperId>(() =>
    normalizeWallpaperId(localStorage.getItem('wandesk.wallpaper')),
  )
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('wandesk.theme')
    return saved === 'dark' || saved === 'light' || saved === 'system' ? saved : 'light'
  })
  const [systemDark, setSystemDark] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches,
  )
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setSystemDark(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  const isDark = theme === 'dark' || (theme === 'system' && systemDark)
  useEffect(() => {
    localStorage.setItem('wandesk.theme', theme)
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light'
  }, [theme, isDark])
  const [confirmDeleteApp, setConfirmDeleteApp] = useState<DesktopAppMeta | null>(null)
  const [error, setError] = useState('')
  const [offline, setOffline] = useState(!navigator.onLine)
  useEffect(() => {
    const online = () => {
      setOffline(false)
      void replayDrafts().catch(() => {})
    }
    const disconnected = () => setOffline(true)
    window.addEventListener('online', online)
    window.addEventListener('offline', disconnected)
    if (navigator.onLine) online()
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('offline', disconnected)
    }
  }, [])
  const [selectedIcon, setSelectedIcon] = useState<string | null>(null)

  // 弹出层与移动端抽屉状态
  const [launcherOpen, setLauncherOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [mobileSheet, setMobileSheet] = useState<'wins' | 'desk-menu' | null>(null)
  const [hiddenFromDesktop, setHiddenFromDesktop] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('wandesk.desktopHidden') || 'null')
      if (Array.isArray(saved)) return saved.filter((x): x is string => typeof x === 'string')
    } catch {}
    return []
  })
  const [ctxOpen, setCtxOpen] = useState(false)
  const [ctxTarget, setCtxTarget] = useState<
    DeskContextTarget & { source?: 'desktop' | 'launcher' | 'title'; fileId?: string }
  >({
    x: 0,
    y: 0,
    kind: 'blank',
  })
  const [settingsLocation, setSettingsLocation] = useState<SettingsLocation>({ page: null, search: '' })
  const [initialOrder, setInitialOrder] = useState<{ id: string; cancelled: boolean } | null>(() => {
    const params = new URLSearchParams(window.location.search)
    const id = params.get('order')
    if (!id) return null
    return { id, cancelled: params.has('cancelled') }
  })
  const fileAccess = useRef(new FileAccess())
  const [fsPrompt, setFsPrompt] = useState<{ message: string; resolve: (ok: boolean) => void } | null>(null)
  const [picker, setPicker] = useState<PickerRequest | null>(null)
  const [quickPreview, setQuickPreview] = useState<FsEntry | null>(null)
  const [desktopFiles, setDesktopFiles] = useState<FsEntry[]>([])
  const [newDesktopFolderOpen, setNewDesktopFolderOpen] = useState(false)
  const [renameDesktopEntry, setRenameDesktopEntry] = useState<FsEntry | null>(null)
  const [deleteDesktopEntry, setDeleteDesktopEntry] = useState<FsEntry | null>(null)
  const desktopUploadInputRef = useRef<HTMLInputElement>(null)
  const [clock, setClock] = useState(() => new Date())
  const [deskSize, setDeskSize] = useState(() => ({
    w: window.innerWidth,
    h: window.innerHeight - (window.innerWidth <= 760 ? 58 : 52),
  }))

  const iframeRefs = useRef<Map<string, HTMLIFrameElement>>(new Map())
  const closeOverlays = useCallback(() => {
    setLauncherOpen(false)
    setMobileSheet(null)
    setCtxOpen(false)
    setLayoutMenu(null)
  }, [])

  const [visionOpen, setVisionOpen] = useState(false)
  const [visionRunning, setVisionRunning] = useState(false)

  const {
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
  } = useWindowManager({ single, closeOverlays, isMobile })

  const {
    me,
    setMe,
    installedApps,
    iconOrders,
    setInstalledApps,
    handleSaveOrder,
    refreshApps,
  } = useDesktopData(single, setWindows, setHiddenFromDesktop, setError)
  const installedAppsRef = useRef<string[]>(installedApps)
  installedAppsRef.current = installedApps
  useEffect(() => {
    setInstalledAppIds(installedApps)
  }, [installedApps])
  const meRef = useRef<DesktopMe | null>(null)
  meRef.current = me
  const langRef = useRef<Language>(lang)
  langRef.current = lang
  const launcherInputRef = useRef<HTMLInputElement>(null)
  const layoutTimerRef = useRef<number>(0)
  const errorTimerRef = useRef<number>(0)

  const m = MESSAGES[lang]
  const activeWall = wallpaperById(wallpaper)
  const resolvedWall = resolveWallpaperArt(activeWall, isDark)
  const isWallpaperPaused = windows.some((w) => w.maximized && !w.minimized)

  const showToastError = useCallback((text: string) => {
    setError(text)
    clearTimeout(errorTimerRef.current)
    errorTimerRef.current = window.setTimeout(() => setError(''), 3500)
  }, [])

  // 时钟与桌面尺寸监听
  useEffect(() => {
    if (single) return
    const timer = window.setInterval(() => setClock(new Date()), 15000)
    const onResize = () =>
      setDeskSize({ w: window.innerWidth, h: window.innerHeight - (window.innerWidth <= 760 ? 58 : 52) })
    window.addEventListener('resize', onResize)
    return () => {
      clearInterval(timer)
      window.removeEventListener('resize', onResize)
    }
  }, [single])

  useEffect(() => {
    localStorage.setItem(LANGUAGE_KEY, lang)
    document.documentElement.lang = lang
    iframeRefs.current.forEach((frame) => {
      try {
        frame.contentWindow?.postMessage({ __wandesk_lang: lang }, '*')
      } catch {}
    })
  }, [lang])

  useEffect(() => {
    localStorage.setItem('wandesk.wallpaper', wallpaper)
  }, [wallpaper])

  const restoreWorkspace = useCallback(
    (workspace: Workspace) => {
      const restored = workspace.windows
        .filter((win) => appById(win.appId))
        .map((win) => ({
          ...win,
          x: Math.max(0, Math.min(win.x, window.innerWidth - 90)),
          y: Math.max(0, Math.min(win.y, window.innerHeight - 70)),
        }))
      setWindows(restored)
      setFocusedId(workspace.focusedId)
      zCounter.current = Math.max(20, ...restored.map((win) => win.z))
      setLang(workspace.lang)
      setWallpaper(normalizeWallpaperId(workspace.wallpaper))
    },
    [setLang],
  )
  const { restored, workspaceReady } = useLayoutController(
    single ? undefined : me?.user.id,
    isMobile ? 'mobile' : 'desktop',
    { windows, focusedId, lang, wallpaper },
    restoreWorkspace,
    setError,
    showToastError,
  )

  // 全局快捷键：⌘K / Ctrl+K 呼出启动器，Esc 关闭弹层
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!single && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setLauncherOpen((prev) => {
          const next = !prev
          if (next) {
            setMobileSheet(null)
            setCtxOpen(false)
            setSearch('')
            setTimeout(() => launcherInputRef.current?.focus(), 40)
          }
          return next
        })
      } else if (e.key === 'Escape') {
        if (picker) {
          picker.resolve(null)
          setPicker(null)
        } else {
          closeOverlays()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [closeOverlays, picker, single])

  const installedSet = useMemo(() => new Set(installedApps), [installedApps])
  const hiddenSet = useMemo(() => new Set(hiddenFromDesktop), [hiddenFromDesktop])

  const persistHidden = useCallback((nextHidden: string[]) => {
    localStorage.setItem('wandesk.desktopHidden', JSON.stringify(nextHidden))
    void kvApi.set('desktop', 'hidden_icons', nextHidden).catch(() => {})
  }, [])

  const hideFromDesktop = useCallback(
    (appId: string) => {
      setHiddenFromDesktop((prev) => {
        if (prev.includes(appId)) return prev
        const next = [...prev, appId]
        persistHidden(next)
        return next
      })
    },
    [persistHidden],
  )

  const addToDesktop = useCallback(
    (appId: string) => {
      setHiddenFromDesktop((prev) => {
        if (!prev.includes(appId)) return prev
        const next = prev.filter((id) => id !== appId)
        persistHidden(next)
        return next
      })
    },
    [persistHidden],
  )

  const desktopApps = useMemo(() => {
    const defaultOrder = [
      'assistant',
      'files',
      'documents',
      'spreadsheet',
      'presentation',
      'calendar',
      'whiteboard',
      'store',
      'task-manager',
      'settings',
    ]
    const rank = (id: string) => {
      const i = defaultOrder.indexOf(id)
      return i === -1 ? defaultOrder.length : i
    }
    return installedApps
      .filter((id) => !hiddenSet.has(id))
      .map((id) => appById(id))
      .filter((a): a is DesktopAppMeta => !!a)
      .sort((a, b) => rank(a.id) - rank(b.id))
  }, [installedApps, hiddenSet])

  const currentForm: 'desktop' | 'mobile' = isMobile ? 'mobile' : 'desktop'
  const resetLayout = () => handleSaveOrder(currentForm, [])

  const refreshDesktopFiles = useCallback(() => {
    if (single) return
    void fsApi
      .list('/Desktop')
      .then((res) => {
        setDesktopFiles(res.items || [])
      })
      .catch((err) => {
        if ((err as { status?: number })?.status === 404) {
          setDesktopFiles([])
        }
      })
  }, [single])

  useEffect(() => {
    if (single) return
    refreshDesktopFiles()
    const onChanged = () => refreshDesktopFiles()
    window.addEventListener('wandesk:fs-changed', onChanged)
    window.addEventListener('focus', onChanged)
    return () => {
      window.removeEventListener('wandesk:fs-changed', onChanged)
      window.removeEventListener('focus', onChanged)
    }
  }, [single, refreshDesktopFiles])

  const ensureDesktopDir = useCallback(async () => {
    try {
      await fsApi.mkdir('/Desktop')
    } catch {
      // /Desktop already exists
    }
  }, [])

  const notifyFileReload = useCallback(
    (filePath: string) => {
      if (!filePath) return
      if (filePath === '/Desktop' || filePath.startsWith('/Desktop/')) {
        refreshDesktopFiles()
      }
      for (const w of windowsRef.current) {
        if (w.filePath !== filePath) continue
        const frame = iframeRefs.current.get(w.id)
        try {
          frame?.contentWindow?.postMessage(
            { __wandesk_file_reload: true, path: filePath },
            w.appId.startsWith('u-') ? '*' : appOrigin(window.location.origin, w.appId),
          )
        } catch {}
      }
    },
    [refreshDesktopFiles],
  )

  const launchApp = useCallback(
    (
      appId: string,
      filePath?: string,
      opts?: { background?: boolean; reload?: boolean; fileId?: string },
    ): string | undefined => {
      const meta = appById(appId)
      if (!meta) return undefined
      if (!installedAppsRef.current.includes(appId) && !isAppInstalled(appId)) {
        if (filePath) {
          void fsApi
            .stat(filePath)
            .then((entry) => {
              if (!entry.is_dir) setQuickPreview(entry)
            })
            .catch(() => {})
        }
        return undefined
      }
      if (appId === 'store') refreshApps()
      const bg = !!opts?.background
      if (!bg) {
        closeOverlays()
        setSelectedIcon(null)
      }

      const newId = crypto.randomUUID()
      const existingBefore = windowsRef.current.find((w) => w.appId === appId && (!filePath || w.filePath === filePath))

      setWindows((prev) => {
        const existing = prev.find((w) => w.appId === appId && (!filePath || w.filePath === filePath))
        if (existing) {
          if (bg) {
            return prev.map((w) => (w.id === existing.id ? { ...w, minimized: false } : w))
          }
          zCounter.current += 1
          const nextZ = zCounter.current
          setFocusedId(existing.id)
          return prev.map((w) => (w.id === existing.id ? { ...w, minimized: false, z: nextZ } : w))
        }
        const a = getWorkArea(window.innerWidth <= 760)
        const ww = Math.min(1040, Math.max(680, Math.round(a.w * 0.68)))
        const hh = Math.min(720, Math.max(500, a.h - 44))
        const k = prev.length % 6
        const x = Math.max(a.x, Math.min(Math.round(a.x + (a.w - ww) / 2) + (k - 2) * 26, a.x + a.w - ww))
        const y = Math.max(a.y, Math.min(a.y + 16 + k * 24, a.y + a.h - hh))
        const id = newId
        if (bg) {
          const minZ = prev.length ? Math.min(...prev.map((win) => win.z)) : 10
          const nextZ = Math.max(1, minZ - 1)
          const bumped = nextZ === minZ ? prev.map((win) => ({ ...win, z: win.z + 2 })) : prev
          return [
            ...bumped,
            {
              id,
              appId,
              filePath,
              fileId: opts?.fileId,
              minimized: false,
              maximized: window.innerWidth <= 760,
              x,
              y,
              w: ww,
              h: hh,
              z: nextZ,
            },
          ]
        }
        zCounter.current += 1
        const nextZ = zCounter.current
        setFocusedId(id)
        return [
          ...prev,
          {
            id,
            appId,
            filePath,
            fileId: opts?.fileId,
            minimized: false,
            maximized: window.innerWidth <= 760,
            x,
            y,
            w: ww,
            h: hh,
            z: nextZ,
          },
        ]
      })

      if (existingBefore && filePath && existingBefore.filePath === filePath && (opts?.reload || !bg)) {
        notifyFileReload(filePath)
      }

      if (filePath && isUserDocumentPath(filePath)) {
        void recordRecent(filePath, appId, filePath.split('/').pop())
          .then((res) => setMe((cur) => (cur ? { ...cur, recent: res.recent } : cur)))
          .catch(() => {})
      }
      if (filePath && !existingBefore?.fileId && !opts?.fileId) {
        const id = existingBefore?.id || newId
        void fsApi
          .stat(filePath)
          .then((file) =>
            setWindows((prev) =>
              prev.map((w) => (w.id === id && w.filePath === filePath ? { ...w, fileId: file.id } : w)),
            ),
          )
          .catch(() => {})
      }
      return existingBefore?.id || newId
    },
    [closeOverlays, notifyFileReload, refreshApps],
  )

  const openSettings = useCallback(
    (page: SettingsPage = 'appearance') => {
      setSettingsLocation({ page, search: '' })
      launchApp('settings')
    },
    [launchApp],
  )

  useEffect(() => {
    const onOpenSettings = (e: Event) => {
      const page = (e as CustomEvent<{ page?: SettingsPage }>).detail?.page || 'account'
      openSettings(page)
    }
    window.addEventListener('wandesk:open-settings', onOpenSettings)
    return () => window.removeEventListener('wandesk:open-settings', onOpenSettings)
  }, [openSettings])

  const openFile = useCallback(
    (entry: FsEntry) => {
      const meta = appForFile(entry.path)
      launchApp(meta.id, entry.path, { fileId: entry.id })
    },
    [launchApp],
  )

  const openRecentFile = useCallback(
    (rf: RecentFile) => {
      const open = (entry: FsEntry) =>
        launchApp((appById(rf.app_id) || appForFile(entry.path)).id, entry.path, { fileId: entry.id })
      if (!navigator.onLine) {
        open(rf)
        return
      }
      void fsApi
        .byId(rf.id)
        .then(open)
        .catch((err) => showToastError(err.message))
    },
    [launchApp, showToastError],
  )

  const guardedWindows = useRef(new WeakMap<Window, CloseGuard>())
  const removeWindow = useCallback(
    (id: string) => {
      runnerRef.current.cancelWindow(iframeRefs.current.get(id)?.contentWindow)
      if (single?.window.id === id) {
        location.assign('/')
        return
      }
      iframeRefs.current.delete(id)
      setWindows((prev) => {
        const next = prev.filter((w) => w.id !== id)
        setFocusedId((cur) => {
          if (cur !== id) return cur
          const top = next.filter((w) => !w.minimized).sort((a, b) => b.z - a.z)[0]
          return top?.id ?? null
        })
        return next
      })
    },
    [single],
  )

  const closeWindow = useCallback(
    (id: string, reload = false) => {
      const frame = iframeRefs.current.get(id)?.contentWindow
      const guard = frame && guardedWindows.current.get(frame)
      if (frame && guard) {
        if (guard.pending) return 'requested'
        const appId = windowsRef.current.find((win) => win.id === id)?.appId
        if (!appId) return 'closed'
        // Keep the iframe alive until the app acknowledges a durable save.
        guard.pending = reload ? 'reload' : guard.background && !single ? 'background' : 'close'
        if (guard.pending === 'background') minimizeWindow(id)
        frame.postMessage(
          { __wandesk_close_request: true },
          appId.startsWith('u-') ? '*' : appOrigin(window.location.origin, appId),
        )
        return 'requested'
      }
      if (reload) {
        const frame = iframeRefs.current.get(id)
        if (frame) {
          runnerRef.current.cancelWindow(frame.contentWindow)
          frame.src = frame.src
        }
        return 'reloaded'
      }
      removeWindow(id)
      return 'closed'
    },
    [removeWindow, minimizeWindow, single],
  )

  const [aiActiveWins, setAiActiveWins] = useState<ReadonlySet<string>>(() => new Set())
  const aiActiveCountsRef = useRef<Map<string, number>>(new Map())
  const aiActiveTimersRef = useRef<Map<string, number>>(new Map())
  const handleAiWindowActivity = useCallback((winId: string, active: boolean) => {
    const counts = aiActiveCountsRef.current
    const timers = aiActiveTimersRef.current
    if (active) {
      const prevTimer = timers.get(winId)
      if (prevTimer) {
        window.clearTimeout(prevTimer)
        timers.delete(winId)
      }
      counts.set(winId, (counts.get(winId) || 0) + 1)
      setAiActiveWins((prev) => (prev.has(winId) ? prev : new Set(prev).add(winId)))
    } else {
      const next = Math.max(0, (counts.get(winId) || 0) - 1)
      if (next > 0) {
        counts.set(winId, next)
        return
      }
      counts.delete(winId)
      const timer = window.setTimeout(() => {
        timers.delete(winId)
        if ((counts.get(winId) || 0) > 0) return
        setAiActiveWins((prev) => {
          if (!prev.has(winId)) return prev
          const copy = new Set(prev)
          copy.delete(winId)
          return copy
        })
      }, 420)
      timers.set(winId, timer)
    }
  }, [])

  const [visionHudActive, setVisionHudActive] = useState(false)
  const [visionCursor, setVisionCursor] = useState<{ visible: boolean; x: number; y: number; tag: string }>({
    visible: false,
    x: 0,
    y: 0,
    tag: '',
  })
  const [visionRipples, setVisionRipples] = useState<Array<{ id: number; x: number; y: number }>>([])
  const visionCursorApi = useRef({
    moveTo: (x: number, y: number) => setVisionCursor((c) => ({ ...c, visible: true, x, y })),
    rippleAt: (x: number, y: number) => {
      setVisionCursor((c) => ({ ...c, visible: true, x, y }))
      const id = Date.now() + Math.random()
      setVisionRipples((prev) => [...prev, { id, x, y }])
      window.setTimeout(() => setVisionRipples((prev) => prev.filter((r) => r.id !== id)), 520)
    },
  })
  const handleVisionActive = useCallback((active: boolean) => {
    setVisionHudActive(active)
    if (!active) setVisionCursor((c) => ({ ...c, visible: false }))
  }, [])

  // DesktopRunner 实例（管理 desktop_app_run 的原地执行和 iframe 派发）
  const runnerRef = useRef<DesktopRunner>(
    new DesktopRunner({
      getInstalledApps: () => installedAppsRef.current,
      getWindows: () => windowsRef.current,
      openApp: (appId, fp, opts) => launchApp(appId, fp, opts),
      closeWindow: (winId) => closeWindow(winId),
      focusWindow: (winId) => focusWindow(winId),
      getIframe: (winId) => iframeRefs.current.get(winId) || null,
      onActivity: handleAiWindowActivity,
      onVisionCursor: visionCursorApi.current,
      onVisionActive: handleVisionActive,
    }),
  )
  runnerRef.current.updateHost({
    getInstalledApps: () => installedAppsRef.current,
    getWindows: () => windowsRef.current,
    openApp: (appId, fp, opts) => launchApp(appId, fp, opts),
    closeWindow: (winId) => closeWindow(winId),
    focusWindow: (winId) => focusWindow(winId),
    getIframe: (winId) => iframeRefs.current.get(winId) || null,
    onActivity: handleAiWindowActivity,
    onVisionCursor: visionCursorApi.current,
    onVisionActive: handleVisionActive,
  })

  const [connection] = useState(
    () =>
      new DesktopConnection(
        (req) => runnerRef.current.run(req),
        (sessionId, callId, runId) => {
          runnerRef.current.cancel(sessionId, callId, runId)
        },
      ),
  )
  const connectedUser = me?.user.id
  useEffect(() => {
    if (!connectedUser) return
    const unsubscribe = connection.subscribe({
      onMessage: (message) => {
        const event = message as {type?:string, app_id?:string} | null
        if (event?.type === 'app_updated') {
          for (const win of windowsRef.current) {
            if (win.appId !== event.app_id) continue
            const frame = iframeRefs.current.get(win.id)
            if (frame) frame.src = frame.src
          }
        }
      },
      onConnection: (connected) => { if (connected) refreshApps() },
    })
    connection.start()
    return () => {
      unsubscribe()
      connection.close()
    }
  }, [connectedUser, connection, refreshApps])

  useBridgeHost({
    iframeRefs,
    windowsRef,
    runnerRef,
    fileAccess,
    langRef,
    setFsPrompt,
    installedAppsRef,
    setMe,
    meRef,
    guardedWindows,
    removeWindow,
    focusWindow,
    setWindows,
    launchApp,
    setPicker,
  })

  const appUrlFor = (win: OpenWindow, meta: DesktopAppMeta) => {
    const base = meta.runtime === 'iframe' ? appOrigin(window.location.origin, meta.id) : window.location.origin
    const spreadsheetLocales: Partial<Record<Language, string>> = { 'zh-CN': 'zh-Hans', 'zh-TW': 'zh-Hant' }
    const iframeLang = meta.id === 'spreadsheet' ? (spreadsheetLocales[lang] ?? lang) : lang
    const q = new URLSearchParams({ wandesk_app: meta.id, lang: iframeLang })
    q.set("wandesk_signed_in", "1")
    if (win.filePath) q.set('wandesk_file', win.filePath)
    return `${base}/apps/${meta.id}/?${q.toString()}`
  }

  const windowTitle = (win: OpenWindow, meta: DesktopAppMeta) =>
    win.customTitle || (win.filePath ? win.filePath.split('/').pop() || appName(meta, lang) : appName(meta, lang))

  const sendHostAction = useCallback(
    (action: 'reload' | 'logout' | 'navigate', url?: string) => {
      closeOverlays()
      if (action === 'reload') {
        window.location.reload()
        return
      }
      if (action === 'logout') {
        if (onLogout) onLogout()
        else window.location.href = '/'
        return
      }
      if (action === 'navigate' && url && /^https:\/\//i.test(url)) {
        window.location.assign(url)
      }
    },
    [closeOverlays, onLogout],
  )

  useEffect(() => {
    if (workspaceReady && initialOrder?.id) {
      setSettingsLocation({ page: 'account', search: '' })
      launchApp('settings')
    }
  }, [workspaceReady, initialOrder, launchApp])

  const initialFile = useRef(new URL(location.href).searchParams.get('file'))
  useEffect(() => {
    if (!workspaceReady || !initialFile.current) return
    const id = initialFile.current
    initialFile.current = null
    void fsApi
      .byId(id)
      .then(openFile)
      .catch((err) => showToastError(err.message))
  }, [workspaceReady, openFile, showToastError])

  const installedAppMetas = useMemo(() => getAllApps().filter((a) => installedSet.has(a.id)), [installedSet])

  const recentDocs = useMemo(() => (me?.recent || []).filter((r) => isUserDocumentPath(r.path)), [me?.recent])

  const launcherApps = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return installedAppMetas
    return getAllApps()
      .filter((a) => {
        const n = appName(a, lang).toLowerCase()
        const s = appSub(a, lang).toLowerCase()
        return (
          a.id.toLowerCase().includes(q) ||
          n.includes(q) ||
          s.includes(q) ||
          a.name.zh.toLowerCase().includes(q) ||
          a.name.en.toLowerCase().includes(q)
        )
      })
      .slice(0, 8)
  }, [installedAppMetas, search, lang])

  const [searchFiles, setSearchFiles] = useState<FsEntry[]>([])
  useEffect(() => {
    let alive = true
    setSearchFiles([])
    if (!launcherOpen || !search.trim()) return
    const timer = window.setTimeout(() => {
      fsApi
        .search(search.trim())
        .then((page) => {
          if (alive) setSearchFiles(page.items.filter((entry) => !entry.is_dir).slice(0, 8))
        })
        .catch((err) => {
          if (alive) showToastError(err.message)
        })
    }, 180)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [launcherOpen, search, showToastError])

  const dockAppIds = useMemo(() => {
    const openIds = [...new Set(windows.map((w) => w.appId))]
    return [...PINNED_DOCK_IDS, ...openIds.filter((id) => !(PINNED_DOCK_IDS as readonly string[]).includes(id))]
  }, [windows])

  const activeWin = windows.find((w) => w.id === focusedId && !w.minimized) || null
  const hasVisibleWin = windows.some((w) => !w.minimized)

  const intl = intlLocaleFor(lang)
  const timeStr = clock.toLocaleTimeString(intl, { hour: '2-digit', minute: '2-digit', hour12: false })
  const dateStr = clock.toLocaleDateString(intl, { month: 'numeric', day: 'numeric' })
  const weekdayStr = clock.toLocaleDateString(intl, { weekday: 'short' })

  const userName = me?.user?.name || 'Wandesk'
  const userEmail = me?.user?.email || ''
  const userInitial = (userName[0] || 'W').toUpperCase()
  const platformBase = (me?.platform || window.location.origin).replace(/\/+$/, '')

  const mobileActiveTab =
    mobileSheet === 'wins' ? 'wins' : !hasVisibleWin ? 'home' : activeWin?.appId === 'assistant' ? 'ai' : ''

  const openAppOrPreview = useCallback(
    (appId: string, fp?: string, opts?: { background?: boolean; reload?: boolean }) => {
      if (fp && (appId === 'files' || shouldQuickPreview(fp))) {
        void fsApi
          .stat(fp)
          .then((entry) => {
            if (!entry.is_dir) {
              setQuickPreview(entry)
            } else {
              launchApp(appId, fp, opts)
            }
          })
          .catch(() => {
            launchApp(appId, fp, opts)
          })
        return
      }
      launchApp(appId, fp, opts)
    },
    [launchApp],
  )

  const handleOpenDeskMenu = useCallback(
    (target: DeskContextTarget) => {
      closeOverlays()
      setCtxTarget({ ...target, source: 'desktop' })
      if (isMobile) {
        setMobileSheet('desk-menu')
      } else {
        setCtxOpen(true)
      }
    },
    [closeOverlays, isMobile],
  )

  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  async function copyAppLink(appId: string) {
    closeOverlays()
    try {
      await navigator.clipboard.writeText(appEntryUrl(location.origin, appId))
      setCopied(true)
    } catch {
      showToastError(m.copyLinkFailed)
    }
  }

  function openAppInNewTab(appId: string, fileId?: string) {
    closeOverlays()
    window.open(appEntryUrl(location.origin, appId, fileId), '_blank', 'noopener,noreferrer')
  }

  const handleOpenDesktopFile = useCallback(
    (entry: FsEntry) => {
      if (entry.is_dir) {
        launchApp('files', entry.path, { reload: true })
        return
      }
      openAppOrPreview(editorAppForFile(entry.path)?.id || 'files', entry.path)
    },
    [launchApp, openAppOrPreview],
  )

  const handleCreateDesktopFolder = useCallback(
    async (rawName: string) => {
      const name = rawName.trim().replace(/[\\/]/g, '')
      if (!name) return
      try {
        await ensureDesktopDir()
        await fsApi.mkdir(`/Desktop/${name}`)
        setNewDesktopFolderOpen(false)
        refreshDesktopFiles()
      } catch (err) {
        showToastError((err as Error).message || t(lang, 'uiFailedToCreateFolder'))
      }
    },
    [ensureDesktopDir, lang, refreshDesktopFiles, showToastError],
  )

  const handleRenameDesktopEntryConfirm = useCallback(
    async (entry: FsEntry, rawName: string) => {
      const nextName = rawName.trim().replace(/[\\/]/g, '')
      if (!nextName || nextName === entry.name) {
        setRenameDesktopEntry(null)
        return
      }
      const parent = entry.path.replace(/\/[^/]+$/, '') || '/Desktop'
      try {
        await fsApi.rename(entry.path, `${parent}/${nextName}`)
        setRenameDesktopEntry(null)
        refreshDesktopFiles()
      } catch (err) {
        showToastError((err as Error).message || t(lang, 'uiRenameFailed'))
      }
    },
    [lang, refreshDesktopFiles, showToastError],
  )

  const handleDeleteDesktopEntryConfirm = useCallback(
    async (entry: FsEntry) => {
      try {
        await fsApi.del(entry.path, entry.is_dir)
        setDeleteDesktopEntry(null)
        refreshDesktopFiles()
      } catch (err) {
        showToastError((err as Error).message || t(lang, 'uiDeleteFailed'))
      }
    },
    [lang, refreshDesktopFiles, showToastError],
  )

  const handleMoveDesktopFileToFolder = useCallback(
    async (entry: FsEntry, folder: FsEntry) => {
      if (!folder.is_dir || entry.id === folder.id) return
      try {
        await fsApi.rename(entry.path, `${folder.path}/${entry.name}`)
        refreshDesktopFiles()
      } catch (err) {
        showToastError((err as Error).message || t(lang, 'uiRenameFailed'))
      }
    },
    [lang, refreshDesktopFiles, showToastError],
  )

  const handleUploadToDesktop = useCallback(
    async (fileList: File[], targetFolder?: FsEntry) => {
      if (!fileList.length) return
      const MAX_UPLOAD_BYTES = 50 * 1024 * 1024
      try {
        await ensureDesktopDir()
        const baseDir = targetFolder?.is_dir ? targetFolder.path : '/Desktop'
        const existingNames = new Set(
          (
            await fsApi
              .list(baseDir)
              .then((r) => r.items || [])
              .catch(() => [] as FsEntry[])
          ).map((item) => item.name.toLowerCase()),
        )
        for (const file of fileList) {
          if (file.size > MAX_UPLOAD_BYTES) {
            showToastError(`${file.name}: ${t(lang, 'uiUploadFailed')}`)
            continue
          }
          let name = file.name
          if (existingNames.has(name.toLowerCase())) {
            const { stem, ext } = splitExt(name)
            let i = 2
            while (existingNames.has(`${stem} (${i})${ext}`.toLowerCase())) i += 1
            name = `${stem} (${i})${ext}`
          }
          existingNames.add(name.toLowerCase())
          await fsApi.writeBytes(`${baseDir}/${name}`, file)
        }
        refreshDesktopFiles()
      } catch (err) {
        showToastError((err as Error).message || t(lang, 'uiUploadFailed'))
      }
    },
    [ensureDesktopDir, lang, refreshDesktopFiles, showToastError],
  )

  const renderContextMenuBody = () => {
    return (
      <ContextMenu
        {...{
          copyAppLink,
          openAppInNewTab,
          lang,
          ctxTarget,
          m,
          hiddenSet,
          launchApp,
          addToDesktop,
          closeOverlays,
          hideFromDesktop,
          setConfirmDeleteApp,
          onOpenDesktopFile: handleOpenDesktopFile,
          onNewDesktopFolder: () => setNewDesktopFolderOpen(true),
          onUploadDesktopFiles: () => desktopUploadInputRef.current?.click(),
          onRenameDesktopEntry: (entry) => setRenameDesktopEntry(entry),
          onDeleteDesktopEntry: (entry) => setDeleteDesktopEntry(entry),
          refreshDesktopFiles,
          isMobile,
          hasVisibleWin,
          peekedRef,
          refreshApps,
          handlePeekDesktop,
          setTheme,
          isDark,
          openSettings,
        }}
      />
    )
  }

  useEffect(() => {
    if (!single) return
    if (!windows.some((win) => win.id === single.window.id)) {
      location.reload()
      return
    }
    if (activeWin)
      document.title =
        (activeWin.customTitle || activeWin.filePath?.split('/').pop() || appName(activeWin.appId, lang)) + ' · Wandesk'
  }, [single, activeWin, windows, lang])

  if (!single && !restored) {
    return <BootScreen error={error} retryLabel={m.reloadDesktop} />
  }

  return (
    <div
      ref={onReady}
      className={`os-root ${single ? 'single-app' : ''} ${isMobile ? 'is-mobile' : 'is-desktop'} ${resolvedWall.isDarkWall ? 'dark-wall' : ''}`}
      data-theme={isDark ? 'dark' : 'light'}
      onClick={() => {
        setSelectedIcon(null)
        closeOverlays()
      }}
    >
      {error && <div className="os-toast-error">{error}</div>}
      {copied && (
        <div role="status" className="os-toast-copy">
          {m.asCopied}
        </div>
      )}
      {!single && (
        <>
          {activeWall.motion === 'cloud-sea' ? (
            <div id="wall" className="desktop-cloud-sea" aria-hidden="true">
              <svg
                viewBox="0 0 1600 1000"
                preserveAspectRatio="xMidYMid slice"
                dangerouslySetInnerHTML={{ __html: resolvedWall.art }}
              />
              <SeaCanvas settle paused={isWallpaperPaused} />
            </div>
          ) : activeWall.motion === 'singularity' ? (
            <SingularityWallpaper paused={isWallpaperPaused} fallbackArt={resolvedWall.art} />
          ) : activeWall.src ? (
            <img
              id="wall"
              src={activeWall.src}
              alt=""
              aria-hidden="true"
            />
          ) : (
            <svg
              id="wall"
              viewBox="0 0 1600 1000"
              preserveAspectRatio="xMidYMid slice"
              aria-hidden="true"
              dangerouslySetInnerHTML={{ __html: resolvedWall.art || '' }}
            />
          )}

          {/* 桌面图标流式画布：应用与 /Desktop 文件/文件夹统一一维流式排布 */}
          <DesktopIcons
            isMobile={isMobile}
            deskSize={deskSize}
            lang={lang}
            platformBase={platformBase}
            apps={desktopApps}
            files={desktopFiles}
            savedOrder={iconOrders[currentForm]}
            selectedIcon={selectedIcon}
            onSelectIcon={setSelectedIcon}
            onOpenApp={(appId) => launchApp(appId)}
            onOpenFile={handleOpenDesktopFile}
            onMoveFileToFolder={handleMoveDesktopFileToFolder}
            onDropExternalFiles={handleUploadToDesktop}
            onSaveLayout={(form, next) =>
              handleSaveOrder(form, next).catch(() => showToastError(m.deskLayoutSaveFailed))
            }
            onOpenMenu={handleOpenDeskMenu}
            onClearOverlays={closeOverlays}
          />
          <input
            ref={desktopUploadInputRef}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              const list = Array.from(e.target.files || [])
              e.target.value = ''
              if (list.length) void handleUploadToDesktop(list)
            }}
          />

          {/* 贴边分屏预览层（条件挂载：严禁常驻 DOM + 清空坐标，避免退场闪回左上角） */}
          {snapPreview && (
            <div
              id="snap"
              style={{ left: snapPreview.x, top: snapPreview.y, width: snapPreview.w, height: snapPreview.h }}
            />
          )}
        </>
      )}

      {/* 多窗口层 */}
      <div id="layer">
        {windows.map((win) => {
          const meta = appById(win.appId)
          if (!meta) return null
          const supportsAssistant =
            meta.runtime !== 'native' || meta.id === 'files'
          const isFocused = focusedId === win.id && !win.minimized
          const primary = single?.window.id === win.id
          const hidden = win.minimized || ((!!single || isMobile) && focusedId !== win.id)
          const style: React.CSSProperties =
            single || isMobile || win.maximized
              ? { zIndex: win.z }
              : { left: win.x, top: win.y, width: win.w, height: win.h, zIndex: win.z }

          return (
            <section
              key={win.id}
              data-app-id={win.appId}
              className={[
                'win',
                isFocused ? 'focus' : '',
                single || win.maximized ? 'max' : '',
                hidden ? 'min' : '',
                geoWinId === win.id ? 'geo' : '',
                win.aiOpen ? 'ai-open' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              style={style}
              onPointerDown={() => !isFocused && focusWindow(win.id)}
              onClick={(e) => e.stopPropagation()}
            >
              <header
                className="win-head"
                onPointerDown={(e) => startDrag(e, win)}
                onDoubleClick={() => !single && toggleMaximize(win.id)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  closeOverlays()
                  setCtxTarget({
                    kind: 'app',
                    appId: win.appId,
                    fileId: win.fileId,
                    source: 'title',
                    x: Math.min(e.clientX, innerWidth - 206),
                    y: Math.min(e.clientY, innerHeight - 96),
                  })
                  if (isMobile) setMobileSheet('desk-menu')
                  else setCtxOpen(true)
                }}
              >
                <div className="win-title">
                  <AppIcon id={meta.id} size={22} />
                  <b>{windowTitle(win, meta)}</b>
                  {win.filePath && <i>{appName(meta, lang)}</i>}
                </div>

                {supportsAssistant && (
                  <button
                    type="button"
                    className="win-ai-btn"
                    title={m.aiSidebarToggle}
                    aria-pressed={!!win.aiOpen}
                    onPointerDown={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation()
                      toggleWindowAi(win.id)
                    }}
                  >
                    <i className="ring" />
                    <span>{m.aiSidebar}</span>
                  </button>
                )}

                <div
                  className="win-ctl"
                  onPointerDown={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                >
                  {(meta.runtime === 'iframe' || meta.runtime === 'miniapp') && (
                    <button
                      type="button"
                      title={m.reload}
                      aria-label={m.reload}
                      onClick={() => {
                        closeWindow(win.id, true)
                      }}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="15"
                        height="15"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" />
                        <path d="M21 3v5h-5" />
                      </svg>
                    </button>
                  )}

                  {!single && !isMobile && (
                    <>
                      <button
                        type="button"
                        title={m.minimize}
                        aria-label={m.minimize}
                        onClick={() => minimizeWindow(win.id)}
                      >
                        <svg
                          viewBox="0 0 24 24"
                          width="15"
                          height="15"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                        >
                          <path d="M5 12h14" />
                        </svg>
                      </button>

                      <button
                        type="button"
                        title={win.maximized ? m.restore : m.maximize}
                        aria-label={win.maximized ? m.restore : m.maximize}
                        onClick={() => toggleMaximize(win.id)}
                        onMouseEnter={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect()
                          clearTimeout(layoutTimerRef.current)
                          layoutTimerRef.current = window.setTimeout(() => {
                            setLayoutMenu({
                              winId: win.id,
                              x: Math.max(8, Math.min(window.innerWidth - 236, rect.right - 200)),
                              y: rect.bottom + 6,
                            })
                          }, 360)
                        }}
                        onMouseLeave={() => {
                          clearTimeout(layoutTimerRef.current)
                          layoutTimerRef.current = window.setTimeout(() => setLayoutMenu(null), 260)
                        }}
                      >
                        <svg
                          viewBox="0 0 24 24"
                          width="14"
                          height="14"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.9"
                        >
                          <rect x="4.5" y="4.5" width="15" height="15" rx="2.5" />
                        </svg>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    className={primary ? 'back-desktop' : 'x'}
                    title={primary ? m.backToDesktop : m.close}
                    aria-label={primary ? m.backToDesktop : m.close}
                    onClick={() => closeWindow(win.id)}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="15"
                      height="15"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    >
                      {primary ? <path d="M3 4h18v13H3zM12 17v4M8 21h8" /> : <path d="M6 6l12 12M18 6L6 18" />}
                    </svg>
                  </button>
                </div>
              </header>

              <div className="win-body">
                <div className={`win-stage ${aiActiveWins.has(win.id) ? 'ai-active' : ''}`}>
                  <div className="ai-stage-glow" aria-hidden="true">
                    <div className="ai-stage-glow-blur" />
                  </div>
                  {interacting && <div className="win-drag-shield" />}
                  {isMobile && win.aiOpen && <div className="win-stage-scrim" onClick={() => toggleWindowAi(win.id)} />}
                  <AppHost
                    app={meta}
                    win={win}
                    ctx={{
                      lang,
                      setLang,
                      m,
                      me,
                      theme,
                      setTheme,
                      isDark,
                      wallpaper,
                      setWallpaper,
                      installedApps,
                      onInstalledChange: (next) => {
                        setInstalledApps(next)
                        const nextSet = new Set(next)
                        setWindows((prev) => prev.filter((w) => nextSet.has(w.appId)))
                        refreshApps()
                      },
                      openAssistant: (target) => {
                        setAssistantTarget({ windowId: win.id, ...target })
                        if (!win.aiOpen) toggleWindowAi(win.id)
                      },
                      onOpenFile: openFile,
                      onOpenApp: openAppOrPreview,
                      connection,
                      onAppsChanged: refreshApps,
                      onFileWritten: notifyFileReload,
                      settingsLocation,
                      setSettingsLocation,
                      hiddenApps: hiddenSet,
                      onShowIcon: (id, visible) => (visible ? addToDesktop(id) : hideFromDesktop(id)),
                      initialOrder: workspaceReady ? initialOrder : null,
                      onClearInitialOrder: () => {
                        const url = new URL(window.location.href)
                        url.searchParams.delete('order')
                        url.searchParams.delete('cancelled')
                        history.replaceState(history.state, '', url)
                        setInitialOrder(null)
                      },
                      onResetLayout: resetLayout,
                      onHostAction: sendHostAction,
                      appUrlFor,
                      windowTitle,
                      registerIframe: (winId, el) => {
                        if (el) iframeRefs.current.set(winId, el)
                        else iframeRefs.current.delete(winId)
                      },
                    }}
                  />
                </div>

                {supportsAssistant && win.aiMounted && (
                  <>
                    {isMobile && win.aiOpen && (
                      <div className="win-stage-scrim" onClick={() => toggleWindowAi(win.id)} aria-hidden="true" />
                    )}
                    {win.aiOpen && !isMobile && (
                      <div
                        className="win-ai-resizer"
                        role="separator"
                        aria-orientation="vertical"
                        onPointerDown={(e) => startResizeAi(e, win)}
                      />
                    )}
                    <aside
                      className="win-ai"
                      style={
                        !isMobile
                          ? { width: win.aiOpen ? win.aiWidth || 340 : 0, borderLeftWidth: win.aiOpen ? 1 : 0 }
                          : undefined
                      }
                      hidden={!isMobile && !win.aiOpen}
                    >
                      <Suspense fallback={null}><AssistantApp
                        windowId={win.id}
                        lang={lang}
                        target={assistantTarget?.windowId === win.id ? assistantTarget : undefined}
                        compact
                        windowContext={{
                          appId: meta.id,
                          appName: appName(meta, lang),
                          filePath: win.filePath,
                        }}
                        onCloseSidebar={() => toggleWindowAi(win.id)}
                        onOpenApp={openAppOrPreview}
                        connection={connection}
                        onAppsChanged={refreshApps}
                        onFileWritten={notifyFileReload}
                      /></Suspense>
                    </aside>
                  </>
                )}
              </div>

              {!single && !isMobile && !win.maximized && (
                <>
                  {(['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const).map((dir) => (
                    <div
                      key={dir}
                      className={`rz rz-${dir}`}
                      onPointerDown={(e) => startResize(e, win, dir)}
                      aria-hidden="true"
                    />
                  ))}
                </>
              )}
            </section>
          )
        })}
      </div>

      {!single && (
        <>
          {/* 悬停最大化按钮弹出的分屏布局器（条件挂载，杜绝关闭时失坐标闪回左上角） */}
          {layoutMenu && (
            <div
              id="layouts"
              style={{ left: layoutMenu.x, top: layoutMenu.y }}
              onMouseEnter={() => clearTimeout(layoutTimerRef.current)}
              onMouseLeave={() => setLayoutMenu(null)}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="lg">
                <button type="button" onClick={() => applySnapLayout(layoutMenu.winId, 0, 0, 0.5, 1)} />
                <button type="button" onClick={() => applySnapLayout(layoutMenu.winId, 0.5, 0, 0.5, 1)} />
              </div>
              <div className="lg">
                <button
                  type="button"
                  style={{ flex: 1.8 }}
                  onClick={() => applySnapLayout(layoutMenu.winId, 0, 0, 0.64, 1)}
                />
                <button type="button" onClick={() => applySnapLayout(layoutMenu.winId, 0.64, 0, 0.36, 1)} />
              </div>
              <div className="lg q">
                <button type="button" onClick={() => applySnapLayout(layoutMenu.winId, 0, 0, 0.5, 0.5)} />
                <button type="button" onClick={() => applySnapLayout(layoutMenu.winId, 0.5, 0, 0.5, 0.5)} />
                <button type="button" onClick={() => applySnapLayout(layoutMenu.winId, 0, 0.5, 0.5, 0.5)} />
                <button
                  type="button"
                  onClick={() => applySnapLayout(layoutMenu.winId, 0.5, 0.5, 0.5, 0.5)}
                />
              </div>
            </div>
          )}

          <Taskbar
            {...{
              launcherOpen,
              m,
              setCtxOpen,
              setLauncherOpen,
              setSearch,
              launcherInputRef,
              dockAppIds,
              windows,
              activeWin,
              lang,
              platformBase,
              launchApp,
              minimizeWindow,
              focusWindow,
              timeStr,
              dateStr,
              weekdayStr,
              mobileActiveTab,
              closeOverlays,
              minAll,
              setMobileSheet,
              visionOpen,
              visionRunning,
              onToggleVision: () => {
                setCtxOpen(false)
                setLauncherOpen(false)
                setVisionOpen((v) => !v)
              },
            }}
          />

          <div
            className={`vision-desk-glow ${visionHudActive || visionRunning ? 'active' : ''}`}
            data-vision-hud="1"
            aria-hidden="true"
          >
            <div className="vision-desk-glow-blur" />
          </div>

          {visionCursor.visible && (
            <div
              className="vcur"
              data-vision-hud="1"
              style={{ transform: `translate(${visionCursor.x}px, ${visionCursor.y}px)` }}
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
              <span className="vtag">{visionCursor.tag}</span>
            </div>
          )}

          {visionRipples.map((r) => (
            <span key={r.id} className="vision-ripple" data-vision-hud="1" style={{ left: r.x, top: r.y }} />
          ))}

          <VisionOperator
            open={visionOpen}
            onClose={() => setVisionOpen(false)}
            onRunningChange={setVisionRunning}
            onOpenSettings={() => openSettings('account')}
            connection={connection}
            lang={lang}
          />


          {/* 开始菜单 / 移动端搜索页 */}
          <div id="launcher" className={`pop ${launcherOpen ? 'on' : ''}`} onClick={(e) => e.stopPropagation()}>
            <label className="l-search">
              <svg
                viewBox="0 0 24 24"
                width="19"
                height="19"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.5-3.5" />
              </svg>
              <input
                ref={launcherInputRef}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={m.searchPlaceholder}
                enterKeyHint="search"
              />
              <kbd>⌘K</kbd>
            </label>

            <div className="l-body">
              {!search.trim() ? (
                <>
                  <div className="l-grid">
                    {launcherApps.map((app) => (
                      <button
                        key={app.id}
                        type="button"
                        className="pa"
                        onMouseEnter={() => scheduleAppPrefetch(app.id, platformBase)}
                        onMouseLeave={() => cancelAppPrefetch(app.id)}
                        onPointerDown={() => isMobile && prefetchAppNow(app.id, platformBase)}
                        onClick={() => launchApp(app.id)}
                        onContextMenu={(e) => {
                          if (isMobile) return
                          e.preventDefault()
                          e.stopPropagation()
                          setCtxTarget({
                            x: Math.min(e.clientX, window.innerWidth - 204),
                            y: Math.min(e.clientY, window.innerHeight - 180),
                            kind: 'app',
                            appId: app.id,
                            source: 'launcher',
                          })
                          setCtxOpen(true)
                        }}
                      >
                        <AppIcon id={app.id} size={50} />
                        <span>{appName(app, lang)}</span>
                      </button>
                    ))}
                  </div>

                  {recentDocs.length > 0 && (
                    <>
                      <h6>{m.recentFiles}</h6>
                      <div className="l-recent">
                        {recentDocs.slice(0, 4).map((rf) => {
                          const app = appById(rf.app_id) || appForFile(rf.path)
                          return (
                            <button key={rf.id} type="button" className="res" onClick={() => openRecentFile(rf)}>
                              <FileIcon path={rf.path} size={32} />
                              <b>{rf.name}</b>
                              <small>{appName(app, lang)}</small>
                            </button>
                          )
                        })}
                      </div>
                    </>
                  )}
                </>
              ) : (
                <>
                  {launcherApps.map((a) => {
                    const isInst = installedSet.has(a.id)
                    return (
                      <button
                        key={a.id}
                        type="button"
                        className="res"
                        onClick={() => launchApp(isInst ? a.id : 'store')}
                      >
                        <AppIcon id={a.id} size={34} />
                        <b>{appName(a, lang)}</b>
                        <small>{isInst ? appSub(a, lang) : m.openStore}</small>
                      </button>
                    )
                  })}
                  {searchFiles.map((rf) => {
                    return (
                      <button key={rf.id} type="button" className="res" onClick={() => openFile(rf)}>
                        <FileIcon path={rf.path} isDir={rf.is_dir} size={34} />
                        <b>{rf.name}</b>
                        <small>{rf.path}</small>
                      </button>
                    )
                  })}
                  <button type="button" className="res" onClick={() => launchApp('assistant')}>
                    <AppIcon id="assistant" size={34} />
                    <b>{search.trim()}</b>
                    <small>{appName('assistant', lang)}</small>
                  </button>
                </>
              )}
            </div>

            <div className="l-foot">
              <button type="button" className="l-user" onClick={() => openSettings('account')}>
                <span className="avatar">{userInitial}</span>
                <div>
                  <b>{userName}</b>
                  <small>{userEmail}</small>
                </div>
              </button>
              <span className="sp" />
              <button type="button" onClick={() => launchApp('store')}>
                {appName('store', lang)}
              </button>
              <button type="button" onClick={() => openSettings('account')}>
                {appName('settings', lang)}
              </button>
            </div>
          </div>
        </>
      )}
      {/* 跨域应用内的点击不会冒泡到宿主。 */}
      {ctxOpen && !isMobile && (
        <div
          className="context-dismiss"
          onPointerDown={closeOverlays}
          onContextMenu={(event) => {
            event.preventDefault()
            closeOverlays()
          }}
        />
      )}
      <div
        id="ctx"
        className={`pop ${ctxOpen ? 'on' : ''}`}
        style={{ left: ctxTarget.x, top: ctxTarget.y }}
        onClick={(e) => e.stopPropagation()}
      >
        {ctxOpen && renderContextMenuBody()}
      </div>

      {/* 移动端底部抽屉遮罩 & 窗口列表 / 桌面菜单 */}
      <div id="scrim" className={mobileSheet ? 'on' : ''} onClick={closeOverlays} />

      {!single && (
        <div id="s-wins" className={`sheet ${mobileSheet === 'wins' ? 'on' : ''}`} onClick={(e) => e.stopPropagation()}>
          <h5>{m.tasks}</h5>
          {windows.length === 0 ? (
            <div className="none">{m.noOpenTasks}</div>
          ) : (
            windows.map((w) => {
              const meta = appById(w.appId)
              if (!meta) return null
              return (
                <div key={w.id} className="tr" onClick={() => focusWindow(w.id)}>
                  <AppIcon id={w.appId} size={40} />
                  <div>
                    <b>{windowTitle(w, meta)}</b>
                    <small>{appName(meta, lang)}</small>
                  </div>
                  <button
                    type="button"
                    className="ico"
                    aria-label={m.close}
                    onClick={(e) => {
                      e.stopPropagation()
                      closeWindow(w.id)
                    }}
                  >
                    ✕
                  </button>
                </div>
              )
            })
          )}
          {recentDocs.length > 0 && (
            <>
              <h5>{m.recentFiles}</h5>
              {recentDocs.slice(0, 4).map((file) => (
                <button key={file.id} type="button" className="tr" onClick={() => openRecentFile(file)}>
                  <AppIcon id={file.app_id} size={32} />
                  <span>
                    <b>{file.name}</b>
                    <small>{file.path}</small>
                  </span>
                </button>
              ))}
            </>
          )}
        </div>
      )}

      <div
        id="s-desk-menu"
        className={`sheet ${mobileSheet === 'desk-menu' ? 'on' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        {mobileSheet === 'desk-menu' && renderContextMenuBody()}
      </div>

      {/* 删除应用确认 */}
      <ConfirmDialog
        open={!!confirmDeleteApp}
        title={confirmDeleteApp ? t(lang, 'uiPermanentlyDelete', { v0: appName(confirmDeleteApp, lang) }) : ''}
        message={
          confirmDeleteApp?.runtime === 'miniapp'
            ? t(lang, 'uiDeletesTheAppPublishedCodeAndPrivateData')
            : t(lang, 'uiThisPermanentlyDeletesTheAppAndItsPrivate')
        }
        confirmLabel={t(lang, 'uiDelete2')}
        cancelLabel={t(lang, 'uiCancel')}
        danger
        onConfirm={() => {
          if (!confirmDeleteApp) return
          const targetId = confirmDeleteApp.id
          void storeApi
            .uninstall(targetId)
            .then((res) => {
              setInstalledApps(res.installed_apps)
              const nextSet = new Set(res.installed_apps)
              setWindows((prev) => prev.filter((w) => nextSet.has(w.appId)))
              refreshApps()
            })
            .catch((err) => showToastError((err as Error).message))
        }}
        onClose={() => setConfirmDeleteApp(null)}
      />

      {offline && (
        <div role="status" className="fixed bottom-16 left-4 z-50 rounded bg-slate-900 px-3 py-2 text-sm text-white">
          {t(lang, 'uiOfflineChangesAreSavedOnThisDevice')}
        </div>
      )}

      {/* 打开/保存文件模态框 */}
      {picker && (
        <div
          className="picker-backdrop"
          onClick={() => {
            picker.resolve(null)
            setPicker(null)
          }}
        >
          <div className="picker-modal" onClick={(e) => e.stopPropagation()}>
            <div className="picker-header">
              <strong>{picker.mode === 'open' ? m.chooseFile : m.saveFileAs}</strong>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  picker.resolve(null)
                  setPicker(null)
                }}
              >
                {m.close}
              </button>
            </div>
            <Suspense fallback={null}><FileManager
              lang={lang}
              m={m}
              mode={picker.mode}
              suggestedName={picker.suggestedName}
              acceptExts={picker.accept}
              multiple={picker.multiple}
              directory={picker.directory}
              onPickMany={(entries) => {
                picker.resolve(entries)
                setPicker(null)
              }}
              onPickFile={(entry) => {
                picker.resolve(entry)
                setPicker(null)
              }}
              onSaveFile={async (targetPath, baseRevision) => {
                const entry = await fsApi.writeBytes(targetPath, picker.bytes || new Uint8Array(0), { baseRevision })
                picker.resolve(entry)
                setPicker(null)
              }}
              onCancel={() => {
                picker.resolve(null)
                setPicker(null)
              }}
            /></Suspense>
          </div>
        </div>
      )}
      {quickPreview && (
        <FilePreviewModal
          entry={quickPreview}
          lang={lang}
          onClose={() => setQuickPreview(null)}
          onOpenInApp={(appId, fp) => {
            setQuickPreview(null)
            launchApp(appId, fp)
          }}
        />
      )}
      <PromptDialog
        open={newDesktopFolderOpen}
        title={m.newFolder}
        initialValue=""
        placeholder={t(lang, 'uiFolderName')}
        confirmLabel={t(lang, 'uiCreate')}
        cancelLabel={m.cancel}
        validate={(v) => (!v ? ' ' : v.includes('/') ? t(lang, 'uiCannotContain') : '')}
        onConfirm={(name) => void handleCreateDesktopFolder(name)}
        onClose={() => setNewDesktopFolderOpen(false)}
      />
      <PromptDialog
        open={!!renameDesktopEntry}
        title={m.rename}
        initialValue={renameDesktopEntry?.name || ''}
        selectStem={!!renameDesktopEntry && !renameDesktopEntry.is_dir}
        confirmLabel={t(lang, 'uiRename')}
        cancelLabel={m.cancel}
        onConfirm={(next) => renameDesktopEntry && void handleRenameDesktopEntryConfirm(renameDesktopEntry, next)}
        onClose={() => setRenameDesktopEntry(null)}
      />
      <ConfirmDialog
        open={!!deleteDesktopEntry}
        title={deleteDesktopEntry ? t(lang, 'uiDelete4', { v0: deleteDesktopEntry.name }) : ''}
        message={t(lang, 'uiMoveToTrashConfirm')}
        confirmLabel={t(lang, 'uiDelete')}
        cancelLabel={m.cancel}
        danger
        onConfirm={() => deleteDesktopEntry && void handleDeleteDesktopEntryConfirm(deleteDesktopEntry)}
        onClose={() => setDeleteDesktopEntry(null)}
      />
      <ConfirmDialog
        open={!!fsPrompt}
        title={t(lang, 'uiFileAccessRequest')}
        message={fsPrompt?.message || ''}
        confirmLabel={t(lang, 'uiAllow')}
        cancelLabel={m.cancel}
        onConfirm={() => {
          fsPrompt?.resolve(true)
          setFsPrompt(null)
        }}
        onClose={() => {
          fsPrompt?.resolve(false)
          setFsPrompt(null)
        }}
      />
    </div>
  )
}
