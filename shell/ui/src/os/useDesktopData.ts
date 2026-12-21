import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { SYSTEM_APPS, setDesktopCatalog } from '../apps/catalog'
import { desktopMe, saveIconOrder, kvApi } from '../lib/api'
import { activeUser, localRecord } from '../lib/offline'
import type { DesktopMe, IconOrders, OpenWindow } from '../lib/types'
import type { SingleAppSession } from './SingleAppEntry'
import { createOrderWriter } from './icons/order-writer'

export function useDesktopData(
  single: SingleAppSession | undefined,
  setWindows: Dispatch<SetStateAction<OpenWindow[]>>,
  setHiddenFromDesktop: (ids: string[]) => void,
  setError: (text: string) => void,
) {
  const [me, setMe] = useState<DesktopMe | null>(single?.account ?? null)
  useEffect(() => {
    if (me && activeUser() === me.user.id)
      void localRecord('cache', me.user.id, 'desktop-account', 'put', me).catch(() => {})
  }, [me])

  const [preview, setPreview] = useState<Partial<IconOrders>>({})
  const [writer] = useState(() => createOrderWriter(
    saveIconOrder,
    (form, order) => setPreview(current => ({ ...current, [form]: order })),
    (form, order) => setMe(current => current && {
      ...current, icon_orders: { ...current.icon_orders, [form]: order },
    }),
  ))

  const applyMePayload = useCallback((info: DesktopMe, revision: number) => {
    // A focus refresh started before a successful save may still contain the old order.
    const staleOrder = revision !== writer.revision
    setMe(current => staleOrder && current?.user.id === info.user.id
      ? { ...info, icon_orders: current.icon_orders }
      : info)
    setDesktopCatalog(info.hosted_apps, info.miniapps, info.installed_apps)

    const installed = new Set(info.installed_apps)
    setWindows((prev) => prev.filter((win) => installed.has(win.appId)))
  }, [writer])

  const request = useRef(0)
  const refreshApps = useCallback(() => {
    const current = ++request.current
    const revision = writer.revision
    void desktopMe()
      .then((info) => {
        if (current !== request.current) return
        applyMePayload(info, revision)
      })
      .catch((err) => {
        if (current === request.current) setError(err.message)
      })
  }, [applyMePayload, setError, writer])
  useEffect(() => {
    const reconnect = () => {
      refreshApps()
    }
    window.addEventListener('online', reconnect)
    window.addEventListener('focus', refreshApps)
    if (!single) refreshApps()
    return () => {
      ++request.current
      window.removeEventListener('online', reconnect)
      window.removeEventListener('focus', refreshApps)
    }
  }, [refreshApps, single])
  useEffect(() => {
    if (!me?.user.id || single) return
    let alive = true
    void kvApi
      .get('desktop', 'hidden_icons')
      .then((saved) => {
        if (!alive || !Array.isArray(saved)) return
        const valid = saved.filter((id: unknown): id is string => typeof id === 'string')
        setHiddenFromDesktop(valid)
        localStorage.setItem('wandesk.desktopHidden', JSON.stringify(valid))
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [me?.user.id, single, setHiddenFromDesktop])
  const installedApps = me?.installed_apps ?? SYSTEM_APPS
  const iconOrders: IconOrders = {
    desktop: preview.desktop ?? me?.icon_orders.desktop ?? [],
    mobile: preview.mobile ?? me?.icon_orders.mobile ?? [],
  }
  const setInstalledApps = useCallback(
    (installed_apps: string[]) => setMe((prev) => prev && { ...prev, installed_apps }),
    [],
  )
  const handleSaveOrder = useCallback(async (form: keyof IconOrders, next: string[]) => {
    try {
      await writer.move(form, next, me?.icon_orders[form] ?? [])
    } catch (error) {
      refreshApps()
      throw error
    }
  }, [me?.icon_orders, refreshApps, writer])
  return { me, setMe, installedApps, iconOrders, setInstalledApps, handleSaveOrder, refreshApps }
}
