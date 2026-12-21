// The screenshot pixel grid is the contract between the model and the desktop.
export type VisionModelId = '' | 'gpt-6.3-astra' | 'gpt-6.2-sol' | 'gpt-6.1-terra' | 'gpt-6-luna'

export const VISION_MODELS: readonly { id: VisionModelId; label: string }[] = [
  { id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra' },
  { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol' },
  { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra' },
  { id: 'gpt-6-luna', label: 'GPT-6 Luna' },
]

export type AssistantFlowState = 'running' | 'done' | 'error' | 'stopped'

export interface AssistantFlowItem {
  id: string
  task: string
  state: AssistantFlowState
  reply: string
  apps: string[]
  steps: string[]
  step_count: number
  credits: number
  seconds: number
  model: string
  created_at: number
}

export type Viewport = { width: number; height: number }
type Point = { x: number; y: number }
export interface VisionAction {
  type: 'screenshot' | 'click' | 'double_click' | 'move' | 'drag' | 'scroll' | 'type' | 'keypress' | 'wait'
  x?: number
  y?: number
  button?: 'left' | 'right' | 'middle'
  text?: string
  keys?: string[]
  path?: Point[]
  scroll_x?: number
  scroll_y?: number
  ms?: number
}

export const MAX_IMAGE_CHARS = 4_000_000

// Validate the whole batch before dispatching even the first action. A missing
// coordinate must never become (0,0), or a missing path turn into a click.
export function validActions(actions: unknown, view: Viewport): actions is VisionAction[] {
  const inside = (p: Point) => p && Number.isFinite(p.x) && Number.isFinite(p.y) &&
    p.x >= 0 && p.x < view.width && p.y >= 0 && p.y < view.height
  if (!Array.isArray(actions) || !actions.length || actions.length > 64) return false
  return actions.every(a => {
    if (!a || typeof a !== 'object') return false
    switch (a.type) {
      case 'click':
      case 'double_click':
      case 'move':
        return inside(a) && (a.button === undefined || ['left', 'right', 'middle'].includes(a.button))
      case 'scroll':
        return inside(a) && [a.scroll_x, a.scroll_y].every(n => n === undefined || Number.isFinite(n))
          && Boolean(a.scroll_x || a.scroll_y)
      case 'drag':
        return Array.isArray(a.path) && a.path.length >= 2 && a.path.length <= 4096 && a.path.every(inside)
      case 'type':
        return typeof a.text === 'string' && a.text.length > 0
      case 'keypress':
        return Array.isArray(a.keys) && a.keys.length > 0 && a.keys.every((k: unknown) => typeof k === 'string' && k.length)
      case 'wait':
        return a.ms === undefined || (Number.isFinite(a.ms) && a.ms >= 0)
      case 'screenshot':
        return true
      default:
        return false
    }
  })
}

export type VisionFeedback = {
  executed: number
  reason: 'changed' | 'rejected' | 'unchanged' | 'observe' | 'unavailable'
}
