import { validActions, type VisionAction, type VisionFeedback, type VisionModelId } from '@wandesk/shared/vision'
import { ActionRejected, captureDesktopScreenshot, desktopLayout, type CapturedDesktop } from './captureDesktop'
import { DesktopActionExecutor, formatActionLabel, type CursorFeedback } from './executeAction'

const MAX_TURNS = 18
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))


interface StepRequest {
  model: VisionModelId
  task: string
  itemId?: string
  screenshot: string
  viewport: { width: number; height: number }
  previousResponseId?: string
  callId?: string
  history: string[]
  feedback?: VisionFeedback
}

interface StepResponse {
  responseId?: string
  callId?: string
  summary?: string
  actions: VisionAction[]
  text?: string
  done: boolean
}

async function requestStep(request: StepRequest, signal: AbortSignal): Promise<StepResponse> {
  const response = await fetch('/api/desktop/vision-operator', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(70_000)]),
    body: JSON.stringify(request),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok) throw new Error(result?.error || `HTTP ${response.status}`)
  return result
}

interface Runtime {
  observe: () => Promise<CapturedDesktop>
  layout: () => string
  step: typeof requestStep
  execute: (action: VisionAction, shot: CapturedDesktop) => Promise<void>
  pause: (ms: number) => Promise<unknown>
}

export function desktopRuntime(signal: AbortSignal, cursor: CursorFeedback): Runtime {
  const executor = new DesktopActionExecutor(signal)
  return {
    observe: captureDesktopScreenshot,
    layout: desktopLayout,
    step: requestStep,
    execute: (act, shot) => executor.execute(act, shot.scale, cursor, shot.frames, shot.layout),
    pause: delay,
  }
}

// Ignore caret blinks and small animation changes. Never use this heuristic
// to declare success: it only detects repeated attempts without progress.
function similar(a: Uint8ClampedArray, b: Uint8ClampedArray) {
  let changes = 0
  for (let i = 0; i < a.length; i += 4) {
    if (Math.abs(a[i] - b[i]) + Math.abs(a[i+1] - b[i+1]) + Math.abs(a[i+2] - b[i+2]) > 34) changes++
  }
  return changes < a.length / 800
}

export interface VisionLogFormat {
  observing: (turn: number, modelName: string) => string
  action: (act: VisionAction) => string
}

export async function runVisionTask(
  task: string, model: VisionModelId, signal: AbortSignal, runtime: Runtime,
  log: (text: string, state: 'run' | 'done' | 'err') => void,
  progress?: (turn: number, action?: VisionAction, summary?: string) => void,
  formatLog?: VisionLogFormat,
  opts?: {
    itemId?: string
  },
): Promise<string> {
  const history: string[] = []
  let previousResponseId: string | undefined
  let callId: string | undefined
  let feedback: VisionFeedback | undefined
  let last: { layout: string; pixels: Uint8ClampedArray; actions: string; executed: number; wrote: boolean } | undefined
  let failures = 0
  let idle = 0
  for (let turn = 1; turn <= MAX_TURNS; turn++) {
    signal.throwIfAborted()
    progress?.(turn)
    const modelName = model === 'gpt-6.3-astra' ? 'Astra' : model === 'gpt-6.2-sol' ? 'Sol' : model === 'gpt-6.1-terra' ? 'Terra' : model ? 'Luna' : 'BYOK'
    log(formatLog ? formatLog.observing(turn, modelName) : `Turn ${turn}: Observing desktop with ${modelName}...`, 'run')
    let shot: CapturedDesktop | undefined
    // Local retries only. Do not ask a model to act on an unstable view.
    for (let retry = 0; retry < 3; retry++) {
      signal.throwIfAborted()
      try {
        shot = await runtime.observe()
        signal.throwIfAborted()
        if (!shot.missingFrames || retry === 2) break
      } catch (err) {
        if (signal.aborted || retry === 2) throw err
      }
      await runtime.pause(250)
    }
    if (!shot) throw new Error('Desktop capture failed.')
    const same = last && last.layout === shot.layout && similar(last.pixels, shot.pixels)
    if (shot.missingFrames && !feedback) feedback = { reason: 'unavailable', executed: last?.executed ?? 0 }
    if (same && !feedback && last && !last.wrote) feedback = { reason: 'unchanged', executed: last.executed }
    const data = await runtime.step({
      task, model, itemId: opts?.itemId, screenshot: shot.dataUrl, viewport: { width: shot.width, height: shot.height },
      previousResponseId, callId, history: history.slice(-12), feedback,
    }, signal)
    signal.throwIfAborted()
    if (!data || !Array.isArray(data.actions) || typeof data.done !== 'boolean') throw new Error('Invalid vision response.')
    previousResponseId = data.responseId
    callId = data.callId
    feedback = undefined
    if (runtime.layout() !== shot.layout) {
      feedback = { reason: 'changed', executed: 0 }
      if (++failures >= 3) throw new Error('The desktop keeps changing. Please pause other activity.')
      continue
    }
    if (data.done) {
      if (data.actions.length || !data.text?.trim()) throw new Error('No final response from the vision model.')
      return data.text
    }
    if (!validActions(data.actions, shot)) throw new Error('Invalid vision action. Batch was not executed.')
    // A wait or a trailing screenshot does not make a repeated edit different.
    const signature = JSON.stringify(data.actions.filter(a => a.type !== 'wait' && a.type !== 'screenshot'))
    const passive = data.actions.every(a => a.type === 'wait' || a.type === 'screenshot')
    idle = same && (passive || signature === last?.actions) ? idle + 1 : 0
    if (idle >= 2) throw new Error('Stopped after repeated actions with no visible progress.')
    if (same && signature === last?.actions && last.wrote) {
      throw new Error('Could not verify the last edit. Stopped before writing it twice.')
    }

    const stepSummary = typeof data.summary === 'string' ? data.summary.trim() : ''
    if (stepSummary) log(stepSummary, 'run')

    const executed: string[] = []
    for (const action of data.actions) {
      signal.throwIfAborted()
      if (action.type === 'screenshot') {
        feedback = { reason: 'observe', executed: executed.length }
        break
      }
      if (action.type !== 'wait' && runtime.layout() !== shot.layout) {
        feedback = { reason: 'changed', executed: executed.length }
        break
      }
      try {
        progress?.(turn, action, stepSummary)
        await runtime.execute(action, shot)
      } catch (err) {
        // Never automatically replay a command whose outcome is unknown.
        if (!(err instanceof ActionRejected) || signal.aborted) throw err
        feedback = { reason: 'rejected', executed: executed.length }
        log(err.message, 'err')
        break
      }
      signal.throwIfAborted()
      const label = formatActionLabel(action)
      log(formatLog ? formatLog.action(action) : label, 'done')
      executed.push(label)
      await runtime.pause(90)
    }
    failures = feedback?.reason === 'rejected' || (feedback?.reason === 'changed' && !executed.length) ? failures + 1 : 0
    if (failures >= 3) throw new Error('Could not target the requested control after three attempts.')
    last = {
      layout: shot.layout, pixels: shot.pixels, actions: signature, executed: executed.length,
      wrote: data.actions.slice(0, executed.length).some(a => a.type === 'type'),
    }
    history.push(`Turn ${turn}: ${executed.join(' → ') || 'No actions'}${feedback ? ' [' + feedback.reason + ']' : ''}`)
    await runtime.pause(320)
  }
  throw new Error(`Stopped at the ${MAX_TURNS}-turn limit. Result not verified.`)
}
