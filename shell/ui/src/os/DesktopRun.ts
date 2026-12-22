// 桌面操作由结构化命令调度，编辑器代码仅在对应应用的 iframe 中运行。
import type { DesktopRunRequest, DesktopRunResult, OpenWindow } from '../lib/types'
import { appOrigin } from '@wandesk/shared/apps/origin'
import type { VisionAction } from '@wandesk/shared/vision'
import type { CursorFeedback } from './vision/executeAction'
import { runDesktopVisionActions, runDesktopVisionScreenshot } from './vision/visionRunner'

export interface DesktopRunHost {
  getInstalledApps: () => string[]
  getWindows: () => OpenWindow[]
  openApp: (appId: string, filePath?: string, opts?: { background?: boolean }) => string | undefined
  closeWindow: (winId: string) => string
  focusWindow: (winId: string) => void
  getIframe: (winId: string) => HTMLIFrameElement | null
  onActivity?: (winId: string, active: boolean) => void
  onVisionCursor?: CursorFeedback
  onVisionActive?: (active: boolean) => void
}

interface PendingRun {
  sessionId: string
  task?: string
  targetWin: Window | null
  timer: number
  resolve: (res: DesktopRunResult) => void
}

function executionId(sessionId: string, runId: string, callId: string) {
  return [sessionId, runId, callId].join(':')
}

export class DesktopRunner {
  private host: DesktopRunHost
  private readyWindows = new WeakSet<Window>()
  private readyWaiters = new Map<
    string,
    Array<{ callId: string; targetFrame?: () => HTMLIFrameElement | null; onReady: (win: Window) => void; onCancel: () => void }>
  >()
  private pendingRuns = new Map<string, PendingRun>()
  private desktopAborts = new Map<string, AbortController>()
  private cancelledCalls = new Set<string>()

  constructor(host: DesktopRunHost) {
    this.host = host
  }

  updateHost(host: DesktopRunHost) {
    this.host = host
  }

  markAppReady(appId: string, win: Window) {
    this.readyWindows.add(win)
    const waiters = this.readyWaiters.get(appId)
    if (waiters?.length) {
      const remaining: typeof waiters = []
      for (const w of waiters) {
        const expected = w.targetFrame?.()?.contentWindow
        if (expected === win) {
          w.onReady(win)
        } else {
          remaining.push(w)
        }
      }
      if (remaining.length) this.readyWaiters.set(appId, remaining)
      else this.readyWaiters.delete(appId)
    }
  }

  clearWindowReady(win: Window | null | undefined) {
    if (win) {
      this.readyWindows.delete(win)
    }
  }

  handleRunResult(
    msg: {
      call_id: string
      session_id: string
      ok?: boolean
      result?: unknown
      error?: { name?: string; message?: string; line?: number; stack?: string } | string
      logs?: string[]
      ms?: number
    },
    sourceWin?: Window | null,
  ): boolean {
    const pending = this.pendingRuns.get(msg.call_id)
    if (!pending || pending.sessionId !== msg.session_id) return false
    if (pending.targetWin && sourceWin && pending.targetWin !== sourceWin) return false
    clearTimeout(pending.timer)
    this.pendingRuns.delete(msg.call_id)
    this.cancelledCalls.delete(msg.call_id)
    const result: DesktopRunResult = msg.ok
      ? {
          ok: true,
          result: msg.result ?? null,
          logs: Array.isArray(msg.logs) ? msg.logs : [],
          ms: Number(msg.ms) || 0,
        }
      : {
          ok: false,
          error:
            msg.error && typeof msg.error === 'object'
              ? {
                  name: String(msg.error.name || 'Error'),
                  message: String(msg.error.message || 'Execution failed'),
                  ...(typeof msg.error.line === 'number' ? { line: msg.error.line } : {}),
                  ...(typeof msg.error.stack === 'string' ? { stack: msg.error.stack } : {}),
                }
              : { name: 'Error', message: String(msg.error || 'Execution failed') },
          logs: Array.isArray(msg.logs) ? msg.logs : [],
          ms: Number(msg.ms) || 0,
        }
    pending.resolve(result)
    return true
  }

  fileOperation(frame:Window, execution?: {call_id:string;session_id:string;step:number}) {
    if (!execution) return
    const run=this.pendingRuns.get(execution.call_id)
    if (run?.targetWin!==frame || run.sessionId!==execution.session_id || !run.task || !Number.isSafeInteger(execution.step) || execution.step<1)
      throw new Error('Editor operation is no longer active')
    return {task:run.task,operationId:[run.task,execution.call_id,execution.step].join('.')}
  }

