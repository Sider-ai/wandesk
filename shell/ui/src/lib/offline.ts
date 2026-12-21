const accountKey = 'wandesk.account'
export const activeUser = () => {
  const id = sessionStorage.getItem(accountKey)
  return id && localStorage.getItem(accountKey) === id ? id : null
}
export function startSession(id: string) {
  localStorage.setItem(accountKey, id)
  sessionStorage.setItem(accountKey, id)
}
export function endSession() {
  if (activeUser()) localStorage.removeItem(accountKey)
  sessionStorage.removeItem(accountKey)
}

let connection: Promise<IDBDatabase> | undefined
function database() {
  if (!connection)
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('wandesk-workspace', 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore('cache')
        request.result.createObjectStore('drafts')
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => {
        connection = undefined
        reject(request.error)
      }
    })
  return connection
}

export async function localRecord<T>(
  store: 'cache' | 'drafts',
  user: string,
  key: string,
  action: 'get' | 'put' | 'delete',
  data?: T,
): Promise<T | undefined> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, action === 'get' ? 'readonly' : 'readwrite')
    const records = tx.objectStore(store)
    const id = [user, key]
    const request = action === 'get' ? records.get(id) : action === 'put' ? records.put(data, id) : records.delete(id)
    tx.oncomplete = () => resolve(action === 'get' ? request.result : undefined)
    tx.onabort = () => reject(tx.error)
  })
}

export async function cachedRead<T>(key: string, load: () => Promise<T>) {
  const user = activeUser()
  try {
    const value = await load()
    if (user && user === activeUser()) void localRecord('cache', user, key, 'put', value).catch(() => {})
    return value
  } catch (err) {
    if (!(err instanceof TypeError) || !user || activeUser() !== user) throw err
    const saved = await localRecord<T>('cache', user, key, 'get')
    if (saved === undefined) throw err
    return saved
  }
}

export interface Draft {
  id: string
  path: string
  bytes: Blob | Uint8Array
  options: {
    expectedId?: string
    actor?: string
    task?: string
    baseRevision?: string
    operationId: string
    contentType?: string
    overwrite?: boolean
    dedupeName?: boolean
  }
  time: number
}

export async function drafts(user: string): Promise<Draft[]> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const request = db
      .transaction('drafts')
      .objectStore('drafts')
      .getAll(IDBKeyRange.bound([user], [user, []]))
    request.onsuccess = () => resolve(request.result.sort((a: Draft, b: Draft) => a.time - b.time))
    request.onerror = () => reject(request.error)
  })
}
