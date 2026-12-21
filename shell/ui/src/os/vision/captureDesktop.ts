// 全桌面实时合成截屏：壁纸 + 桌面壳（图标/任务栏/窗口标题栏）+ 各可见跨源应用 iframe 实时画面（按 z-index 合成）
// 自动排除 [data-vision-hud]（悬浮操控条与发光光标），零浏览器录屏授权弹窗。

export class ActionRejected extends Error {}

export interface CapturedDesktop {
  dataUrl: string
  width: number
  height: number
  scale: number
  pixels: Uint8ClampedArray
  missingFrames: number
  layout: string
  frames: Set<HTMLIFrameElement>
}

function requestIframeMessage<T>(
  iframe: HTMLIFrameElement,
  action: '__screenshot' | '__cua',
  args: Record<string, unknown>,
  timeoutMs = 2800,
): Promise<T | null> {
  return new Promise((resolve) => {
    const win = iframe.contentWindow
    if (!win) {
      resolve(null)
      return
    }
    const opaque = iframe.hasAttribute('sandbox') && !iframe.sandbox.contains('allow-same-origin')
    const origin = opaque ? 'null' : new URL(iframe.src, location.href).origin
    const callId = `vis_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    let settled = false
    const timer = window.setTimeout(() => {
      if (settled) return
      settled = true
      window.removeEventListener('message', onMsg)
      resolve(null)
    }, timeoutMs)

    function onMsg(ev: MessageEvent) {
      if (ev.source !== win || ev.origin !== origin) return
      const d = ev.data
      if (!d || d.__wandesk_run_res !== true || d.call_id !== callId) return
      if (settled) return
      settled = true
      clearTimeout(timer)
      window.removeEventListener('message', onMsg)
      resolve(d as T)
    }

    window.addEventListener('message', onMsg)
    try {
      win.postMessage({ __wandesk_run: true, call_id: callId, session_id: 'vision', action, args }, opaque ? '*' : origin)
    } catch {
      clearTimeout(timer)
      window.removeEventListener('message', onMsg)
      resolve(null)
    }
  })
}

export async function sendIframeCuaAction(
  iframe: HTMLIFrameElement,
  action: Record<string, unknown>,
): Promise<void> {
  const res = await requestIframeMessage<{ ok?: boolean; error?: { message?: string } }>(iframe, '__cua', action, 3500)
  if (!res) throw new Error('No response from the app. Check the result before retrying.')
  if (!res.ok) throw new ActionRejected(res.error?.message || 'The app rejected the action.')
}

function collectCssText(): string {
  const chunks: string[] = []
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules || [])) {
        chunks.push(rule.cssText)
      }
    } catch {}
  }
  return chunks
    .join('\n')
    .replace(/@font-face\s*\{[^}]*\}/g, '')
    .replace(/url\(\s*(['"]?)(?!data:|#)[^)]+\1\s*\)/gi, 'none')
}

function inlineImg(img: HTMLImageElement): string | null {
  try {
    if (!img.complete || img.naturalWidth <= 0) return null
    const c = document.createElement('canvas')
    c.width = img.naturalWidth
    c.height = img.naturalHeight
    const ctx = c.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(img, 0, 0)
    return c.toDataURL('image/png')
  } catch {
    return null
  }
}

// Keep app pixels in their real stacking contexts. Painting frames last
// covers native windows, menus and file pickers that are actually in front.
async function rasterizeShellDom(vw: number, vh: number, shots: Map<HTMLIFrameElement, string>): Promise<HTMLImageElement | null> {
  try {
    const clone = document.body.cloneNode(true) as HTMLElement
    const originals = document.body.querySelectorAll<HTMLElement>('*')
    clone.querySelectorAll<HTMLElement>('*').forEach((copy, index) => {
      const original = originals[index]
      if (original instanceof HTMLInputElement) {
        copy.setAttribute('value', original.type === 'password' ? '' : original.value)
        copy.toggleAttribute('checked', original.checked)
      } else if (original instanceof HTMLTextAreaElement) {
        copy.textContent = original.value
      }
      if (original.scrollTop || original.scrollLeft) {
        for (const child of copy.children) {
          if (child instanceof HTMLElement) child.style.translate = `${-original.scrollLeft}px ${-original.scrollTop}px`
        }
      }
    })
    const frames = document.body.querySelectorAll('iframe')
    clone.querySelectorAll('iframe').forEach((copy, i) => {
      const src = shots.get(frames[i])
      if (src) {
        const img = document.createElement('img')
        img.className = copy.className
        img.style.cssText = copy.style.cssText
        img.src = src
        img.dataset.frameShot = ''
        copy.replaceWith(img)
      } else {
        copy.remove()
      }
    })
    clone.querySelectorAll('[data-vision-hud], script, noscript, link[rel="stylesheet"]').forEach((el) => el.remove())

    const origImgs = Array.from(document.body.querySelectorAll('img'))
    const cloneImgs = Array.from(clone.querySelectorAll<HTMLImageElement>('img:not([data-frame-shot])'))
    // Map by src so cloned images inline cleanly even after removing HUD nodes
    const imgCache = new Map<string, string>()
    for (const o of origImgs) {
      if (o.src && !imgCache.has(o.src)) {
        const data = inlineImg(o)
        if (data) imgCache.set(o.src, data)
      }
    }
    for (const c of cloneImgs) {
      const inlined = imgCache.get(c.src) || imgCache.get(c.getAttribute('src') || '')
      if (inlined) c.setAttribute('src', inlined)
      else c.removeAttribute('src')
    }
    // Strip non-data url(...) in inline styles so SVG XML stays valid
    clone.querySelectorAll('[style]').forEach((el) => {
      const st = el.getAttribute('style')
      if (st && /url\(/i.test(st)) {
        el.setAttribute('style', st.replace(/url\(\s*(['"]?)(?!data:|#)[^)]+\1\s*\)/gi, 'none'))
      }
    })
    clone.querySelectorAll('canvas').forEach((c) => c.remove())

    const wrap = document.createElement('div')
    wrap.style.width = `${vw}px`
    wrap.style.height = `${vh}px`
    wrap.style.overflow = 'hidden'
    wrap.style.position = 'relative'
    const styleEl = document.createElement('style')
    styleEl.textContent = collectCssText() + '\n*, *::before, *::after { animation: none !important; transition: none !important; }'
    wrap.appendChild(styleEl)
    wrap.appendChild(clone)

    const xhtml = new XMLSerializer()
      .serializeToString(wrap)
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${vw}" height="${vh}"><foreignObject width="100%" height="100%">${xhtml}</foreignObject></svg>`
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    const img = await new Promise<HTMLImageElement | null>((resolve) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => resolve(null)
      el.src = dataUrl
    })
    if (!img) return null
    // Verify the SVG did not taint the canvas before compositing
    const probe = document.createElement('canvas')
    probe.width = 2
    probe.height = 2
    const pctx = probe.getContext('2d')
    if (pctx) {
      pctx.drawImage(img, 0, 0, 2, 2)
      probe.toDataURL('image/png')
    }
    return img
  } catch {
    return null
  }
}