  cancel(sessionId: string, id: string, runId: string) {
    const callId = executionId(sessionId, runId, id)
    for (const waiters of this.readyWaiters.values()) {
      const waiter = waiters.find(w => w.callId === callId)
      if (waiter) return waiter.onCancel()
    }
    if (this.pendingRuns.has(callId)) this.cancelPending(callId)
    else this.cancelledCalls.add(callId)
  }

  cancelWindow(win: Window | null | undefined) {
    if (!win) return
    this.clearWindowReady(win)
    for (const waiters of this.readyWaiters.values()) {
      for (const waiter of waiters) {
        if (waiter.targetFrame?.()?.contentWindow === win) waiter.onCancel()
      }
    }
    for (const [id, pending] of this.pendingRuns) {
      if (pending.targetWin === win) this.cancelPending(id)
    }
  }

  private cancelPending(callId: string) {
    const abort = this.desktopAborts.get(callId)
    if (abort) {
      this.desktopAborts.delete(callId)
      abort.abort()
    }
    const pending = this.pendingRuns.get(callId)
    if (pending) {
      clearTimeout(pending.timer)
      this.pendingRuns.delete(callId)
      if (pending.targetWin) {
        try {
          pending.targetWin.postMessage({ __wandesk_run_cancel: true, call_id: callId, session_id: pending.sessionId }, '*')
        } catch {}
      }
      pending.resolve({
        ok: false,
        error: { name: 'AbortError', message: 'Execution cancelled' },
        logs: [],
        ms: 0,
      })
      return
    }
  }

  private desktopAction(action: string | undefined, args: Record<string, unknown> = {}, sourceWindowId?: string) {
    const host = this.host
    switch (action) {
      case 'approveBash':return window.confirm('Run Bash on this computer?\n\n'+String(args.command))
      case 'apps': return host.getInstalledApps()
      case 'windows': return host.getWindows()
      case 'open': {
        const id = String(args.app_id)
        if (!host.getInstalledApps().includes(id)) throw new Error('App is not installed')
        const path = typeof args.path === 'string' ? args.path : undefined
        if (sourceWindowId) {
          const sourceWin = host.getWindows().find((w) => w.id === sourceWindowId && w.appId === id)
          if (sourceWin && (!path || !sourceWin.filePath || sourceWin.filePath === path)) {
            return sourceWin.id
          }
        }
        return host.openApp(id, path, { background: true })
      }
      case 'focus':
      case 'close': {
        const win = host.getWindows().find(w => w.id === args.window_id)
        if (!win) throw new Error('Window not found')
        if (action === 'focus') host.focusWindow(win.id)
        else return {window_id:win.id, status:host.closeWindow(win.id)}
        return win.id
      }
      default: throw new Error('Unknown desktop action')
    }
  }

  private findTargetWindow(appId: string, filePath?: string, sourceWindowId?: string): OpenWindow | undefined {
    const wins = this.host.getWindows().filter((w) => w.appId === appId)
    if (sourceWindowId) {
      const sourceWin = wins.find((w) => w.id === sourceWindowId)
      if (sourceWin && (!filePath || !sourceWin.filePath || sourceWin.filePath === filePath)) {
        return sourceWin
      }
    }
    return filePath ? wins.find((w) => w.filePath === filePath) : [...wins].sort((a, b) => b.z - a.z)[0]
  }

  private findTargetFrame(appId: string, filePath?: string, sourceWindowId?: string): HTMLIFrameElement | null {
    const matched = this.findTargetWindow(appId, filePath, sourceWindowId)
    return matched ? this.host.getIframe(matched.id) : null
  }

  private waitForReady(
    appId: string,
    filePath: string | undefined,
    callId: string,
    sourceWindowId?: string,
  ): Promise<Window> {
    if (this.cancelledCalls.has(callId)) {
      return Promise.reject(Object.assign(new Error('Execution cancelled'), { name: 'AbortError' }))
    }
    const currentFrame = this.findTargetFrame(appId, filePath, sourceWindowId)
    if (currentFrame?.contentWindow && this.readyWindows.has(currentFrame.contentWindow)) {
      return Promise.resolve(currentFrame.contentWindow)
    }
    return new Promise((resolve, reject) => {
      const removeWaiter = () => {
        const list = this.readyWaiters.get(appId) || []
        const next = list.filter((w) => w !== waiter)
        if (next.length) this.readyWaiters.set(appId, next)
        else this.readyWaiters.delete(appId)
      }
      const timer = window.setTimeout(() => {
        removeWaiter()
        reject(new Error(`App '${appId}' did not become ready within 18s`))
      }, 18_000)
      const waiter = {
        callId,
        targetFrame: () => currentFrame ?? this.findTargetFrame(appId, filePath, sourceWindowId),
        onReady: (win: Window) => {
          clearTimeout(timer)
          removeWaiter()
          resolve(win)
        },
        onCancel: () => {
          clearTimeout(timer)
          removeWaiter()
          reject(Object.assign(new Error('Execution cancelled'), { name: 'AbortError' }))
        },
      }
      const list = this.readyWaiters.get(appId) || []
      list.push(waiter)
      this.readyWaiters.set(appId, list)
      if (currentFrame?.contentWindow) {
        try {
          currentFrame.contentWindow.postMessage({ __wandesk_app_ping: true }, '*')
        } catch {}
      }
    })
  }

