const COMPRESSIBLE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/bmp'])

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), type, quality)
    } catch {
      resolve(null)
    }
  })
}

function replaceExt(name: string, ext: string): string {
  const base = (name || 'image').replace(/\.[^.]+$/, '')
  return `${base}.${ext}`
}

/**
 * Zero-dependency browser image compressor for AI chat uploads/pastes.
 * Scales long edge to <= maxDim and encodes WebP (fallback JPEG).
 * Keeps original file if it is not a compressible raster image or if output isn't smaller.
 */
export async function compressImageForUpload(
  file: File,
  opts: { maxDim?: number; quality?: number } = {},
): Promise<File> {
  if (!COMPRESSIBLE_TYPES.has(file.type) || file.size < 24 * 1024) return file
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file

  const maxDim = opts.maxDim ?? 1280
  const quality = opts.quality ?? 0.72

  let bmp: ImageBitmap | null = null
  try {
    bmp = await createImageBitmap(file)
    const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height, 1))
    const w = Math.max(1, Math.round(bmp.width * scale))
    const h = Math.max(1, Math.round(bmp.height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.drawImage(bmp, 0, 0, w, h)

    let blob = await canvasToBlob(canvas, 'image/webp', quality)
    let ext = 'webp'
    if (!blob || blob.type !== 'image/webp') {
      blob = await canvasToBlob(canvas, 'image/jpeg', Math.min(0.85, quality + 0.03))
      ext = 'jpg'
    }
    if (!blob || blob.size >= file.size) return file
    return new File([blob], replaceExt(file.name, ext), {
      type: blob.type,
      lastModified: file.lastModified,
    })
  } catch {
    return file
  } finally {
    bmp?.close()
  }
}
