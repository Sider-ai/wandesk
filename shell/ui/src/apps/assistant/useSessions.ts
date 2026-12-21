import { AssistantClient } from './AssistantClient'
import type { SessionMeta } from './model'
import { activeUser } from '../../lib/offline'
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'

interface Props {
  windowId: string
  compact: boolean
}
export function useSessions({ windowId, compact }: Props) {
  const [sessions, setSessions] = useState<SessionMeta[]>([])
  const [sessionsLoaded, setSessionsLoaded] = useState(false)
  const locationKey = `assistant-location:${activeUser()}:${windowId}`
  const [activeId, setActiveIdRaw] = useState<string | null>(() => sessionStorage.getItem(locationKey) || null)
  const initialSelection = useRef(sessionStorage.getItem(locationKey) === null)
  const userLocked = useRef(false)
  const markUserSessionChoice = useCallback(() => {
    userLocked.current = true
  }, [])
  const setActiveId = useCallback<Dispatch<SetStateAction<string | null>>>((next) => {
    userLocked.current = true
    setActiveIdRaw(next)
  }, [])
  useEffect(() => {
    sessionStorage.setItem(locationKey, activeId || '')
  }, [activeId, locationKey])
  const [cursor, setCursor] = useState<string | null>(null)
  const listRequest = useRef(0)
  const loadSessions = useCallback(async (selectFirstIfNone = false, after?: string) => {
    const seq = ++listRequest.current
    try {
      const { sessions: list, cursor } = await AssistantClient.list(after)
      if (seq !== listRequest.current) return
      setCursor(cursor)
      setSessions((prev) => (after ? [...new Map([...prev, ...list].map((s) => [s.id, s])).values()] : list))
      if (selectFirstIfNone && !userLocked.current && list.length > 0) {
        setActiveIdRaw((prev) => prev || list[0].id)
      }
    } catch {
    } finally {
      if (seq === listRequest.current) setSessionsLoaded(true)
    }
  }, [])

  useEffect(() => {
    loadSessions(initialSelection.current && !compact)
    initialSelection.current = false
  }, [loadSessions, compact])
  return {
    activeId,
    sessions,
    sessionsLoaded,
    loadSessions,
    setActiveId,
    setSessions,
    cursor,
    markUserSessionChoice,
  }
}
