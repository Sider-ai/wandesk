// The user-facing application URL belongs to the shell, never to the resource host.
export const appEntryPath = /^\/app\/([a-z0-9][a-z0-9-]{0,62})$/

export function appEntryUrl(origin: string, appId: string, fileId?: string) {
  const url = new URL('/app/' + encodeURIComponent(appId), origin)
  if (!appEntryPath.test(url.pathname)) throw new Error('Invalid application')
  if (fileId) url.searchParams.set('file', fileId)
  return url.href
}