  async run(req: DesktopRunRequest): Promise<DesktopRunResult> {
    const { session_id, app_id, code, args, file_path, source_window_id } = req
    const call_id = executionId(session_id, req.task, req.call_id)
    const timeout = Math.min(600_000, Math.max(1000, Number(req.timeout_ms) || 60_000))
    if (this.cancelledCalls.has(call_id)) {
      this.cancelledCalls.delete(call_id)
      return {
        ok: false,
        error: { name: 'AbortError', message: 'Execution cancelled' },
        logs: [],
        ms: 0,
      }
    }

    if (app_id === 'desktop') {
      const started = Date.now()
      if (req.action === 'vision_screenshot' || req.action === 'vision_actions') {
        const controller = new AbortController()
        this.desktopAborts.set(call_id, controller)
        this.host.onVisionActive?.(true)
        try {
          const result =
            req.action === 'vision_screenshot'
              ? await runDesktopVisionScreenshot(controller.signal)
              : await runDesktopVisionActions(
                  Array.isArray(args?.actions) ? (args.actions as VisionAction[]) : [],
                  controller.signal,
                  this.host.onVisionCursor,
                )
          return { ok: true, result, logs: [], ms: Date.now() - started }
        } catch (err) {
          return {
            ok: false,
            error: {
              name: String((err as Error)?.name || 'Error'),
              message: String((err as Error)?.message || err),
            },
            logs: [],
            ms: Date.now() - started,
          }
        } finally {
          this.desktopAborts.delete(call_id)
          this.host.onVisionActive?.(false)
        }
      }
      try {
        return {ok:true, result:this.desktopAction(req.action, args, source_window_id), logs:[], ms:Date.now()-started}
      } catch (err) {
        return {
          ok: false,
          error: {
            name: String((err as Error)?.name || 'Error'),
            message: String((err as Error)?.message || err),
          },
          logs: [],
          ms: Date.now() - started,
        }
      }
    }

    let targetWinId = this.findTargetWindow(app_id, file_path, source_window_id)?.id
    if (!targetWinId || !this.host.getIframe(targetWinId)) {
      targetWinId = this.host.openApp(app_id, file_path, { background: true }) || targetWinId
    }

    if (targetWinId) this.host.onActivity?.(targetWinId, true)
    const started = Date.now()
    try {
      const targetWin = await this.waitForReady(app_id, file_path, call_id, source_window_id)
      if (!this.readyWindows.has(targetWin) || this.cancelledCalls.has(call_id)) {
        this.cancelledCalls.delete(call_id)
        return {
          ok: false,
          error: { name: 'AbortError', message: 'Execution cancelled' },
          logs: [],
          ms: Date.now() - started,
        }
      }
      const res = await new Promise<DesktopRunResult>((resolve) => {
        const shellTimeout = timeout + 5_000
        const timer = window.setTimeout(() => {
          this.pendingRuns.delete(call_id)
          try {
            targetWin.postMessage({ __wandesk_run_cancel: true, call_id, session_id }, '*')
          } catch {}
          resolve({
            ok: false,
            error: {
              name: 'TimeoutError',
              message: `App '${app_id}' timed out after ${timeout}ms`,
            },
            logs: [],
            ms: Date.now() - started,
          })
        }, shellTimeout)
        this.pendingRuns.set(call_id, {
          sessionId: session_id,
          task:req.task,
          targetWin,
          timer,
          resolve,
        })
        targetWin.postMessage(
          {
            __wandesk_run: true,
            action:req.action,
            call_id,
            session_id,
            code,
            args: args || {},
            timeout,
          },
          app_id.startsWith('u-') ? '*' : appOrigin(window.location.origin,app_id),
        )
      })
      return res
    } catch (err) {
      this.cancelledCalls.delete(call_id)
      return {
        ok: false,
        error: {
          name: String((err as Error)?.name || 'Error'),
          message: String((err as Error)?.message || err),
        },
        logs: [],
        ms: Date.now() - started,
      }
    } finally {
      if (targetWinId) this.host.onActivity?.(targetWinId, false)
    }
  }
}
