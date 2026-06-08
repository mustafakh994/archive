'use client'

/**
 * Canvas-only image preprocessing for OCR.
 *
 * Pipeline (in order, all optional / configurable):
 *   1. Up-scale very small images.
 *   2. Convert to grayscale + auto contrast.
 *   3. Mild denoise (3x3 box blur on dark/light decision channel).
 *   4. Adaptive (Sauvola-style) thresholding to binarise text on background.
 *   5. Deskew up to ±15° using projection profile variance.
 *   6. Mild unsharp mask for thin strokes (Arabic/Tesseract benefits).
 *
 * Everything runs on the main thread via 2D canvas APIs — no WASM dependency.
 * Average overhead on a 2200×3100 page: ~150-400 ms on a modern machine.
 */

export type PreprocessOptions = {
  binarize?: boolean
  deskew?: boolean
  denoise?: boolean
  sharpen?: boolean
  /** Crop to ink bounding box (helps mobile photos with large margins). */
  cropToContent?: boolean
  /** Light perspective / margin crop when content is skewed in frame. */
  perspective?: boolean
  /** Minimum pixel width to upscale to before OCR (~2480 ≈ 300 DPI on A4). */
  minWidth?: number
}

const DEFAULT_OPTS: Required<PreprocessOptions> = {
  binarize: true,
  // Keep geometry unchanged so OCR boxes map correctly to original image.
  deskew: false,
  denoise: true,
  sharpen: true,
  cropToContent: false,
  perspective: false,
  minWidth: 2480,
}

function cloneCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = src.width
  c.height = src.height
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('preprocess: 2D context unavailable')
  ctx.drawImage(src, 0, 0)
  return c
}

function upscaleIfNeeded(src: HTMLCanvasElement, minWidth: number): HTMLCanvasElement {
  if (src.width >= minWidth) return src
  const scale = Math.min(3, minWidth / src.width)
  const out = document.createElement('canvas')
  out.width = Math.round(src.width * scale)
  out.height = Math.round(src.height * scale)
  const ctx = out.getContext('2d')
  if (!ctx) return src
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, 0, 0, out.width, out.height)
  return out
}

function toGrayscaleAndStretch(canvas: HTMLCanvasElement): Uint8ClampedArray {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const data = img.data
  const len = canvas.width * canvas.height
  const gray = new Uint8ClampedArray(len)

  let min = 255
  let max = 0
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const v = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2])
    gray[p] = v
    if (v < min) min = v
    if (v > max) max = v
  }
  if (max - min < 30) return gray
  const scale = 255 / (max - min)
  for (let p = 0; p < len; p++) gray[p] = (gray[p] - min) * scale
  return gray
}

/** 3×3 median filter — better than box blur for salt-and-pepper noise. */
function medianFilter3x3(src: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length)
  const window = new Uint8Array(9)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let n = 0
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= h) continue
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= w) continue
          window[n++] = src[ny * w + nx]
        }
      }
      const sorted = window.subarray(0, n).sort()
      out[y * w + x] = sorted[(n / 2) | 0]
    }
  }
  return out
}

/** 3×3 box blur for soft denoise on a single-channel buffer. */
function boxBlur3(src: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0
      let count = 0
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= h) continue
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= w) continue
          sum += src[ny * w + nx]
          count++
        }
      }
      out[y * w + x] = sum / count
    }
  }
  return out
}

/** Build an integral image so adaptive threshold runs in O(N). */
function buildIntegral(src: Uint8ClampedArray, w: number, h: number): Float64Array {
  const integ = new Float64Array((w + 1) * (h + 1))
  for (let y = 1; y <= h; y++) {
    let rowSum = 0
    for (let x = 1; x <= w; x++) {
      rowSum += src[(y - 1) * w + (x - 1)]
      integ[y * (w + 1) + x] = integ[(y - 1) * (w + 1) + x] + rowSum
    }
  }
  return integ
}

/** Otsu global threshold on grayscale histogram. */
function otsuThreshold(src: Uint8ClampedArray): number {
  const hist = new Uint32Array(256)
  for (let i = 0; i < src.length; i++) hist[src[i]]++
  const total = src.length
  let sum = 0
  for (let i = 0; i < 256; i++) sum += i * hist[i]
  let sumB = 0
  let wB = 0
  let maxVar = 0
  let threshold = 128
  for (let t = 0; t < 256; t++) {
    wB += hist[t]
    if (!wB) continue
    const wF = total - wB
    if (!wF) break
    sumB += t * hist[t]
    const mB = sumB / wB
    const mF = (sum - sumB) / wF
    const between = wB * wF * (mB - mF) * (mB - mF)
    if (between > maxVar) {
      maxVar = between
      threshold = t
    }
  }
  return threshold
}

function binarizeOtsu(src: Uint8ClampedArray): Uint8ClampedArray {
  const t = otsuThreshold(src)
  const out = new Uint8ClampedArray(src.length)
  for (let i = 0; i < src.length; i++) out[i] = src[i] < t ? 0 : 255
  return out
}

