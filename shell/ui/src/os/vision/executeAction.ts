import { ActionRejected, desktopLayout, sendIframeCuaAction } from './captureDesktop'

import type { VisionAction } from '@wandesk/shared/vision'
export type { VisionAction } from '@wandesk/shared/vision'

export interface CursorFeedback {
  moveTo: (x: number, y: number) => void
  rippleAt: (x: number, y: number, kind?: 'click' | 'dblclick') => void
  touchApp?: (appId: string) => void
}

function reportAppFromEl(el: Element | null | undefined, cursor: CursorFeedback) {
  const appId = el?.closest?.<HTMLElement>('[data-app-id]')?.dataset.appId
  if (appId) cursor.touchApp?.(appId)
}

const KEY_MAP: Record<string, string> = {
  enter: 'Enter', return: 'Enter', tab: 'Tab', esc: 'Escape', escape: 'Escape',
  backspace: 'Backspace', delete: 'Delete', space: ' ',
  up: 'ArrowUp', arrowup: 'ArrowUp', down: 'ArrowDown', arrowdown: 'ArrowDown',
  left: 'ArrowLeft', arrowleft: 'ArrowLeft', right: 'ArrowRight', arrowright: 'ArrowRight',
  home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown',
  ctrl: 'Control', control: 'Control', cmd: 'Meta', meta: 'Meta', super: 'Meta',
  alt: 'Alt', option: 'Alt', shift: 'Shift',
}

function normKey(raw: string): string {
  return KEY_MAP[raw.toLowerCase()] || raw
}

// Models frequently use Windows editing conventions on a Mac or vice versa.
// Keep platform-specific combinations (Control+click, AltGr, etc.) intact.
export function editingKeys(keys: string[], platform: string) {
  const normalized = keys.map(normKey)
  const primary = normalized.filter(k => k === 'Meta' || k === 'Control')
  const main = normalized.filter(k => !['Control', 'Meta', 'Shift'].includes(k))
  if (primary.length !== 1 || main.length !== 1 || !/^[abcfiopsuvxyz]$/i.test(main[0])) return normalized
  const mac = /Mac|iPhone|iPad|iPod/.test(platform)
  if (mac && primary[0] === 'Control' && main[0].toLowerCase() === 'y' && keys.length === 2) return ['Meta', 'Shift', 'z']
  return normalized.map(k => k === primary[0] ? (mac ? 'Meta' : 'Control') : k)
}

// Hit-test the whole desktop, including popovers and dialogs above frames.
function elementAtIgnoringHud(x: number, y: number): HTMLElement {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el instanceof HTMLElement && !el.closest('[data-vision-hud]')) return el
  }
  throw new ActionRejected('The point is outside the desktop.')
}

function findTopIframeAt(x: number, y: number, frames?: Set<HTMLIFrameElement>) {
  const iframe = elementAtIgnoringHud(x, y)
  if (!(iframe instanceof HTMLIFrameElement)) return null
  if (frames && !frames.has(iframe)) throw new ActionRejected('The app was not visible in this screenshot. Wait for a new view.')
  return { iframe, rect: iframe.getBoundingClientRect() }
}

function dispatchHostPointer(el: HTMLElement, type: string, x: number, y: number, button = 0, detail = 1, buttons = 1) {
  const init: PointerEventInit = {
    bubbles: true,
    cancelable: true,
    composed: true,
    clientX: x,
    clientY: y,
    button,
    buttons,
    detail,
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
  }
  try { el.dispatchEvent(new PointerEvent(type, init)) } catch {}
  try { el.dispatchEvent(new MouseEvent(type.replace('pointer', 'mouse'), init)) } catch {}
}

function typeIntoHostActive(text: string) {
  const el = document.activeElement as HTMLElement | null
  if (el && !el.closest('[data-vision-hud]') && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
    const inp = el as HTMLInputElement | HTMLTextAreaElement
    if (inp.disabled || inp.readOnly || inp.type === 'password' || inp.selectionStart === null) throw new ActionRejected('Cannot type in this field.')
    const start = inp.selectionStart ?? inp.value.length
    const end = inp.selectionEnd ?? inp.value.length
    const next = inp.value.slice(0, start) + text + inp.value.slice(end)
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
    if (setter) setter.call(inp, next)
    else inp.value = next
    try { inp.setSelectionRange(start + text.length, start + text.length) } catch {}
    inp.dispatchEvent(new Event('input', { bubbles: true }))
    return
  }
  if (el?.isContentEditable && document.execCommand('insertText', false, text)) return
  throw new ActionRejected('No editable field is focused. Click the text area first.')
}

