import { t, type Language } from '../lib/i18n'
import { normalizePath } from '@wandesk/shared/os/path'
import { fsApi } from '../lib/api'
import type { FsEntry } from '../lib/types'

type Permission = { path: string; id: string; directory: boolean }

export class FileAccess {
  private grants = new WeakMap<Window, Permission[]>()
  private approved = new WeakMap<Window, Set<string>>()
  private queue = new WeakMap<Window, Promise<void>>()

  grant(frame: Window, entry: FsEntry) {
    const grants = this.grants.get(frame) || []
    this.grants.set(frame, [
      ...grants.filter((grant) => grant.path !== entry.path),
      { path: entry.path, id: entry.id, directory: entry.is_dir },
    ])
  }

  private serialize<T>(frame: Window, task: () => Promise<T>): Promise<T> {
    const prev = this.queue.get(frame) || Promise.resolve()
    const run = prev.catch(() => {}).then(task)
    const done = run.then(
      () => {},
      () => {},
    )
    this.queue.set(frame, done)
    return run
  }

  async check(
    frame: Window,
    app: string,
    method: string,
    payload: Record<string, unknown>,
    opened: { filePath?: string; fileId?: string } | undefined,
    lang: Language,
    opts?: { trusted?: boolean; appLabel?: string; confirm?: (message: string) => Promise<boolean> },
  ) {
    const access = async (raw: unknown, change: boolean) => {
      if (typeof raw !== 'string') throw new Error('A file path is required')
      const path = normalizePath(raw)
      if (
        ['fs.stat', 'fs.read', 'fs.write'].includes(method) &&
        opened?.filePath &&
        normalizePath(opened.filePath) === path
      )
        return opened.fileId || (await fsApi.stat(path)).id
      if (opts?.trusted) return
      const home = '/Apps/' + app
      if (path === home || path.startsWith(home + '/')) return
      const grants = this.grants.get(frame) || []
      const grant = grants.find(
        (g) => g.path === path || (g.directory && path.startsWith(g.path.replace(/\/$/, '') + '/')),
      )
      if (grant && !['fs.rename', 'fs.delete'].includes(method)) {
        if (grant.directory && (await fsApi.stat(grant.path)).id !== grant.id)
          throw new Error('The selected folder was replaced')
        return grant.path === path ? grant.id : undefined
      }
      await this.serialize(frame, async () => {
        const seen = this.approved.get(frame)
        const parent = path.slice(0, path.lastIndexOf('/')) || '/'
        if (seen && (seen.has(path) || seen.has(parent))) return
        const description = change ? t(lang, 'uiChange') : t(lang, 'uiView')
        const message = t(lang, 'uiAllowTo', { v0: opts?.appLabel || app, v1: description, v2: path })
        const ok = opts?.confirm ? await opts.confirm(message) : false
        if (!ok) throw new Error(t(lang, 'uiFileAccessDenied'))
        const next = seen || new Set<string>()
        next.add(path)
        next.add(parent)
        this.approved.set(frame, next)
      })
    }
    if (method === 'fs.rename' || method === 'fs.copy') {
      await access(payload.from, method === 'fs.rename')
      await access(payload.to, true)
      return
    }
    return access(payload.path ?? '/', !['fs.read', 'fs.list', 'fs.stat'].includes(method))
  }
}