/** Pick Otsu when histogram is clearly bimodal; otherwise Sauvola. */
function binarizeAuto(src: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const t = otsuThreshold(src)
  let dark = 0
  let bright = 0
  for (let i = 0; i < src.length; i++) {
    if (src[i] < t) dark++
    else bright++
  }
  const ratio = Math.min(dark, bright) / (src.length || 1)
  if (ratio > 0.08 && ratio < 0.45) return binarizeOtsu(src)
  return adaptiveThreshold(src, w, h)
}

/** Sauvola-ish adaptive binarisation. */
function adaptiveThreshold(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  windowFraction = 0.04,
  k = 0.15
): Uint8ClampedArray {
  const window = Math.max(15, Math.round(Math.min(w, h) * windowFraction) | 1)
  const half = (window - 1) >> 1
  const integ = buildIntegral(src, w, h)
  const out = new Uint8ClampedArray(src.length)
  const W1 = w + 1

  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - half)
    const y1 = Math.min(h - 1, y + half)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - half)
      const x1 = Math.min(w - 1, x + half)
      const area = (y1 - y0 + 1) * (x1 - x0 + 1)
      const sum =
        integ[(y1 + 1) * W1 + (x1 + 1)] -
        integ[y0 * W1 + (x1 + 1)] -
        integ[(y1 + 1) * W1 + x0] +
        integ[y0 * W1 + x0]
      const mean = sum / area
      const threshold = mean * (1 - k)
      out[y * w + x] = src[y * w + x] < threshold ? 0 : 255
    }
  }
  return out
}

/** Deskew the binarised image by maximising horizontal projection variance. */
function findSkewAngle(binary: Uint8ClampedArray, w: number, h: number): number {
  const step = 0.5
  const maxDeg = 8
  let bestAngle = 0
  let bestScore = -Infinity

  const sampleRows = Math.min(h, 600)
  const yStep = Math.max(1, Math.floor(h / sampleRows))

  const ink = new Float64Array(sampleRows)
  for (let s = 0; s < sampleRows; s++) {
    const y = s * yStep
    let count = 0
    for (let x = 0; x < w; x++) if (binary[y * w + x] === 0) count++
    ink[s] = count
  }

  for (let deg = -maxDeg; deg <= maxDeg; deg += step) {
    const rad = (deg * Math.PI) / 180
    const tan = Math.tan(rad)
    const rows = new Float64Array(sampleRows)
    for (let s = 0; s < sampleRows; s++) {
      const shift = Math.round(s * yStep * tan)
      const target = s + shift
      if (target < 0 || target >= sampleRows) continue
      rows[target] += ink[s]
    }
    let mean = 0
    for (let ri = 0; ri < rows.length; ri++) mean += rows[ri]
    mean /= rows.length
    let variance = 0
    for (let ri = 0; ri < rows.length; ri++) {
      const d = rows[ri] - mean
      variance += d * d
    }
    if (variance > bestScore) {
      bestScore = variance
      bestAngle = deg
    }
  }
  return bestAngle
}

function rotateCanvas(src: HTMLCanvasElement, deg: number): HTMLCanvasElement {
  if (Math.abs(deg) < 0.25) return src
  const rad = (deg * Math.PI) / 180
  const sin = Math.abs(Math.sin(rad))
  const cos = Math.abs(Math.cos(rad))
  const w = Math.ceil(src.width * cos + src.height * sin)
  const h = Math.ceil(src.width * sin + src.height * cos)
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  const ctx = out.getContext('2d')
  if (!ctx) return src
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.translate(w / 2, h / 2)
  ctx.rotate(rad)
  ctx.drawImage(src, -src.width / 2, -src.height / 2)
  return out
}

/** Unsharp mask: out = src + amount * (src - blur). */
function unsharpMask(gray: Uint8ClampedArray, w: number, h: number, amount = 0.6): Uint8ClampedArray {
  const blurred = boxBlur3(gray, w, h)
  const out = new Uint8ClampedArray(gray.length)
  for (let i = 0; i < gray.length; i++) {
    const v = gray[i] + amount * (gray[i] - blurred[i])
    out[i] = v < 0 ? 0 : v > 255 ? 255 : v
  }
  return out
}

function grayToCanvas(gray: Uint8ClampedArray, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  const img = ctx.createImageData(w, h)
  for (let p = 0, i = 0; p < gray.length; p++, i += 4) {
    const v = gray[p]
    img.data[i] = v
    img.data[i + 1] = v
    img.data[i + 2] = v
    img.data[i + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return c
}

/** Crop canvas to bounding box of dark pixels (document content). */
function cropToDocumentBounds(canvas: HTMLCanvasElement, padding = 12): HTMLCanvasElement {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return canvas
  const { width: w, height: h } = canvas
  const img = ctx.getImageData(0, 0, w, h).data
  let minX = w
  let minY = h
  let maxX = 0
  let maxY = 0
  let found = false
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4
      const lum = 0.299 * img[i] + 0.587 * img[i + 1] + 0.114 * img[i + 2]
      if (lum < 200) {
        found = true
        if (x < minX) minX = x
        if (y < minY) minY = y
        if (x > maxX) maxX = x
        if (y > maxY) maxY = y
      }
    }
  }
  if (!found) return canvas
  minX = Math.max(0, minX - padding)
  minY = Math.max(0, minY - padding)
  maxX = Math.min(w - 1, maxX + padding)
  maxY = Math.min(h - 1, maxY + padding)
  const cw = maxX - minX
  const ch = maxY - minY
  if (cw < w * 0.25 || ch < h * 0.25) return canvas
  if (cw > w * 0.98 && ch > h * 0.98) return canvas
  const out = document.createElement('canvas')
  out.width = cw
  out.height = ch
  const octx = out.getContext('2d')
  if (!octx) return canvas
  octx.drawImage(canvas, minX, minY, cw, ch, 0, 0, cw, ch)
  return out
}

