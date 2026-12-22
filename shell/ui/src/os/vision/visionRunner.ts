import { validActions, type VisionAction } from '@wandesk/shared/vision'
import { ActionRejected, captureDesktopScreenshot, desktopLayout, type CapturedDesktop } from './captureDesktop'
import { DesktopActionExecutor, type CursorFeedback } from './executeAction'

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function observeWithRetry(signal: AbortSignal): Promise<CapturedDesktop> {
  let shot: CapturedDesktop | undefined
  for (let retry = 0; retry < 3; retry++) {
    signal.throwIfAborted()
    try {
      shot = await captureDesktopScreenshot()
      signal.throwIfAborted()
      if (!shot.missingFrames || retry === 2) break
    } catch (err) {
      if (signal.aborted || retry === 2) throw err
    }
    await delay(250)
  }
  if (!shot) throw new Error('Desktop capture failed.')
  return shot
}

export async function runDesktopVisionScreenshot(signal: AbortSignal) {
  const shot = await observeWithRetry(signal)
  return {
    ok: true,
    width: shot.width,
    height: shot.height,
    missing_frames: shot.missingFrames,
    dataUrl: shot.dataUrl,
  }
}

export async function runDesktopVisionActions(
  actions: VisionAction[],
  signal: AbortSignal,
  cursor?: CursorFeedback,
) {
  const before = await observeWithRetry(signal)
  if (!validActions(actions, before)) {
    return {
      ok: false,
      error: 'Invalid vision action or coordinates out of viewport bounds. Batch was not executed.',
      width: before.width,
      height: before.height,
    }
  }
  if (desktopLayout() !== before.layout) {
    const after = await observeWithRetry(signal)
    return {
      ok: true,
      executed: 0,
      reason: 'changed',
      width: after.width,
      height: after.height,
      missing_frames: after.missingFrames,
      dataUrl: after.dataUrl,
    }
  }

  const executor = new DesktopActionExecutor(signal)
  const noopCursor: CursorFeedback = cursor || {
    moveTo: () => {},
    rippleAt: () => {},
  }

  let executed = 0
  let reason: string | undefined
  for (let i = 0; i < actions.length; i++) {
    signal.throwIfAborted()
    const act = actions[i]
    if (act.type === 'screenshot') {
      executed++
      if (i < actions.length - 1) reason = 'observe'
      break
    }
    if (i > 0 && desktopLayout() !== before.layout) {
      reason = 'changed'
      break
    }
    try {
      await executor.execute(act, before.scale, noopCursor, before.frames, before.layout)
    } catch (err) {
      if (err instanceof ActionRejected) {
        reason = 'rejected'
        break
      }
      throw err
    }
    executed++
    if (i < actions.length - 1) {
      if (desktopLayout() !== before.layout) {
        reason = 'changed'
        break
      }
      await delay(120)
    }
  }

  signal.throwIfAborted()
  await delay(420)
  signal.throwIfAborted()
  const after = await observeWithRetry(signal)
  if (after.missingFrames && !reason) reason = 'unavailable'

  return {
    ok: true,
    executed,
    ...(reason ? { reason } : {}),
    width: after.width,
    height: after.height,
    missing_frames: after.missingFrames,
    dataUrl: after.dataUrl,
  }
}
