import { useEffect, useRef, useState } from 'react'
import { wallpaperMotion } from '../kit/wallpaperMotion'

interface SingularityWallpaperProps {
  paused: boolean
  fallbackArt: string
}

const VERT_SRC = `#version 300 es
in vec2 p;
void main(){ gl_Position = vec4(p, 0., 1.); }
`

// 引力透镜黑洞（源自 landing-teaser/1-singularity.html，构图微偏中右以避开左上桌面图标）
const SINGULARITY_FRAG = `#version 300 es
precision highp float;
uniform vec2 R;
uniform float T;
uniform vec2 M;
out vec4 O;
const vec3 BR[6]=vec3[6](
  vec3(.545,.361,1.),vec3(.310,.545,1.),vec3(.184,.776,1.),
  vec3(.482,.890,.769),vec3(1.,.702,.420),vec3(1.,.435,.659)
);
vec3 brand(float t){
  t=fract(t)*6.;
  int i=min(int(t),5);
  float f=t-float(i);
  f=f*f*(3.-2.*f);
  return mix(BR[i],BR[(i+1)%6],f);
}
float h11(float n){return fract(sin(n*127.1)*43758.5453);}
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1.,0.)),f.x),mix(h21(i+vec2(0.,1.)),h21(i+vec2(1.,1.)),f.x),f.y);
}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
vec3 grade(vec3 c){c=1.-exp(-c);return c+(h21(gl_FragCoord.xy+fract(T))-.5)/255.;}
const float RIN=2.4,ROUT=9.5;
vec3 stars(vec3 d,float n,float keep){
  vec3 q=d*n,id=floor(q),f=fract(q)-.5;
  float h=h21(id.xy+id.z*31.7);
  float s=smoothstep(.11,0.,length(f))*step(keep,h);
  return s*mix(vec3(.62,.76,1.),vec3(1.,.9,.82),h11(h*91.))*(.35+.65*h11(h*13.));
}
vec3 traceRay(vec2 uv,float pitch,float yaw){
  vec3 ro=vec3(0.,0.,-22.5);
  vec3 rd=normalize(vec3(uv,1.6));
  ro.yz*=rot(pitch);rd.yz*=rot(pitch);
  ro.xz*=rot(yaw);rd.xz*=rot(yaw);

  vec3 p=ro,v=rd,c=cross(p,v),col=vec3(0.);
  float h2=dot(c,c),al=0.,glow=0.,minR=99.;
  for(int i=0;i<144;i++){
    float r2=dot(p,p),r=sqrt(r2);
    minR=min(minR,r);
    if(r<1.01)break;
    if(r>34.&&dot(p,v)>0.)break;
    float dt=.048*r+.008;
    v-=1.5*h2*p/(r2*r2*r)*dt;
    vec3 n=p+v*dt;
    if(p.y*n.y<0.){
      vec3 q=mix(p,n,p.y/(p.y-n.y));
      float rr=length(q.xz),x=(rr-RIN)/(ROUT-RIN);
      if(x>0.&&x<1.){
        float a=atan(q.z,q.x);
        float prof=smoothstep(0.,.05,x)*pow(1.-x,1.8);
        float rings=.45+.55*vn(vec2(rr*4.2,7.3));
        float fine=.6+.4*vn(vec2(rr*13.-T*.15,3.*cos(a-T*.05)));
        float arms=.62+.38*sin(a*2.+rr*1.1-T*.35);
        vec3 tg=normalize(vec3(-q.z,0.,q.x));
        float dop=pow(1.+.6*dot(tg,-normalize(v)),3.);
        vec3 tint=mix(vec3(1.,.97,.93),brand(.78+x*.55+.03*sin(a+T*.1)),smoothstep(0.,.2,x));
        float e=prof*rings*fine*arms*dop;
        col+=(1.-al)*tint*e*2.7;
        al+=(1.-al)*clamp(e*1.2,0.,.92);
      }
    }
    glow+=dt/(r2*r2);
    p=n;
  }
  // 用最小距离做亚像素平滑羽化，消除视界 0/1 硬切锯齿
  float vis=smoothstep(1.01,1.11,minR);
  if(vis>0.001){
    vec3 d=normalize(v);
    col+=(1.-al)*vis*(stars(d,46.,.8)+stars(d,97.,.86)*.55);
    col+=(1.-al)*vis*brand(.9+.08*sin(T*.07))*min(glow,3.2)*.52;
  }
  return col;
}
void main(){
  float asp=max(1.,.9*R.y/R.x);
  mat2 tilt=rot(.13);
  vec2 uv=(gl_FragCoord.xy-.5*R)/R.y*asp;
  uv.x-=.12;
  uv.y-=.02;
  uv*=tilt;
  float pitch=.11+M.y*.025;
  float yaw=M.x*.07+T*.008;

  // 仅在黑洞内圈视界环带触发 2×2 旋转网格超采样，其余区域单次采样零额外开销
  float rad=length(uv);
  vec3 col;
  if(rad>.14&&rad<.36){
    vec2 px=vec2(asp/R.y);
    col=.25*(
      traceRay(uv+tilt*(vec2(-.35,-.15)*px),pitch,yaw)+
      traceRay(uv+tilt*(vec2(.35,.15)*px),pitch,yaw)+
      traceRay(uv+tilt*(vec2(.15,-.35)*px),pitch,yaw)+
      traceRay(uv+tilt*(vec2(-.15,.35)*px),pitch,yaw)
    );
  }else{
    col=traceRay(uv,pitch,yaw);
  }
  O=vec4(grade(col*1.12),1.);
}
`

