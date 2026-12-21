export function wallpaperMotion(ageMs: number) {
  const duration = 4000
  const t = Math.min(1, Math.max(0, ageMs / duration))
  // Integrate the smoothstep velocity so the desktop inherits the sign-in speed.
  const speed = 1 - t * t * (3 - 2 * t)
  const elapsed = duration * (t - t ** 3 + 0.5 * t ** 4)
  return { elapsed, speed }
}
