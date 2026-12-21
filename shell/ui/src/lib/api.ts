import { activeUser, cachedRead, drafts, localRecord, type Draft } from './offline'
import type { DesktopMe, FsEntry, TaskItem, TasksResponse } from './types'

async function request(path: string, options: RequestInit = {}): Promise<Response> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...options,
  })
  if (res.status === 401) {
    window.dispatchEvent(new Event('wandesk:auth-expired'))
  }
  return res
}

export async function api<T>(path: string, options: Record<string, unknown> = {}): Promise<T> {
  const opts: RequestInit = { ...(options as RequestInit) }
  const rawBody = options.body
  if (
    rawBody !== undefined &&
    typeof rawBody !== 'string' &&
    !(rawBody instanceof Uint8Array) &&
    !(rawBody instanceof ArrayBuffer) &&
    !(rawBody instanceof Blob)
  ) {
    opts.headers = { 'content-type': 'application/json', ...((options.headers as Record<string, string>) || {}) }
    opts.body = JSON.stringify(rawBody)
  }
  const res = await request(path, opts)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status })
  return data as T
}

export async function appFetch(app: string, user: string, payload: unknown) {
  const response = await request('/api/desktop/apps/' + encodeURIComponent(app) + '/fetch', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-workspace-user': user },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw Object.assign(new Error(error.error || 'Network request failed'), { status: response.status })
  }
  const metadata = JSON.parse(decodeURIComponent(response.headers.get('x-wandesk-response') || ''))
  return { ...metadata, body: await response.arrayBuffer() }
}

let canUploadDirectly = false
export async function desktopMe() {
  const me = await cachedRead('desktop-account', () => api<DesktopMe>('/api/desktop/me'))
  canUploadDirectly = me.direct_uploads
  return me
}

export const recordRecent = (path: string, appId: string, name?: string) =>
  api<{ recent: DesktopMe['recent'] }>('/api/desktop/recent', {
    method: 'POST',
    body: { path, app_id: appId, name },
  })

export interface FileWriteOptions {
  expectedId?: string
  actor?: string
  task?: string
  baseRevision?: string
  operationId?: string
  overwrite?: boolean
  dedupeName?: boolean
  contentType?: string
}

function operationHeaders(operation: FileWriteOptions = {}) {
  const headers: Record<string, string> = {}
  if (operation.expectedId) headers['x-file-id'] = operation.expectedId
  if (operation.actor) headers['x-file-actor'] = operation.actor
  if (operation.task) headers['x-file-task'] = operation.task
  if (operation.operationId) headers['x-operation-id'] = operation.operationId
  return headers
}
async function sendFile(user: string, draft: Draft) {
  const options = draft.options
  const params = new URLSearchParams({ path: draft.path })
  if (options.overwrite === false) params.set('overwrite', 'false')
  if (options.dedupeName) params.set('dedupeName', 'true')
  const headers = { 'x-workspace-user': user, ...operationHeaders(options) }
  const contentType =
    options.contentType || (draft.bytes instanceof Blob && draft.bytes.type) || 'application/octet-stream'
  const size = draft.bytes instanceof Blob ? draft.bytes.size : draft.bytes.byteLength
  let result: FsEntry
  if (canUploadDirectly && size >= 4 * 1024 * 1024) {
    const upload = await api<{ id: string; url: string }>('/api/desktop/fs/uploads', {
      method: 'POST',
      headers,
      body: { ...options, path: draft.path, size, contentType },
    })
    const response = await fetch(upload.url, {
      method: 'PUT',
      credentials: 'omit',
      headers: { 'if-none-match': '*', 'content-type': contentType },
      body: draft.bytes as BodyInit,
    })
    if (!response.ok)
      throw Object.assign(new Error('Upload failed (' + response.status + ')'), { status: response.status })
    result = await api<FsEntry>(`/api/desktop/fs/uploads/${upload.id}/commit`, { method: 'POST', headers })
  } else {
    result = await api<FsEntry>(`/api/desktop/fs/write?${params}`, {
      method: 'PUT',
      headers: {
        ...headers,
        'content-type': contentType,
        'x-operation-id': draft.id,
        ...(options.baseRevision ? { 'x-file-revision': options.baseRevision } : {}),
      },
      body: draft.bytes,
    })
  }
  // Keep the confirmed version available when this device next goes offline.
  const confirmed = { bytes: draft.bytes, revision: result.revision, id: result.id, type: result.mime || contentType }
  await Promise.all(
    [
      localRecord('cache', user, 'body:' + result.path, 'put', confirmed),
      localRecord('cache', user, 'stat:' + result.path, 'put', result),
      localRecord('drafts', user, draft.id, 'delete'),
    ].map((update) => update.catch(() => {})),
  )
  window.dispatchEvent(new Event('wandesk:drafts'))
  return result
}

