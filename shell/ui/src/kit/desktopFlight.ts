import { accelerateSea } from './seaMotion'
import './desktopFlight.css'

const settle = 'cubic-bezier(.16, 1, .3, 1)'
const interruptEvents = ['pointerdown', 'keydown', 'resize'] as const
const samples = (frame: (t: number) => Keyframe) => Array.from({ length: 49 }, (_, index) => frame(index / 48))
const center = (box: DOMRect) => ({ x: box.left + box.width / 2, y: box.top + box.height / 2 })
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

function listenForInterrupt(stop: () => void) {
  for (const name of interruptEvents) window.addEventListener(name, stop, { once: true, capture: true })
  return () => {
    for (const name of interruptEvents) window.removeEventListener(name, stop, true)
  }
}

export function playSignInEntrance(page: HTMLElement) {
  const ring = page.querySelector<HTMLElement>('.wd-orb')
  if (!ring || reducedMotion()) return

  const from = center(ring.getBoundingClientRect())
  const dx = innerWidth / 2 - from.x
  const dy = innerHeight * 0.53 - from.y
  accelerateSea()
  page.dataset.flight = 'arriving'
  ring.animate(samples((t) => {
    const near = 1 / (1 + 23 * (1 - t) ** 2.6)
    return {
      transform: `translate(${dx * (1 - near)}px, ${dy * (1 - near)}px) scale(${near}) rotate(${-200 * (1 - t) ** 3}deg)`,
      opacity: Math.min(1, t * 5),
    }
  }), { duration: 1600, delay: 150, fill: 'backwards' })
  const animations = page.getAnimations({ subtree: true })
    .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)

  let finished = false
  function finish() {
    if (finished) return
    finished = true
    unlisten()
    delete page.dataset.flight
    for (const animation of animations) animation.cancel()
  }
  const unlisten = listenForInterrupt(finish)
  void Promise.allSettled(animations.map((animation) => animation.finished)).then(finish)
  return finish
}

export function playDesktopEntrance(desktop: HTMLElement, signInLayer: HTMLElement | null, removeSignIn: () => void) {
  if (reducedMotion()) {
    if (signInLayer) removeSignIn()
    return
  }

  let stopped = false
  let floatingRing: HTMLElement | null = null
  const ring = signInLayer?.querySelector<HTMLElement>('.wd-orb')
  const animations = new Set<Animation>()
  const play = (element: Element, keyframes: Keyframe[] | PropertyIndexedKeyframes, duration: number, delay = 0, easing = settle, fill: FillMode = 'backwards') => {
    const animation = element.animate(keyframes, { duration, delay, easing, fill })
    animations.add(animation)
    return animation.finished
  }

  function stop() {
    if (stopped) return
    dispose()
    if (signInLayer) removeSignIn()
  }
  function dispose() {
    if (stopped) return
    stopped = true
    unlisten()
    floatingRing?.remove()
    if (ring) ring.style.visibility = ''
    delete desktop.dataset.unlock
    for (const animation of animations) animation.cancel()
  }
  const unlisten = listenForInterrupt(stop)

  async function start() {
    if (ring) {
      await play(ring, { rotate: ['0deg', '360deg'] }, 1000, 0, 'cubic-bezier(.45, 0, .55, 1)')
      if (stopped || !signInLayer?.isConnected) return
      const box = ring.getBoundingClientRect()
      floatingRing = document.createElement('span')
      floatingRing.className = 'wd-orb desktop-flight-ring'
      floatingRing.setAttribute('aria-hidden', 'true')
      Object.assign(floatingRing.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` })
      document.body.append(floatingRing)
      ring.style.visibility = 'hidden'
    }

    const moves: Promise<unknown>[] = []
    if (signInLayer) {
      moves.push(play(signInLayer, { opacity: [1, 0] }, 200, 0, 'ease', 'forwards').then(removeSignIn))
    }
    const mark = desktop.querySelector<HTMLElement>(desktop.classList.contains('is-mobile')
      ? '#mbar [data-m="ai"] .ring'
      : '#apps .is-ring .ring')
    if (floatingRing) {
      const floating = floatingRing
      if (mark?.getClientRects().length) {
        const origin = floating.getBoundingClientRect()
        const destination = mark.getBoundingClientRect()
        const from = center(origin), to = center(destination)
        const dx = to.x - from.x, dy = to.y - from.y
        const scale = destination.width / origin.width
        moves.push(play(floating, samples((t) => {
          const u = t * t * (3 - 2 * t)
          const x = u * dx
          const y = 2 * u * (1 - u) * dy * 0.75 + u * u * dy
          return {
            transform: `translate(${x}px, ${y}px) scale(${1 + (scale - 1) * u})`,
            opacity: t < 0.85 ? 1 : (1 - t) / 0.15,
          }
        }), 800, 0, 'linear', 'forwards').then(() => {
          floating.remove()
          return play(mark.closest('.ic') ?? mark, { scale: [1, 1.16, 1] }, 320, 0, 'ease-out')
        }))
      } else {
        moves.push(play(floating, { opacity: [1, 0] }, 200, 0, 'ease', 'forwards').then(() => floating.remove()))
      }
    }

    const midX = innerWidth / 2
    const midY = innerHeight / 2
    const reach = Math.max(1, Math.hypot(midX, midY))
    desktop.dataset.unlock = ''
    for (const icon of desktop.querySelectorAll('#icons .di')) {
      const position = center(icon.getBoundingClientRect())
      const dx = position.x - midX, dy = position.y - midY
      // Individual transforms leave the icon grid's positioning and drag transform intact.
      moves.push(play(icon, [
        { translate: `${dx * 0.7}px ${dy * 0.7}px`, scale: 1.7, opacity: 0 },
        { opacity: 1, offset: 0.5 },
        { translate: '0px 0px', scale: 1, opacity: 1 },
      ], 950, 120 + Math.hypot(dx, dy) / reach * 260))
    }
    for (const bar of desktop.querySelectorAll('#bar, #mbar')) {
      if (bar.getClientRects().length) moves.push(play(bar, { translate: ['0 100%', '0 0'] }, 800, 260))
    }
    for (const win of desktop.querySelectorAll('#layer .win')) {
      if (win.getClientRects().length) moves.push(play(win, { opacity: [0, 1], scale: [1.08, 1] }, 700, 320))
    }
    const wallpaper = desktop.querySelector('#wall')
    if (wallpaper && !signInLayer) moves.push(play(wallpaper, { opacity: [0, 1] }, 500, 0, 'linear'))
    await Promise.allSettled(moves)
  }

  void start().then(stop, stop)
  return dispose
}
