import { useSyncExternalStore } from 'react'

export interface Submission {
  request_id: string
  text: string
  selection: { app?: string; files: string[] }
}

interface Draft {
  text: string
  files: string[]
  pending?: Submission
}
const empty = '{"text":"","files":[]}'
const changed = 'wandesk:assistant-draft'
const subscribe = (refresh: () => void) => {
  window.addEventListener(changed, refresh)
  return () => window.removeEventListener(changed, refresh)
}

export function updateDraft(key: string, change: (draft: Draft) => Draft) {
  const draft = change(JSON.parse(sessionStorage.getItem(key) || empty))
  if (draft.text || draft.files.length || draft.pending) sessionStorage.setItem(key, JSON.stringify(draft))
  else sessionStorage.removeItem(key)
  window.dispatchEvent(new Event(changed))
}

export function useDraft(key: string): Draft {
  const raw = useSyncExternalStore(subscribe, () => sessionStorage.getItem(key) || empty)
  return JSON.parse(raw)
}