export async function replayDrafts() {
  const user = activeUser()
  if (!user) return
  for (const draft of await drafts(user)) {
    if (activeUser() !== user) return
    try {
      await sendFile(user, draft)
    } catch (err) {
      if (err instanceof TypeError) return
    }
  }
}
function notifyFsChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('wandesk:fs-changed'))
  }
}

export const fsApi = {
  list: (dirPath = '/') =>
    cachedRead('dir:' + dirPath, () =>
      api<{ path: string; items: FsEntry[] }>(`/api/desktop/fs/list?path=${encodeURIComponent(dirPath)}`),
    ),
  stat: (targetPath: string) =>
    cachedRead('stat:' + targetPath, () => api<FsEntry>(`/api/desktop/fs/stat?path=${encodeURIComponent(targetPath)}`)),
  byId: (id: string) => api<FsEntry>(`/api/desktop/fs/stat?id=${encodeURIComponent(id)}`),
  search: (query: string, before = '', mode = 'text') =>
    api<{ items: FsEntry[]; next: string | null }>(
      `/api/desktop/fs/search?${new URLSearchParams({ query, before, mode })}`,
    ),
  listTrash: () => api<{ items: Array<FsEntry & { deleted_at?: number }> }>('/api/desktop/fs/trash'),
  restoreTrash: async (id: string) => {
    const res = await api<FsEntry>('/api/desktop/fs/trash/restore', { method: 'POST', body: { id } })
    notifyFsChanged()
    return res
  },
  purgeTrash: async (id?: string) => {
    const res = await api<{ ok: boolean; purged: number }>(
      id ? `/api/desktop/fs/trash?id=${encodeURIComponent(id)}` : '/api/desktop/fs/trash',
      { method: 'DELETE' },
    )
    notifyFsChanged()
    return res
  },
  async readBytes(filePath: string, expectedId?: string) {
    const params = new URLSearchParams({ path: filePath })
    if (expectedId) params.set('id', expectedId)
    const record = await cachedRead<{
      bytes: Blob | Uint8Array
      revision: string | null
      id: string | null
      type: string
    }>('body:' + filePath, async () => {
      const res = await request(`/api/desktop/fs/read?${params}`)
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || `Failed to read ${filePath}`)
      }
      const buf = await res.arrayBuffer()
      return {
        bytes: new Uint8Array(buf),
        revision: res.headers.get('x-file-revision'),
        id: res.headers.get('x-file-id'),
        type: res.headers.get('content-type') || 'application/octet-stream',
      }
    })
    if (expectedId && record.id !== expectedId) throw new Error('The selected file was replaced')
    return {
      ...record,
      bytes: record.bytes instanceof Blob ? new Uint8Array(await record.bytes.arrayBuffer()) : record.bytes,
    }
  },
  async writeBytes(filePath: string, bytes: Uint8Array | Blob, options: FileWriteOptions = {}) {
    const user = activeUser()
    if (!user) throw new Error('Sign in to save files')
    const id = options.operationId || crypto.randomUUID()
    const draft: Draft = { id, path: filePath, bytes, options: { ...options, operationId: id }, time: Date.now() }
    // A tab can disappear between the request and its receipt.
    await localRecord('drafts', user, id, 'put', draft).catch(() => {})
    try {
      const res = await sendFile(user, draft)
      notifyFsChanged()
      return res
    } catch (error) {
      if (
        error instanceof TypeError ||
        (error as { status?: number }).status === 409 ||
        ((error as { status?: number }).status || 0) >= 500
      ) {
        await localRecord('drafts', user, id, 'put', draft)
        window.dispatchEvent(new Event('wandesk:drafts'))
        throw new Error((error as Error).message + ' · Local draft saved in Files')
      }
      await localRecord('drafts', user, id, 'delete').catch(() => {})
      throw error
    }
  },
  async readText(filePath: string): Promise<string> {
    const { bytes } = await this.readBytes(filePath)
    return new TextDecoder().decode(bytes)
  },
  writeText(filePath: string, text: string, contentType = 'text/plain; charset=utf-8', options: FileWriteOptions = {}) {
    return this.writeBytes(filePath, new Blob([text], { type: contentType }), options)
  },
  mkdir: async (dirPath: string, operation?: FileWriteOptions) => {
    const res = await api<FsEntry>('/api/desktop/fs/mkdir', {
      method: 'POST',
      headers: operationHeaders(operation),
      body: { path: dirPath },
    })
    notifyFsChanged()
    return res
  },
  rename: async (from: string, to: string, overwrite = false, operation?: FileWriteOptions) => {
    const res = await api<FsEntry>('/api/desktop/fs/rename', {
      method: 'POST',
      headers: operationHeaders(operation),
      body: { from, to, overwrite },
    })
    notifyFsChanged()
    return res
  },
  copy: async (from: string, to: string, overwrite = false, operation?: FileWriteOptions) => {
    const res = await api<FsEntry>('/api/desktop/fs/copy', {
      method: 'POST',
      headers: operationHeaders(operation),
      body: { from, to, overwrite },
    })
    notifyFsChanged()
    return res
  },
  del: async (targetPath: string, recursive = false, operation?: FileWriteOptions) => {
    const res = await api<{ ok: boolean }>(
      `/api/desktop/fs/delete?path=${encodeURIComponent(targetPath)}&recursive=${recursive ? '1' : '0'}`,
      {
        method: 'DELETE',
        headers: operationHeaders(operation),
      },
    )
    notifyFsChanged()
    return res
  },
}

