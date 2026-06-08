'use client'

import type { Worker as TesseractWorker } from 'tesseract.js'
import { preprocessForOcr, type PreprocessOptions } from './image-preprocess'

export type InteractiveOcrWord = {
  id: string
  text: string
  confidence: number
  bbox: { x0: number; y0: number; x1: number; y1: number }
  lineId: number
  blockId: number
}

export type InteractiveOcrPage = {
  width: number
  height: number
  words: InteractiveOcrWord[]
}

export type OcrProgress = {
  status: string
  progress: number
}

export type RecognizeOptions = {
  charWhitelist?: string
  pageSegMode?: number
  preprocess?: PreprocessOptions | false
  /** Document layout hint — picks PSM and optional dual-pass merge. */
  documentType?: 'auto' | 'form' | 'id_card'
  /** Run AUTO + layout-specific PSM and merge by confidence. */
  dualPass?: boolean
}

const LANG = 'ara+eng'

/** Higher-accuracy traineddata (larger download, better Arabic). */
const TESSDATA_BEST =
  typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_TESSDATA_BEST_URL
    ? process.env.NEXT_PUBLIC_TESSDATA_BEST_URL
    : 'https://tessdata.projectnaptha.com/4.0.0_best'

/** Bump when preprocessing / Tesseract params change → invalidates cache. */
export const OCR_ENGINE_VERSION = 5
export const OCR_ENGINE_ID = 'tesseract-ara-eng-best'

const MIN_CONFIDENCE = 48
const MIN_BOX_EDGE_PX = 6
const MAX_BOX_AREA_RATIO = 0.06

const POOL_SIZE = 3
const pool: Array<{ worker: TesseractWorker; busy: boolean }> = []
let poolInitPromise: Promise<void> | null = null

export function filterInteractiveOcrWords(
  words: InteractiveOcrWord[],
  pageWidth: number,
  pageHeight: number
): InteractiveOcrWord[] {
  if (!pageWidth || !pageHeight) return words
  const pageArea = pageWidth * pageHeight

  return words.filter((w) => {
    if (w.confidence < MIN_CONFIDENCE) return false
    const text = w.text.trim()
    if (!text) return false
    if (!/[\u0600-\u06FFA-Za-z0-9]/.test(text)) return false
    const bw = Math.abs(w.bbox.x1 - w.bbox.x0)
    const bh = Math.abs(w.bbox.y1 - w.bbox.y0)
    if (bw < MIN_BOX_EDGE_PX || bh < MIN_BOX_EDGE_PX) return false
    const area = bw * bh
    if (area / pageArea > MAX_BOX_AREA_RATIO) return false
    const cx = (w.bbox.x0 + w.bbox.x1) / 2
    const cy = (w.bbox.y0 + w.bbox.y1) / 2
    if (cx < -20 || cy < -20 || cx > pageWidth + 20 || cy > pageHeight + 20) return false
    return true
  })
}

function resolveSourceDimensions(
  image: HTMLCanvasElement | HTMLImageElement | string | Blob,
  fallbackW: number,
  fallbackH: number
): { width: number; height: number } {
  if (image instanceof HTMLCanvasElement) return { width: image.width, height: image.height }
  if (typeof Image !== 'undefined' && image instanceof HTMLImageElement) {
    return {
      width: image.naturalWidth || image.width || fallbackW,
      height: image.naturalHeight || image.height || fallbackH,
    }
  }
  return { width: fallbackW, height: fallbackH }
}

async function createWorker(onProgress?: (p: OcrProgress) => void): Promise<TesseractWorker> {
  const Tesseract = await import('tesseract.js')
  const worker = await Tesseract.createWorker(LANG, 1, {
    langPath: TESSDATA_BEST,
    logger: (m: { status?: string; progress?: number }) => {
      if (!m?.status) return
      onProgress?.({ status: m.status, progress: typeof m.progress === 'number' ? m.progress : 0 })
    },
  })
  await worker.setParameters({
    tessedit_pageseg_mode: Tesseract.PSM.AUTO,
    preserve_interword_spaces: '1',
  })
  return worker
}