function compileProgram(gl: WebGL2RenderingContext, vsrc: string, fsrc: string) {
  const mk = (type: number, src: string) => {
    const s = gl.createShader(type)
    if (!s) return null
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) return s
    gl.deleteShader(s)
    return null
  }
  const vs = mk(gl.VERTEX_SHADER, vsrc)
  const fs = mk(gl.FRAGMENT_SHADER, fsrc)
  if (!vs || !fs) return null
  const pg = gl.createProgram()
  if (!pg) return null
  gl.attachShader(pg, vs)
  gl.attachShader(pg, fs)
  gl.linkProgram(pg)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (gl.getProgramParameter(pg, gl.LINK_STATUS)) return pg
  gl.deleteProgram(pg)
  return null
}

export function SingularityWallpaper({ paused, fallbackArt }: SingularityWallpaperProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
    })
    const pg = gl ? compileProgram(gl, VERT_SRC, SINGULARITY_FRAG) : null
    if (!gl || !pg) {
      setFailed(true)
      return
    }

    gl.useProgram(pg)
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const at = gl.getAttribLocation(pg, 'p')
    gl.enableVertexAttribArray(at)
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0)

    const uR = gl.getUniformLocation(pg, 'R')
    const uT = gl.getUniformLocation(pg, 'T')
    const uM = gl.getUniformLocation(pg, 'M')

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const SCALE = 1.0
    const MAX_DPR = 1.5
    const FRAME_MS = 50 // ~20fps：吸积盘极慢流转依然丝滑，GPU 负载降低 ~75%

    let W = 0
    let H = 0
    let mx = 0
    let my = 0
    let tx = 0
    let ty = 0
    let raf = 0
    let lastDraw = 0
    let renderedOnce = false
    const start = performance.now()

    const fit = () => {
      const d = Math.min(window.devicePixelRatio || 1, MAX_DPR) * SCALE
      const w = Math.max(1, Math.round(canvas.clientWidth * d))
      const h = Math.max(1, Math.round(canvas.clientHeight * d))
      if (w !== W || h !== H) {
        W = canvas.width = w
        H = canvas.height = h
        gl.viewport(0, 0, W, H)
      }
    }

    const drawFrame = (now: number) => {
      raf = 0
      const { elapsed, speed } = wallpaperMotion(reducedMotion ? 0 : now - start)
      const moving = !reducedMotion && speed > 0
      if (moving) raf = requestAnimationFrame(drawFrame)
      else window.removeEventListener('pointermove', onPointerMove)

      // Always draw the last frame, even when it falls between frame intervals.
      if (renderedOnce && moving && (pausedRef.current || now - lastDraw < FRAME_MS)) return
      lastDraw = now
      fit()
      mx += (tx - mx) * 0.06
      my += (ty - my) * 0.06
      gl.uniform2f(uR, W, H)
      gl.uniform1f(uT, 20 + elapsed / 1000)
      gl.uniform2f(uM, mx * speed, my * speed)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      renderedOnce = true
    }

    const onPointerMove = (e: PointerEvent) => {
      tx = (e.clientX / window.innerWidth) * 2 - 1
      ty = 1 - (e.clientY / window.innerHeight) * 2
    }
    const resize = new ResizeObserver(() => {
      renderedOnce = false
      if (!raf) raf = requestAnimationFrame(drawFrame)
    })
    resize.observe(canvas)
    if (!reducedMotion) window.addEventListener('pointermove', onPointerMove, { passive: true })
    raf = requestAnimationFrame(drawFrame)

    return () => {
      resize.disconnect()
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', onPointerMove)
      gl.deleteBuffer(buf)
      gl.deleteProgram(pg)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }, [])

  if (failed) {
    return (
      <svg
        id="wall"
        viewBox="0 0 1600 1000"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: fallbackArt }}
      />
    )
  }

  return <canvas id="wall" ref={canvasRef} aria-hidden="true" />
}