type KvEntry = { key: string; value: unknown }
type KvListOptions = {
  prefix?: string
  values?: boolean
  limit?: number
  cursor?: string
  reverse?: boolean
}

export const kvApi = {
  get: async (scope: string, key: string | string[]) => {
    if (Array.isArray(key)) {
      const res = await api<{ values: unknown[] }>('/api/desktop/kv/get', {
        method: 'POST',
        body: { scope, keys: key },
      })
      return res.values
    }
    const res = await api<{ value: unknown }>(
      `/api/desktop/kv/get?scope=${encodeURIComponent(scope)}&key=${encodeURIComponent(key)}`,
    )
    return res.value
  },
  set: (scope: string, key: string | KvEntry[], value: unknown) =>
    api<{ ok: boolean }>('/api/desktop/kv/set', { method: 'PUT', body: { scope, key, value } }),
  del: (scope: string, key: string) =>
    api<{ ok: boolean }>(`/api/desktop/kv/del?scope=${encodeURIComponent(scope)}&key=${encodeURIComponent(key)}`, {
      method: 'DELETE',
    }),
  list: (scope: string, { prefix = '', values, limit, cursor, reverse }: KvListOptions) => {
    const params = new URLSearchParams({ scope, prefix, values: values ? '1' : '0' })
    if (limit !== undefined) params.set('limit', String(limit))
    if (cursor) params.set('cursor', cursor)
    if (reverse) params.set('reverse', '1')
    return api<{ items: string[] | KvEntry[]; cursor: string | null }>(`/api/desktop/kv/list?${params}`)
  },
  flush: (scope: string) => api<{ ok: boolean }>('/api/desktop/kv/flush', { method: 'POST', body: { scope } }),
  incr: async (scope: string, key: string, delta: number | Record<string, number> = 1, subtract = false) => {
    const res = await api<{ value: number | Record<string, unknown> }>('/api/desktop/kv/incr', {
      method: 'POST',
      body: { scope, key, delta, subtract },
    })
    return res.value
  },
}

