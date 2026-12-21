let brake = { start: 0, length: 1, gain: 0 }
const aim = { x: 0, y: 0, toX: 0, toY: 0, at: -1 }

export function accelerateSea() {
  brake = { start: performance.now(), length: 2400, gain: 4 }
}

export function seaTime(now: number) {
  const progress = Math.min(1, Math.max(0, (now - brake.start) / brake.length))
  return now / 1000 + 18 + (brake.gain * brake.length / 3000) * (1 - (1 - progress) ** 3)
}

export function moveSeaPointer(event: PointerEvent) {
  aim.toX = (event.clientX / innerWidth) * 2 - 1
  aim.toY = 1 - (event.clientY / innerHeight) * 2
}

export function seaPointer(now: number) {
  if (now !== aim.at) {
    aim.at = now
    aim.x += (aim.toX - aim.x) * 0.06
    aim.y += (aim.toY - aim.y) * 0.06
  }
  return aim
}