async function ensurePool(onProgress?: (p: OcrProgress) => void): Promise<void> {
  if (pool.length >= POOL_SIZE) return
  if (poolInitPromise) {
    await poolInitPromise
    return
  }
  poolInitPromise = (async () => {
    // Lazily grow: first worker on demand, second after first ready (saves bandwidth).
    if (!pool.length) {
      const w = await createWorker(onProgress)
      pool.push({ worker: w, busy: false })
    }
    if (pool.length < POOL_SIZE) {
      try {
        const w = await createWorker(onProgress)
        pool.push({ worker: w, busy: false })
      } catch {
        // ignore - we'll work with the one worker we have
      }
    }
  })()
  try {
    await poolInitPromise
  } finally {
    poolInitPromise = null
  }
}

async function acquireWorker(onProgress?: (p: OcrProgress) => void): Promise<{ worker: TesseractWorker; release: () => void }> {
  await ensurePool(onProgress)
  while (true) {
    const slot = pool.find((s) => !s.busy)
    if (slot) {
      slot.busy = true
      return { worker: slot.worker, release: () => { slot.busy = false } }
    }
    await new Promise((r) => setTimeout(r, 40))
  }
}

async function runRecognize(
  worker: TesseractWorker,
  image: HTMLCanvasElement | HTMLImageElement | string | Blob,
  opts: RecognizeOptions | undefined
): Promise<{ data: unknown; restoreParams?: () => Promise<void> }> {
  let restoreParams: (() => Promise<void>) | undefined
  if (opts?.charWhitelist || typeof opts?.pageSegMode === 'number') {
    const next: Record<string, string | number> = {}
    if (opts.charWhitelist) next.tessedit_char_whitelist = opts.charWhitelist
    if (typeof opts.pageSegMode === 'number') next.tessedit_pageseg_mode = opts.pageSegMode
    await worker.setParameters(next as never)
    restoreParams = async () => {
      const Tesseract = await import('tesseract.js')
      await worker.setParameters({
        tessedit_char_whitelist: '',
        tessedit_pageseg_mode: Tesseract.PSM.AUTO,
        preserve_interword_spaces: '1',
      })
    }
  }
  const { data } = await worker.recognize(
    image,
    {},
    { blocks: true } as unknown as Parameters<TesseractWorker['recognize']>[2]
  )
  return { data, restoreParams }
}

function parseWordsFromData(data: unknown): InteractiveOcrWord[] {
  const words: InteractiveOcrWord[] = []
  let lineCounter = 0
  let blockCounter = 0
  const blocks = (data as { blocks?: Array<unknown> })?.blocks ?? []
  for (const blockRaw of blocks) {
    const block = blockRaw as {
      paragraphs?: Array<{
        lines?: Array<{
          words?: Array<{
            text?: string
            confidence?: number
            bbox?: { x0: number; y0: number; x1: number; y1: number }
          }>
        }>
      }>
    }
    blockCounter += 1
    for (const paragraph of block?.paragraphs ?? []) {
      for (const line of paragraph?.lines ?? []) {
        lineCounter += 1
        for (const w of line?.words ?? []) {
          const text = (w?.text ?? '').trim()
          if (!text || !w?.bbox) continue
          words.push({
            id: `w_${blockCounter}_${lineCounter}_${words.length}`,
            text,
            confidence: typeof w.confidence === 'number' ? w.confidence : 0,
            bbox: w.bbox,
            lineId: lineCounter,
            blockId: blockCounter,
          })
        }
      }
    }
  }
  if (!words.length) {
    const flatWords = (data as {
      words?: Array<{
        text?: string
        confidence?: number
        bbox?: { x0: number; y0: number; x1: number; y1: number }
        line?: { id?: number }
      }>
    })?.words ?? []
    flatWords.forEach((w, idx) => {
      const text = (w?.text ?? '').trim()
      if (!text || !w?.bbox) return
      words.push({
        id: `flat_${idx}`,
        text,
        confidence: typeof w.confidence === 'number' ? w.confidence : 0,
        bbox: w.bbox,
        lineId: w.line?.id ?? idx,
        blockId: 0,
      })
    })
  }
  return words
}

function bboxOverlap(a: InteractiveOcrWord['bbox'], b: InteractiveOcrWord['bbox']): number {
  const x0 = Math.max(a.x0, b.x0)
  const y0 = Math.max(a.y0, b.y0)
  const x1 = Math.min(a.x1, b.x1)
  const y1 = Math.min(a.y1, b.y1)
  if (x1 <= x0 || y1 <= y0) return 0
  const inter = (x1 - x0) * (y1 - y0)
  const areaA = (a.x1 - a.x0) * (a.y1 - a.y0)
  const areaB = (b.x1 - b.x0) * (b.y1 - b.y0)
  return inter / Math.min(areaA, areaB)
}

