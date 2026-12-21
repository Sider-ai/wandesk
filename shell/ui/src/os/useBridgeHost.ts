import { t } from '../lib/i18n'
export interface PickerRequest {
  mode: 'open' | 'save'
  suggestedName?: string
  accept?: string[]
  multiple?: boolean
  directory?: boolean
  bytes?: Uint8Array
  resolve: (result: FsEntry | FsEntry[] | null) => void
}

import { useEffect } from 'react'
import { api, aiApi, appFetch, fsApi, kvApi, recordRecent } from '../lib/api'
import { appById, appName, getAllApps, isUserDocumentPath } from '../apps/catalog'
import { type Language } from '../lib/i18n'
import type { DesktopMe, FsEntry, OpenWindow } from '../lib/types'
import { appOrigin } from '@wandesk/shared/apps/origin'
import { consumeFileDrag } from './FileDrag'
import { FileAccess } from './FileAccess'
import { DesktopRunner } from './DesktopRun'

export interface CloseGuard {
  background: boolean
  pending?: 'close' | 'background' | 'reload'
}

interface Props {
  iframeRefs: React.MutableRefObject<Map<string, HTMLIFrameElement>>
  windowsRef: React.MutableRefObject<OpenWindow[]>
  runnerRef: React.MutableRefObject<DesktopRunner>
  fileAccess: React.MutableRefObject<FileAccess>
  langRef: React.MutableRefObject<Language>
  setFsPrompt: React.Dispatch<React.SetStateAction<{ message: string; resolve: (ok: boolean) => void } | null>>
  installedAppsRef: React.MutableRefObject<string[]>
  setMe: React.Dispatch<React.SetStateAction<DesktopMe | null>>
  meRef: React.MutableRefObject<DesktopMe | null>
  guardedWindows: React.MutableRefObject<WeakMap<Window, CloseGuard>>
  removeWindow: (id: string) => void
  focusWindow: (id: string) => void
  setWindows: React.Dispatch<React.SetStateAction<OpenWindow[]>>
  launchApp: (
    appId: string,
    filePath?: string,
    opts?: { background?: boolean; reload?: boolean; fileId?: string },
  ) => string | undefined
  setPicker: React.Dispatch<React.SetStateAction<PickerRequest | null>>
}
export function useBridgeHost({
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
}: Props) {
  useEffect(() => {
    const resolveSource = (src: Window): { winId: string; appId: string; runtime: 'iframe' | 'miniapp' } | null => {
      for (const [winId, frame] of iframeRefs.current.entries()) {
        if (frame.contentWindow === src) {
          const win = windowsRef.current.find((w) => w.id === winId)
          if (!win) return null
          const meta = appById(win.appId)
          if (!meta || meta.runtime === 'native') return null
          return { winId, appId: win.appId, runtime: meta.runtime }
        }
      }
      return null
    }

    const onMessage = async (event: MessageEvent) => {
      const msg = event.data
      if (!msg || typeof msg !== 'object') return
      const source = event.source as Window | null
      if (!source) return

      const reg = resolveSource(source)
      if (!reg) return

      const hosted = reg.runtime === 'iframe'
      const expectedOrigin = hosted ? appOrigin(window.location.origin, reg.appId) : 'null'
      if (event.origin !== expectedOrigin) return

      if (msg.__wandesk_focus) {
        focusWindow(reg.winId)
        return
      }

      if (msg.__wandesk_app_ready) {
        runnerRef.current.markAppReady(reg.appId, source)
        return
      }

      if (msg.__wandesk_run_res && typeof msg.call_id === 'string') {
        runnerRef.current.handleRunResult(msg, source)
        return
      }

      if (!msg.__wandesk_rpc || !msg.id) return

      const replyOrigin = reg.runtime === 'iframe' ? expectedOrigin : '*'
      const reply = (result: unknown, errorText?: string, transfer: Transferable[] = [], status?: number) => {
        source.postMessage(
          { __wandesk_rpc_res: true, id: msg.id, result, error: errorText, status },
          replyOrigin,
          transfer,
        )
      }

      const { method, payload = {} } = msg
      const boundAppId = reg.appId

      try {
        const run = String(method).startsWith('fs.')
          ? runnerRef.current.fileOperation(source, msg.execution)
          : undefined
        const operation = { actor: boundAppId, task: run?.task, operationId: run?.operationId || String(msg.id) }
        let expectedId: string | undefined
        if (String(method).startsWith('fs.')) {
          const opened = windowsRef.current.find((win) => win.id === reg.winId)
          const meta = appById(boundAppId)
          expectedId = await fileAccess.current.check(source, boundAppId, method, payload, opened, langRef.current, {
            trusted: Boolean(run) || !boundAppId.startsWith('u-'),
            appLabel: meta ? appName(meta, langRef.current) : boundAppId,
            confirm: (message) => new Promise<boolean>((resolve) => setFsPrompt({ message, resolve })),
          })
        }
        switch (method) {
          case 'apps.list':
            reply(getAllApps().filter((app) => installedAppsRef.current.includes(app.id)))
            break
          case 'apps.get':
            reply(
              getAllApps().find((app) => app.id === payload.id && installedAppsRef.current.includes(app.id)) || null,
            )
            break
          case 'auth.signOut':
            reply(true)
            break
          case 'auth.signIn':
          case 'auth.getUser': {
            reply(meRef.current?.user ?? null)
            break
          }
          case 'fs.list':
            reply(await fsApi.list(payload.path || '/'))
            break
          case 'fs.stat': {
            const file = await fsApi.stat(payload.path || '/')
            if (expectedId && expectedId !== file.id) throw new Error('The selected file was replaced')
            reply(file)
            break
          }
          case 'fs.read': {
            const result = await fsApi.readBytes(payload.path, expectedId)
            reply(result, undefined, [result.bytes.buffer])
            break
          }
          case 'fs.write': {
            const entry = await fsApi.writeBytes(payload.path, payload.body, {
              ...payload.options,
              ...operation,
              expectedId,
              operationId: run?.operationId || payload.options?.operationId || operation.operationId,
            })
            if (isUserDocumentPath(entry.path)) {
              void recordRecent(entry.path, boundAppId, entry.name)
                .then((res) => setMe((cur) => (cur ? { ...cur, recent: res.recent } : cur)))
                .catch(() => {})
            }
            reply(entry)
            break
          }
          case 'fs.mkdir':
            reply(await fsApi.mkdir(payload.path, operation))
            break
          case 'fs.rename':
            reply(await fsApi.rename(payload.from, payload.to, !!payload.overwrite, operation))
            break
          case 'fs.copy':
            reply(await fsApi.copy(payload.from, payload.to, !!payload.overwrite, operation))
            break
          case 'fs.delete':
            reply(await fsApi.del(payload.path, !!payload.recursive, operation))
            break
          // 应用身份取自宿主登记的窗口，不接受应用自行指定。
          case 'net.fetch': {
            const user = meRef.current?.user.id
            if (!user) throw new Error('Invalid application')
            const result = await appFetch(boundAppId, user, payload)
            if (meRef.current?.user.id === user && resolveSource(source)?.winId === reg.winId)
              reply(result, undefined, [result.body])
            break
          }
          case 'contacts.directory':
          case 'db.request': {
            const user = meRef.current?.user.id
            if (!user || (!hosted && reg.runtime !== 'miniapp')) throw new Error('Invalid application')
            const headers: Record<string, string> = { 'x-workspace-user': user }
            reply(
              await api('/api/desktop/apps/' + encodeURIComponent(boundAppId) + '/db', {
                method: 'POST',
                headers,
                body:
                  method === 'contacts.directory' ? { action: 'contactDirectory', cursor: payload.cursor } : payload,
              }),
            )
            break
          }
          case 'kv.get':
            reply(await kvApi.get(boundAppId, payload.key))
            break
          case 'kv.set':
            reply(await kvApi.set(boundAppId, payload.key, payload.value))
            break
          case 'kv.incr':
            reply(await kvApi.incr(boundAppId, payload.key, payload.delta, payload.subtract === true))
            break
          case 'kv.del':
            reply(await kvApi.del(boundAppId, payload.key))
            break
          case 'kv.list': {
            const page = await kvApi.list(boundAppId, payload)
            reply(payload.paged ? page : page.items)
            break
          }
          case 'kv.flush':
            reply(await kvApi.flush(boundAppId))
            break
          case 'mail.send': {
            if (boundAppId !== 'email' || !Array.isArray(payload.recipients)) throw new Error('Mailbox access denied')
            if (!window.confirm(t(langRef.current, 'uiSendEmailTo') + payload.recipients.join(', ') + '?'))
              throw new Error('Cancelled')
            reply(await api('/api/desktop/mail/send', { method: 'POST', body: payload }))
            break
          }
          case 'ai.chat':
            reply(await aiApi.chat({ ...payload, app_id: boundAppId }))
            break
          case 'ui.watchClose':
            guardedWindows.current.set(source, { background: hosted && payload.background === true })
            reply({ ok: true })
            break
          case 'ui.closeReviewed': {
            // No exit before review completed: the save failed or was cancelled.
            const guard = guardedWindows.current.get(source)
            if (guard?.pending === 'background') focusWindow(reg.winId)
            if (guard) delete guard.pending
            reply({ ok: true })
            break
          }
          case 'ui.exit': {
            const guard = guardedWindows.current.get(source)
            guardedWindows.current.delete(source)
            reply({ ok: true })
            if (guard?.pending === 'reload') {
              runnerRef.current.cancelWindow(source)
              const frame = iframeRefs.current.get(reg.winId)
              if (frame) frame.src = frame.src
            } else removeWindow(reg.winId)
            break
          }
          case 'ui.setWindowTitle': {
            if (payload.title) {
              setWindows((prev) =>
                prev.map((w) => (w.id === reg.winId ? { ...w, customTitle: String(payload.title) } : w)),
              )
            }
            reply({ ok: true })
            break
          }
          case 'ui.launchApp':
            if (payload.app) launchApp(String(payload.app))
            reply({ ok: true })
            break
          case 'ui.dropFile': {
            const file = await fsApi.byId(consumeFileDrag(payload.token))
            fileAccess.current.grant(source, file)
            reply(file)
            break
          }
          case 'ui.openFilePicker': {
            const picked = await new Promise<FsEntry | FsEntry[] | null>((resolve) =>
              setPicker({
                mode: 'open',
                resolve,
                multiple: !!payload.multiple,
                directory: !!payload.directory,
                accept: (Array.isArray(payload.accept) ? payload.accept : String(payload.accept || '').split(','))
                  .map((value: string) => value.trim())
                  .filter(Boolean),
              }),
            )
            for (const entry of [picked].flat().filter((item) => item !== null)) fileAccess.current.grant(source, entry)
            reply(picked)
            break
          }
          case 'ui.saveFilePicker': {
            const bytes = payload.bytes instanceof Uint8Array ? payload.bytes : new Uint8Array(payload.bytes || [])
            const saved = await new Promise<FsEntry | FsEntry[] | null>((resolve) =>
              setPicker({ mode: 'save', suggestedName: String(payload.suggestedName || 'Untitled'), bytes, resolve }),
            )
            if (saved && !Array.isArray(saved)) fileAccess.current.grant(source, saved)
            reply(saved)
            break
          }
          default:
            reply(null, `Unsupported RPC method: ${method}`)
        }
      } catch (err) {
        reply(null, (err as Error).message || 'RPC failed', [], (err as { status?: number }).status)
      }
    }
    const onBlur = () => {
      const active = document.activeElement
      if (!active || active.tagName !== 'IFRAME') return
      for (const [winId, frame] of iframeRefs.current.entries()) {
        if (frame === active) {
          focusWindow(winId)
          break
        }
      }
    }
    window.addEventListener('message', onMessage)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('message', onMessage)
      window.removeEventListener('blur', onBlur)
    }
  }, [focusWindow, launchApp, removeWindow])
}