// Focusing even the topmost window can increment its z-index. Only the
// actual stacking order, identity and geometry matter for targeting.
const layoutIds = new WeakMap<Element, number>()
let nextLayoutId = 0
function layoutId(element: Element) {
  if (!layoutIds.has(element)) layoutIds.set(element, ++nextLayoutId)
  return layoutIds.get(element)
}

export function desktopLayout(): string {
  const elements = document.querySelectorAll<HTMLElement>('.win:not(.min), .win:not(.min) iframe.win-frame, .pop.on, #ctx.on, [role="dialog"]:not([data-vision-hud])')
  const layers = Array.from(elements, element => {
    const r = element.getBoundingClientRect()
    const src = element instanceof HTMLIFrameElement ? element.src : ''
    return { z: Number(getComputedStyle(element).zIndex) || 0,
      bounds: [layoutId(element), src, r.x, r.y, r.width, r.height] }
  })
  return JSON.stringify([innerWidth, innerHeight, ...layers.sort((a,b) => a.z - b.z).map(l => l.bounds)])
}

export async function captureDesktopScreenshot(): Promise<CapturedDesktop> {
  const native = window.wandeskShell?.vision
  if(native){
    const layout=desktopLayout()
    const style=document.createElement('style')
    style.textContent='[data-vision-hud="1"]{visibility:hidden!important;opacity:0!important;transition:none!important}'
    document.head.append(style)
    const frame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
    try{
      await frame(); await frame()
      const shot=await native.capture()
      const img=new Image();img.src=shot.image;await img.decode()
      const c=document.createElement('canvas');c.width=128;c.height=80
      const ctx=c.getContext('2d')!;ctx.drawImage(img,0,0,128,80)
      if(layout!==desktopLayout())throw Error('Desktop moved')
      return {dataUrl:shot.image,width:img.width,height:img.height,scale:img.width/shot.width,
        pixels:ctx.getImageData(0,0,128,80).data,layout,missingFrames:0,frames:new Set<HTMLIFrameElement>()}
    }finally{requestAnimationFrame(()=>style.remove())}
  }
  const vw = Math.max(320, Math.round(window.innerWidth))
  const vh = Math.max(240, Math.round(window.innerHeight))
  const scale = Math.min(1, 1440 / Math.max(vw, vh))
  const outW = Math.round(vw * scale)
  const outH = Math.round(vh * scale)

  const canvas = document.createElement('canvas')
  canvas.width = outW
  canvas.height = outH
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)

  // 1. Wallpaper layer (SeaCanvas or solid fallback)
  const wallCanvas = document.querySelector<HTMLCanvasElement>('canvas.sea-canvas, #bg canvas, canvas')
  if (wallCanvas && wallCanvas.width > 0 && wallCanvas.height > 0 && wallCanvas.getBoundingClientRect().width > vw * 0.8) {
    try {
      ctx.drawImage(wallCanvas, 0, 0, vw, vh)
    } catch {
      ctx.fillStyle = '#dfe8f2'
      ctx.fillRect(0, 0, vw, vh)
    }
  } else {
    ctx.fillStyle = getComputedStyle(document.body).backgroundColor || '#dfe8f2'
    ctx.fillRect(0, 0, vw, vh)
  }

  const layout = desktopLayout()
  let requested = 0
  const shots = new Map<HTMLIFrameElement, string>()
  const frames = document.querySelectorAll<HTMLIFrameElement>('.win:not(.min) iframe.win-frame.ready')
  await Promise.all(Array.from(frames, async (iframe) => {
    const r = iframe.getBoundingClientRect()
    if (r.width < 1 || r.height < 1 || r.right <= 0 || r.bottom <= 0 || r.top >= vh || r.left >= vw) return
    requested++
    const res = await requestIframeMessage<{ ok?: boolean; result?: { dataUrl?: string } }>(
      iframe, '__screenshot',
      { viewport: true, maxWidth: Math.round(Math.max(r.width, r.height) * scale), quality: 0.75 }, 3200,
    )
    const src = res?.ok && res.result?.dataUrl
    if (src && /^data:image\/(png|jpeg|webp);base64,/.test(src)) shots.set(iframe, src)
  }))
  const shell = await rasterizeShellDom(vw, vh, shots)
  if (!shell || layout !== desktopLayout()) throw new Error('Could not capture a stable desktop view.')
  ctx.drawImage(shell, 0, 0, vw, vh)
  const sample = document.createElement('canvas')
  sample.width = 128
  sample.height = 80
  const preview = sample.getContext('2d')!
  preview.drawImage(canvas, 0, 0, sample.width, sample.height)
  const webp = canvas.toDataURL('image/webp', 0.72)
  const dataUrl = webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.72)
  return {
    pixels: preview.getImageData(0, 0, sample.width, sample.height).data,
    missingFrames: requested - shots.size,
    dataUrl,
    width: outW,
    height: outH,
    scale,
    layout,
    frames: new Set(shots.keys()),
  }
}