export class DesktopActionExecutor {
  private activeIframe: HTMLIFrameElement | null = null

  constructor(private readonly signal?: AbortSignal) {}

  private async pause(ms: number) {
    await new Promise((resolve) => setTimeout(resolve, ms))
    this.signal?.throwIfAborted()
  }

  private activate(iframe: HTMLIFrameElement, x: number, y: number) {
    // Raising a window in React does not give its cross-origin document keyboard focus.
    // The parent can focus the frame even after the original Run click has expired.
    iframe.closest('.win')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y }))
    iframe.focus({ preventScroll: true })
    if (document.activeElement !== iframe) throw new ActionRejected('Could not focus the app window.')
    this.activeIframe = iframe
  }

  async execute(act: VisionAction, scale: number, cursor: CursorFeedback, frames?: Set<HTMLIFrameElement>, layout?: string): Promise<void> {
    this.signal?.throwIfAborted()
    const checkLayout = () => {
      if (layout !== undefined && layout !== desktopLayout()) throw new ActionRejected('The desktop changed while moving the pointer.')
    }
    const toCssX = (v?: number) => Math.round((Number(v) || 0) / (scale || 1))
    const toCssY = (v?: number) => Math.round((Number(v) || 0) / (scale || 1))

    const native=window.wandeskShell?.vision
    if(native){
      checkLayout()
      const point=(p:{x:number,y:number})=>({x:toCssX(p.x),y:toCssY(p.y)})
      const coords=act.x===undefined?{}:{x:toCssX(act.x),y:toCssY(act.y)}
      if(coords.x!==undefined&&coords.y!==undefined){
        cursor.moveTo(coords.x,coords.y)
        reportAppFromEl(elementAtIgnoringHud(coords.x,coords.y),cursor)
        if(act.type.includes('click'))cursor.rippleAt(coords.x,coords.y)
      }
      await native.act({...act,...coords,path:act.path?.map(point)})
      return
    }
    if (act.type === 'screenshot') return
    if (act.type === 'wait') {
      await this.pause(Math.min(Number(act.ms) || 700, 3000))
      return
    }

    if (act.type === 'type' || act.type === 'keypress') {
      const keys = act.type === 'keypress' ? editingKeys(act.keys || [], navigator.platform || navigator.userAgent) : undefined
      if (this.activeIframe) {
        if ((frames && !frames.has(this.activeIframe)) || !this.activeIframe.isConnected || document.activeElement !== this.activeIframe) {
          throw new ActionRejected('The app lost focus. Click the target again before typing.')
        }
        reportAppFromEl(this.activeIframe, cursor)
        await sendIframeCuaAction(this.activeIframe, keys ? { type: 'keypress', keys } : { type: 'type', text: act.text })
        return
      }
      reportAppFromEl(document.activeElement, cursor)
      if (act.type === 'type') {
        typeIntoHostActive(String(act.text || ''))
      } else if (keys) {
        const mods = {
          ctrlKey: keys.includes('Control'),
          metaKey: keys.includes('Meta'),
          shiftKey: keys.includes('Shift'),
          altKey: keys.includes('Alt'),
        }
        const mainKey = keys.find((k) => !['Control', 'Meta', 'Shift', 'Alt'].includes(k)) || keys[0] || ''
        if (mainKey) {
          const target = (document.activeElement as HTMLElement) || document.body
          if (target.closest('[data-vision-hud]') || target instanceof HTMLIFrameElement) {
            throw new ActionRejected('Click the target before sending a shortcut.')
          }
          const unhandled = target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: mainKey, ...mods }))
          if (unhandled && document.activeElement === target && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
            if ((mods.ctrlKey || mods.metaKey) && mainKey.toLowerCase() === 'a') target.select()
            else if (!mods.ctrlKey && !mods.metaKey && !mods.altKey && !target.readOnly && target.type !== 'password') {
              if (mainKey === 'Enter' && target instanceof HTMLTextAreaElement) typeIntoHostActive('\n')
              if (mainKey === 'Backspace' || mainKey === 'Delete') {
                document.execCommand(mainKey === 'Backspace' ? 'delete' : 'forwardDelete')
              }
            }
          }
          target.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, cancelable: true, key: mainKey, ...mods }))
        }
      }
      return
    }

    if (act.type === 'drag' && Array.isArray(act.path) && act.path.length >= 2) {
      const cssPath = act.path.map((p) => ({ x: toCssX(p.x), y: toCssY(p.y) }))
      const p0 = cssPath[0]
      const pn = cssPath[cssPath.length - 1]
      cursor.moveTo(p0.x, p0.y)
      await this.pause(100)
      checkLayout()
      const hit = findTopIframeAt(p0.x, p0.y, frames)
      cursor.moveTo(pn.x, pn.y)
      if (hit) {
        this.activate(hit.iframe, p0.x, p0.y)
        reportAppFromEl(hit.iframe, cursor)
        await sendIframeCuaAction(hit.iframe, {
          type: 'drag',
          path: cssPath.map((p) => ({ x: Math.round(p.x - hit.rect.left), y: Math.round(p.y - hit.rect.top) })),
        })
      } else {
        this.activeIframe = null
        const el0 = elementAtIgnoringHud(p0.x, p0.y)
        reportAppFromEl(el0, cursor)
        dispatchHostPointer(el0, 'pointerdown', p0.x, p0.y, 0, 1, 1)
        for (let i = 1; i < cssPath.length; i++) {
          dispatchHostPointer(el0, 'pointermove', cssPath[i].x, cssPath[i].y, 0, 0, 1)
        }
        dispatchHostPointer(el0, 'pointerup', pn.x, pn.y, 0, 1, 0)
      }
      return
    }

    const x = toCssX(act.x)
    const y = toCssY(act.y)
    cursor.moveTo(x, y)
    await this.pause(act.type === 'move' ? 70 : 100)
    checkLayout()

    if (act.type === 'click' || act.type === 'double_click') {
      cursor.rippleAt(x, y, act.type === 'double_click' ? 'dblclick' : 'click')
    }

    const hit = findTopIframeAt(x, y, frames)
    if (hit) {
      if (act.type === 'click' || act.type === 'double_click') this.activate(hit.iframe, x, y)
      reportAppFromEl(hit.iframe, cursor)
      const rx = Math.round(x - hit.rect.left)
      const ry = Math.round(y - hit.rect.top)
      await sendIframeCuaAction(hit.iframe, { ...act, x: rx, y: ry })
      return
    }

    // Host desktop shell interaction (desktop icons, taskbar, window titlebars, native apps)
    if (act.type === 'click' || act.type === 'double_click') this.activeIframe = null
    const el = elementAtIgnoringHud(x, y)
    reportAppFromEl(el, cursor)
    const btn = act.button === 'right' ? 2 : act.button === 'middle' ? 1 : 0

    if (act.type === 'move') {
      dispatchHostPointer(el, 'pointermove', x, y, 0, 0, 0)
    } else if (act.type === 'scroll') {
      const dx = act.scroll_x || 0
      const dy = act.scroll_y || 0
      const wheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: x, clientY: y, deltaX: dx, deltaY: dy })
      if (el.dispatchEvent(wheel)) {
        for (let node: HTMLElement | null = el; node; node = node.parentElement) {
          const style = getComputedStyle(node)
          if ((dy && /auto|scroll/.test(style.overflowY) && node.scrollHeight > node.clientHeight) ||
              (dx && /auto|scroll/.test(style.overflowX) && node.scrollWidth > node.clientWidth)) {
            node.scrollBy(dx, dy)
            break
          }
        }
      }
    } else if (act.type === 'click' || act.type === 'double_click') {
      dispatchHostPointer(el, 'pointerdown', x, y, btn, 1, 1)
      const focusable = el.closest<HTMLElement>('input, textarea, button, a[href], [tabindex]')
      if (focusable) focusable.focus({ preventScroll: true })
      dispatchHostPointer(el, 'pointerup', x, y, btn, 1, 0)
      if (btn === 2) {
        el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }))
      } else {
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: btn, detail: 1 }))
        if (act.type === 'double_click') {
          dispatchHostPointer(el, 'pointerdown', x, y, btn, 2, 1)
          dispatchHostPointer(el, 'pointerup', x, y, btn, 2, 0)
          el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: btn, detail: 2 }))
          el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: btn, detail: 2 }))
        }
      }
    }
  }
}

export function formatActionLabel(act: VisionAction): string {
  switch (act.type) {
    case 'screenshot': return 'Inspect screen'
    case 'click': return `Click (${act.x}, ${act.y})`
    case 'double_click': return `Double-click (${act.x}, ${act.y})`
    case 'move': return `Move (${act.x}, ${act.y})`
    case 'drag': return 'Drag'
    case 'scroll': return 'Scroll'
    case 'type': return `Type "${String(act.text || '').slice(0, 22)}"`
    case 'keypress': return `Key ${(act.keys || []).join('+')}`
    case 'wait': return 'Wait'
    default: return act.type
  }
}