export interface LlmProviderSummary {
  context_window: number
  max_output_tokens: number
  mode: 'byok'
  url: string
  model: string
  has_key: boolean
  key_hint: string
  updated_at: number | null
}

export const signOut = () => api<{ ok: boolean }>('/api/auth/logout', { method: 'POST', body: {} })


export interface AssistantInstructions {
  content: string
  custom: boolean
  updated_at: number | null
  default: string
  limit: number
}

export const instructionsApi = {
  get: () => api<AssistantInstructions>('/api/desktop/assistant/instructions'),
  save: (content: string) =>
    api<AssistantInstructions>('/api/desktop/assistant/instructions', { method: 'PUT', body: { content } }),
  reset: () => api<AssistantInstructions>('/api/desktop/assistant/instructions', { method: 'DELETE' }),
}

export const servicesApi = {
  getLlm: () => api<LlmProviderSummary>('/api/desktop/services/llm'),
  saveLlm: (payload: { context_window: number; max_output_tokens: number; mode: 'byok'; url?: string; model?: string; api_key?: string }) =>
    api<LlmProviderSummary>('/api/desktop/services/llm', { method: 'PUT', body: payload }),
  deleteLlm: () => api<LlmProviderSummary>('/api/desktop/services/llm', { method: 'DELETE' }),
  testLlm: (payload: { url?: string; model?: string; api_key?: string }) =>
    api<{ ok: boolean; latency_ms: number; model: string }>('/api/desktop/services/llm/test', {
      method: 'POST',
      body: payload,
    }),
}

export const storeApi = {
  install: (appId: string) =>
    api<{ installed_apps: string[] }>('/api/desktop/store/install', {
      method: 'POST',
      body: { app_id: appId },
    }),
  uninstall: (appId: string) =>
    api<{ installed_apps: string[] }>('/api/desktop/store/uninstall', {
      method: 'POST',
      body: { app_id: appId },
    }),
}

export const tasksApi = {
  list: (params: { kind?: string; appId?: string; status?: string; limit?: number } = {}) => {
    const q = new URLSearchParams()
    if (params.kind) q.set('kind', params.kind)
    if (params.appId) q.set('app_id', params.appId)
    if (params.status) q.set('status', params.status)
    if (params.limit) q.set('limit', String(params.limit))
    const qs = q.toString()
    return api<TasksResponse>(`/api/desktop/tasks${qs ? `?${qs}` : ''}`)
  },
  get: (id: string) => api<{ task: TaskItem }>(`/api/desktop/tasks/${encodeURIComponent(id)}`),
  del: (id: string) => api<{ ok: boolean }>(`/api/desktop/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  clearFinished: () => api<{ ok: boolean }>('/api/desktop/tasks', { method: 'DELETE' }),
}

export const saveIconOrder = (form: 'desktop' | 'mobile', appIds: string[], previous: string[]) =>
  api<{ ok: boolean }>('/api/desktop/icon-order', { method: 'PUT', body: { form, app_ids: appIds, previous } })

export const aiApi = {
  chat: (payload: { prompt?: string; messages?: unknown[]; system?: string; app_id?: string; title?: string }) =>
    api<{ task_id?: string; text: string; message: { role: string; content: string } }>('/api/desktop/ai/chat', {
      method: 'POST',
      body: payload,
    }),
}
