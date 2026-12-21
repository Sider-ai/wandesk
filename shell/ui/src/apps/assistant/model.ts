export interface SessionMeta {
  id: string
  title: string
  pin_rank: number
  archived: number
  unread?: number
  created_at: number
  updated_at: number
}

export interface AgentRow {
  id: number
  kind: string
  item: {
    type?: string
    code?: string
    role?: string
    content?: Array<{ type?: string; text?: string }> | string
    name?: string
    summary?: string
    arguments?: string
    failed?: boolean
    unconfirmed?: boolean
    error?: string
    output?: string
    filePath?: string
    appId?: string
    call_id?: string
    text?: string
  }
  display?: { text?: string; title?: string; subtitle?: string } | null
  credits?: number | null
  files?: string[]
  request_id?: string
  source?: string | null
  created_at: number
}

export interface StepEntry {
  key: string
  label: string
  toolName?: string
  input?: string
  output?: string
  error?: string
  unconfirmed?: boolean
  failed?: boolean
  done: boolean
}

export interface ResultCard {
  key: string
  appId: string
  title: string
  sub: string
  filePath?: string
}

export type TurnPart =
  { kind: 'text'; id: number; created: number; text: string } | { kind: 'steps'; id: number; steps: StepEntry[] }

export type TurnBlock = {
  kind: 'turn'
  id: number
  started: number
  ended: number
  parts: TurnPart[]
  cards: ResultCard[]
  credits: number | null
  lastAssistantId: number
}
export type Block =
  | { kind: 'user'; id: number; created: number; text: string; files?: string[] }
  | TurnBlock
  | { kind: 'status'; id: number; text: string }

export interface WindowAssistantContext {
  appId: string
  appName: string
  filePath?: string
}
