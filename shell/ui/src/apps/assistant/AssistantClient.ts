import type { SessionMeta, AgentRow } from './model'
type Queue = Array<{ request_id: string; text: string; files: string[] }>
export type AssistantEvent = { session_id: string; seq?: number } & (
  | { type: 'branch' }
  | { type: 'messages'; rows: AgentRow[]; stream_id?: string }
  | { type: 'queue'; queue: Queue }
  | { type: 'state'; queue: Queue; run_id: string | null; status: string }
  | {
      type: 'snapshot'
      snapshot: {
        seq: number
        status: string
        run_id: string | null
        queue: Queue
        streams: { text: string }[]
        tools: { call_id: string; name: string; summary?: string }[]
        error?: { code: string }
      }
    }
  | { type: 'event'; event: 'desktop_action'; data: { type: string; path?: string } }
  | { type: 'event'; event: 'message'; data: { delta: string } }
  | { type: 'event'; event: 'function_call'; data: { call_id: string; name: string; summary?: string } }
)
const base = '/api/desktop/sessions'
export const AssistantClient = {
  async request(
    id: string | null,
    operation:
      | ''
      | '/messages'
      | `/messages?before=${string}`
      | '/branch'
      | '/read'
      | '/cancel-queued'
      | '/stop'
      | `?cursor=${string}`,
    init?: RequestInit,
  ) {
    const response = await fetch(base + (id ? '/' + encodeURIComponent(id) : '') + operation, init)
    if (response.status === 401) window.dispatchEvent(new Event('wandesk:auth-expired'))
    return response
  },
  async list(cursor?: string): Promise<{ sessions: SessionMeta[]; cursor: string | null }> {
    const res = await this.request(null, cursor ? `?cursor=${encodeURIComponent(cursor)}` : '')
    if (!res.ok) throw Error(res.statusText)
    return res.json()
  },
}