/** Merge two word lists, keeping higher-confidence when boxes overlap. */
function mergeWordLists(a: InteractiveOcrWord[], b: InteractiveOcrWord[]): InteractiveOcrWord[] {
  const merged = [...a]
  for (const wb of b) {
    const dup = merged.find(
      (wa) =>
        wa.text === wb.text ||
        bboxOverlap(wa.bbox, wb.bbox) > 0.45
    )
    if (!dup) merged.push(wb)
    else if (wb.confidence > dup.confidence) {
      dup.text = wb.text
      dup.confidence = wb.confidence
      dup.bbox = wb.bbox
    }
  }
  return merged
}

async function getPsmModes(options?: RecognizeOptions): Promise<number[]> {
  const Tesseract = await import('tesseract.js')
  const modes: number[] = [Number(Tesseract.PSM.AUTO)]
  const doc = options?.documentType ?? 'auto'
  if (doc === 'form') modes.push(Number(Tesseract.PSM.SINGLE_BLOCK))
  else if (doc === 'id_card') modes.push(Number(Tesseract.PSM.SPARSE_TEXT))
  else if (options?.dualPass !== false) modes.push(Number(Tesseract.PSM.SINGLE_BLOCK))
  return Array.from(new Set(modes))
}

/**
 * Run interactive OCR on a single image and return word-level bounding boxes.
 * Uses a worker pool (max 3 concurrent) so multi-page docs go faster.
 */
export async function recognizeImageForInteractive(
  image: HTMLCanvasElement | HTMLImageElement | string | Blob,
  onProgress?: (p: OcrProgress) => void,
  options?: RecognizeOptions
): Promise<InteractiveOcrPage> {
  // Preprocess only when we got a canvas (PDF page or already-decoded image).
  let workImage: HTMLCanvasElement | HTMLImageElement | string | Blob = image
  let scaleBack = 1
  let scaleBackY = 1
  if (image instanceof HTMLCanvasElement && options?.preprocess !== false) {
    const before = image
    // Force non-geometric preprocessing; geometric transforms shift overlay coordinates.
    const processed = preprocessForOcr(image, {
      ...(options?.preprocess || {}),
      deskew: false,
      cropToContent: false,
      perspective: false,
    })
    workImage = processed
    if (before.width > 0 && processed.width > 0) scaleBack = before.width / processed.width
    if (before.height > 0 && processed.height > 0) scaleBackY = before.height / processed.height
  }

  const psmModes = await getPsmModes(options)
  const useDual = psmModes.length > 1 && !options?.pageSegMode

  const { worker, release } = await acquireWorker(onProgress)
  let words: InteractiveOcrWord[] = []
  try {
    if (useDual) {
      for (const psm of psmModes) {
        const passOpts: RecognizeOptions = { ...options, pageSegMode: psm, dualPass: false }
        const { data, restoreParams } = await runRecognize(worker, workImage, passOpts)
        const passWords = parseWordsFromData(data)
        words = words.length ? mergeWordLists(words, passWords) : passWords
        if (restoreParams) {
          try { await restoreParams() } catch { /* ignore */ }
        }
      }
    } else {
      const { data } = await runRecognize(worker, workImage, options)
      words = parseWordsFromData(data)
    }
  } finally {
    release()
  }

  if (scaleBack !== 1 || scaleBackY !== 1) {
    for (const w of words) {
      w.bbox = {
        x0: w.bbox.x0 * scaleBack,
        y0: w.bbox.y0 * scaleBackY,
        x1: w.bbox.x1 * scaleBack,
        y1: w.bbox.y1 * scaleBackY,
      }
    }
  }

  const sourceDims = resolveSourceDimensions(
    image,
    image instanceof HTMLCanvasElement ? image.width : 0,
    image instanceof HTMLCanvasElement ? image.height : 0
  )

  const filtered = filterInteractiveOcrWords(words, sourceDims.width, sourceDims.height)
  return { width: sourceDims.width, height: sourceDims.height, words: filtered }
}

/** Terminate all pooled workers — call when leaving the OCR view. */
export async function terminateInteractiveOcrWorker(): Promise<void> {
  const snapshot = pool.splice(0, pool.length)
  for (const s of snapshot) {
    try { await s.worker.terminate() } catch { /* ignore */ }
  }
}
