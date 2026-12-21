import { useEffect, useRef } from 'react'
import { wallpaperMotion } from './wallpaperMotion'
import { moveSeaPointer, seaPointer, seaTime } from './seaMotion'

// 登录页和桌面共用的云海。
const VERT = `#version 300 es
in vec2 p;
uniform float T;
uniform float B;
flat out vec4 camera;
void main(){
  float roll = B * 0.009 * sin(T * 0.21 + 0.6);
  float pitch = B * (0.016 * sin(T * 0.34) + 0.006 * sin(T * 0.61 + 1.7));
  float altitude = 1.0 + B * (0.11 * sin(T * 0.34 - 1.57) + 0.04 * sin(T * 0.61 + 0.13));
  camera = vec4(cos(roll), sin(roll), pitch, altitude);
  gl_Position = vec4(p, 0., 1.);
}`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2 R;
uniform float T;
uniform vec2 M;
uniform float HZ;
flat in vec4 camera;
out vec4 O;

float h21(vec2 p){
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vn(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(
    mix(h21(i), h21(i + vec2(1., 0.)), f.x),
    mix(h21(i + vec2(0., 1.)), h21(i + vec2(1., 1.)), f.x),
    f.y
  );
}
float fbm(vec2 p){
  float v = 0., a = .5;
  mat2 m = mat2(.8, -.6, .6, .8);
  for(int i = 0; i < 5; i++){
    v += a * vn(p);
    p = m * p * 2.02 + vec2(11.3, 7.1);
    a *= .5;
  }
  return v;
}
vec2 view(){
  vec2 p = mat2(camera.x, -camera.y, camera.y, camera.x) * ((gl_FragCoord.xy - 0.5 * R) / R.y);
  p.y -= camera.z + M.y * 0.02;
  p.x += M.x * 0.015;
  return p;
}
vec3 dither(vec3 c){ return c + (h21(gl_FragCoord.xy + fract(T)) - .5) / 255.; }

void main(){
  vec2 uv = gl_FragCoord.xy / R;
  vec2 p = view();
  vec2 u = vec2(p.x * R.y / R.x + 0.5, p.y + 0.5);

  float horizon = HZ;
  float dy = u.y - horizon;

  float isSea = 1.0 - smoothstep(-0.018, 0.012, dy);
  vec3 sky = vec3(0.);
  vec3 sea = vec3(0.);

  // Only the horizon blends both layers. Skip the hidden noise field elsewhere.
  if (isSea < 1.0) {
    float skyCloud = fbm(vec2(p.x * 1.3 + T * 0.018, p.y * 2.4 - T * 0.008));
    float skyCloud2 = fbm(vec2(p.x * 2.6 - T * 0.014 + skyCloud, p.y * 3.8));
    sky = mix(vec3(0.952, 0.958, 0.966), vec3(0.818, 0.865, 0.905), clamp(u.y * 1.15 - 0.15, 0.0, 1.0));
    sky = mix(sky, vec3(0.985, 0.982, 0.972), smoothstep(0.45, 0.85, skyCloud2) * 0.45);

    float sunGlow = exp(-length(u - vec2(0.72, 0.72)) * 2.2);
    sky += vec3(0.055, 0.045, 0.030) * sunGlow;

    float waveRidge = 0.042 * exp(-pow((u.x - 0.68) * 2.4, 2.0)) * (0.75 + 0.25 * sin(u.x * 9.0 - T * 0.15))
                    + 0.014 * fbm(vec2(u.x * 5.0 + T * 0.02, 1.0));
    float waveMask = smoothstep(waveRidge + 0.018, waveRidge - 0.008, dy) * smoothstep(-0.01, 0.005, dy);
    sky = mix(sky, vec3(0.745, 0.795, 0.842), waveMask * 0.62);
  }

  if (isSea > 0.0) {
    float depth = max(-dy, 0.002);
    vec2 wp = vec2(p.x / (depth * 2.4 + 0.12), 0.28 / (depth + 0.035)) * camera.w;
    float w1 = fbm(wp * vec2(0.55, 0.35) + vec2(T * 0.05, -T * 0.12));
    float w2 = fbm(wp * vec2(1.2, 0.8) + vec2(-T * 0.04 + w1 * 1.2, -T * 0.18));
    float swell = sin(wp.y * 1.6 - T * 0.55 + w1 * 3.2) * 0.5 + 0.5;
    float ripple = mix(w2, swell, 0.42);

    vec3 seaDeep = vec3(0.685, 0.752, 0.808);
    vec3 seaLit  = vec3(0.945, 0.955, 0.965);
    sea = mix(seaDeep, seaLit, smoothstep(0.25, 0.82, ripple));
    float shimmer = exp(-pow((u.x - 0.72) * 4.5, 2.0)) * smoothstep(0.55, 0.85, ripple) * smoothstep(0.0, 0.35, -dy);
    sea += vec3(0.16, 0.15, 0.13) * shimmer;
  }

  vec3 col = mix(sky, sea, isSea);
  float horizonMist = exp(-abs(dy) * 18.0);
  col = mix(col, vec3(0.948, 0.954, 0.960), horizonMist * 0.78);

  col = mix(col, vec3(0.940, 0.948, 0.958), exp(-length(uv - vec2(0.10, 0.82)) * 2.4) * 0.38);

  O = vec4(dither(clamp(col, 0.0, 1.0)), 1.0);
}`;

function mountSeaCanvas(canvas: HTMLCanvasElement, settle: boolean, isPaused: () => boolean): () => void {
  canvas.classList.remove('sea-off')
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'low-power' })
  if (!gl) {
    canvas.classList.add('sea-off')
    return () => {}
  }

  const compile = (type: number, src: string) => {
    const sh = gl.createShader(type)
    if (!sh) return null
    gl.shaderSource(sh, src)
    gl.compileShader(sh)
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh)
      return null
    }
    return sh
  }

  const vs = compile(gl.VERTEX_SHADER, VERT)
  const fs = compile(gl.FRAGMENT_SHADER, FRAG)
  if (!vs || !fs) {
    canvas.classList.add('sea-off')
    return () => {}
  }

  const pg = gl.createProgram()
  if (!pg) {
    canvas.classList.add('sea-off')
    return () => {}
  }
  gl.attachShader(pg, vs)
  gl.attachShader(pg, fs)
  gl.linkProgram(pg)
  if (!gl.getProgramParameter(pg, gl.LINK_STATUS)) {
    canvas.classList.add('sea-off')
    return () => {}
  }

  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.useProgram(pg)
  const at = gl.getAttribLocation(pg, 'p')
  gl.enableVertexAttribArray(at)
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0)

  const uR = gl.getUniformLocation(pg, 'R')
  const uT = gl.getUniformLocation(pg, 'T')
  const uM = gl.getUniformLocation(pg, 'M')
  const uB = gl.getUniformLocation(pg, 'B')
  const uH = gl.getUniformLocation(pg, 'HZ')

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const start = performance.now()
  let W = 0
  let H = 0
  let last = 0
  let seen = true
  let rafId = 0
  let alive = true

  const io = new IntersectionObserver((es) => {
    if (es[0]) seen = es[0].isIntersecting
    if (seen) schedule()
  })
  io.observe(canvas)

  // Each canvas may read the same frame while the desktop fades in above sign-in.
  const onMove = (event: PointerEvent) => moveSeaPointer(event)
  if (!still) window.addEventListener('pointermove', onMove, { passive: true })

  const schedule = () => {
    if (alive && !rafId) rafId = requestAnimationFrame(loop)
  }

  const loop = (now: number) => {
    rafId = 0
    if (!alive) return
    const motion = settle && !still ? wallpaperMotion(now - start) : undefined
    const speed = still ? 0 : motion?.speed ?? 1
    if (speed > 0) schedule()
    else window.removeEventListener('pointermove', onMove)
    if (!seen) return

    // The cloud and water fields are soft enough to render at one sample per CSS pixel.
    const d = Math.min((devicePixelRatio || 1) * 0.9, 1)
    const w = Math.max(1, Math.round(canvas.clientWidth * d))
    const h = Math.max(1, Math.round(canvas.clientHeight * d))
    if (w !== W || h !== H) {
      W = canvas.width = w
      H = canvas.height = h
      gl.viewport(0, 0, W, H)
    } else if (speed > 0 && (isPaused() || now - last < 1000 / 30 - 2)) {
      return
    }
    last = now
    const aim = seaPointer(now)
    gl.uniform2f(uR, W, H)
    gl.uniform1f(uT, still ? 18 : seaTime(motion ? start + motion.elapsed : now))
    gl.uniform2f(uM, aim.x * speed, aim.y * speed)
    gl.uniform1f(uB, still ? 0 : 1)
    gl.uniform1f(uH, 0.47)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  const resize = new ResizeObserver(schedule)
  resize.observe(canvas)
  schedule()

  return () => {
    alive = false
    cancelAnimationFrame(rafId)
    io.disconnect()
    resize.disconnect()
    if (!still) window.removeEventListener('pointermove', onMove)
    gl.deleteBuffer(buf)
    gl.deleteProgram(pg)
    gl.deleteShader(vs)
    gl.deleteShader(fs)
  }
}


export default function SeaCanvas({ className, paused = false, settle = false }: { className?: string; paused?: boolean; settle?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const pausedRef = useRef(paused)
  pausedRef.current = paused

  useEffect(() => {
    if (canvas.current) return mountSeaCanvas(canvas.current, settle, () => pausedRef.current)
  }, [settle])

  return <canvas ref={canvas} className={className} aria-hidden="true" />
}