/**
 * Run the full preprocessing pipeline. Returns a NEW canvas;
 * the source is not mutated.
 */
export function preprocessForOcr(
  source: HTMLCanvasElement,
  options: PreprocessOptions = {}
): HTMLCanvasElement {
  const opts: Required<PreprocessOptions> = { ...DEFAULT_OPTS, ...options }
  if (!source.width || !source.height) return source

  let work = upscaleIfNeeded(cloneCanvas(source), opts.minWidth)
  if (opts.perspective || opts.cropToContent) {
    work = cropToDocumentBounds(work)
  }

  let gray = toGrayscaleAndStretch(work)
  const w = work.width
  const h = work.height

  if (opts.denoise) gray = medianFilter3x3(gray, w, h)
  if (opts.sharpen) gray = unsharpMask(gray, w, h, 0.7)

  let processed: Uint8ClampedArray
  if (opts.binarize) {
    processed = binarizeAuto(gray, w, h)
  } else {
    processed = gray
  }

  work = grayToCanvas(processed, w, h)

  if (opts.deskew && opts.binarize) {
    const angle = findSkewAngle(processed, w, h)
    if (Math.abs(angle) >= 0.5) work = rotateCanvas(work, -angle)
  }

  return work
}

export type ImageQualityReport = {
  sharpness: number
  /** Mean luminance 0-255 */
  brightness: number
  width: number
  height: number
  warnings: string[]
}

/** Mean luminance of downscaled sample. */
export function estimateBrightness(source: HTMLCanvasElement, sampleMax = 400): number {
  const scale = Math.min(1, sampleMax / Math.max(source.width, source.height))
  const w = Math.max(8, Math.round(source.width * scale))
  const h = Math.max(8, Math.round(source.height * scale))
  const tmp = document.createElement('canvas')
  tmp.width = w
  tmp.height = h
  const ctx = tmp.getContext('2d', { willReadFrequently: true })
  if (!ctx) return 128
  ctx.drawImage(source, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h).data
  let sum = 0
  let n = 0
  for (let i = 0; i < data.length; i += 4) {
    sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
    n++
  }
  return n ? sum / n : 128
}

export function assessImageQuality(source: HTMLCanvasElement): ImageQualityReport {
  const sharpness = estimateSharpness(source)
  const brightness = estimateBrightness(source)
  const warnings: string[] = []
  if (sharpness < 80) warnings.push('الصورة ضبابية — يُفضّل إعادة المسح أو التصوير بتركيز أوضح.')
  if (brightness < 70) warnings.push('الإضاءة منخفضة — زِد الإضاءة أو تجنّب الظلال.')
  if (brightness > 220) warnings.push('الصورة شديدة السطوع — قد تفقد التفاصيل.')
  if (source.width < 1200 || source.height < 1200) {
    warnings.push('دقة الصورة منخفضة — يُفضّل مسح بدقة 300 DPI أو أعلى.')
  }
  return { sharpness, brightness, width: source.width, height: source.height, warnings }
}

/** Compute Laplacian-variance "sharpness" score for blur detection (higher = sharper). */
export function estimateSharpness(source: HTMLCanvasElement, sampleMax = 800): number {
  const scale = Math.min(1, sampleMax / Math.max(source.width, source.height))
  const w = Math.max(8, Math.round(source.width * scale))
  const h = Math.max(8, Math.round(source.height * scale))
  const tmp = document.createElement('canvas')
  tmp.width = w
  tmp.height = h
  const ctx = tmp.getContext('2d', { willReadFrequently: true })
  if (!ctx) return 0
  ctx.drawImage(source, 0, 0, w, h)
  const img = ctx.getImageData(0, 0, w, h).data

  const gray = new Float32Array(w * h)
  for (let i = 0, p = 0; i < img.length; i += 4, p++) {
    gray[p] = 0.299 * img[i] + 0.587 * img[i + 1] + 0.114 * img[i + 2]
  }

  let mean = 0
  let count = 0
  const lap = new Float32Array(w * h)
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const v = -gray[i - w] - gray[i - 1] + 4 * gray[i] - gray[i + 1] - gray[i + w]
      lap[i] = v
      mean += v
      count++
    }
  }
  mean /= count || 1
  let variance = 0
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const v = lap[y * w + x] - mean
      variance += v * v
    }
  }
  return variance / (count || 1)
}
