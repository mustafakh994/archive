'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Loader2,
  MousePointerClick,
  ScanSearch,
  X,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  MoveDiagonal,
  Check,
  Eraser,
  ZoomIn,
  ZoomOut,
  Undo2,
  Search,
  Cloud,
  Wand2,
  Save,
  AlertTriangle,
} from 'lucide-react'
import {
  recognizeImageForInteractive,
  terminateInteractiveOcrWorker,
  type InteractiveOcrPage,
  type InteractiveOcrWord,
  type RecognizeOptions,
  OCR_ENGINE_ID,
  OCR_ENGINE_VERSION,
} from '@/lib/ocr/tesseract-interactive'
import {
  imageToCanvas,
  loadImageElement,
  renderAllPdfPages,
  type RenderedPdfPage,
} from '@/lib/ocr/pdf-to-canvas'
import {
  fetchAttachmentWithAuth,
  isApiAttachmentDownloadUrl,
} from '@/lib/attachment-download-client'
import {
  getAttachmentDisplayNameFromUrl,
  getAttachmentKindFromUrl,
} from '@/lib/attachment-url'
import {
  buildOcrCacheKey,
  readOcrCache,
  writeOcrCache,
} from '@/lib/ocr/ocr-cache'
import {
  cleanArabicForDisplay,
  isPrimarilyArabicScript,
  normalizeArabicForMatch,
  extractNumber,
  arabicDigitsToWestern,
} from '@/lib/ocr/arabic-text'
import { assessImageQuality } from '@/lib/ocr/image-preprocess'
import { buildAutoFillFromWords, splitSelectionForFields } from '@/lib/ocr/ocr-auto-fill'
import {
  loadTemplate,
  saveTemplate,
  type TemplateSlot,
} from '@/lib/ocr/templates'

export type InteractivePickerField = {
  id: string
  label: string
  type: string
  options?: Array<{ id?: string; label: string; imageUrl?: string }>
}

type LoadedPage = {
  pageKey: string
  attachmentUrl: string
  attachmentName: string
  pageNumber: number
  totalPagesInAttachment: number
  canvas: HTMLCanvasElement
  dataUrl: string
  width: number
  height: number
  ocr?: InteractiveOcrPage
  ocrError?: string
  sharpness?: number
}

type PendingSelection = {
  text: string
  wordIds: string[]
  pageKey: string
}

type FieldAssignment = {
  fieldId: string
  text: string
  pageKey: string
  wordIds: string[]
  color: string
  /** 0-100 confidence of the underlying OCR words (min across selection). */
  confidence: number
}

type UndoEntry = {
  fieldId: string
  previousValue: string
  previousAssignment: FieldAssignment | undefined
}

interface InteractiveOcrPickerProps {
  attachments: string[]
  fields: InteractivePickerField[]
  formData: Record<string, unknown>
  onFillField: (fieldId: string, value: string) => void
  onClose?: () => void
  getAttachmentDisplayName?: (url: string) => string
  initialFieldId?: string
  authToken?: string | null
  /** Used to scope per-form templates (auto-apply previous field mappings). */
  formId?: string
  /**
   * Optional callback to run a higher-accuracy cloud OCR on a single attachment URL.
   * Should return the full extracted text.
   */
  onCloudOcrRequest?: (attachmentUrl: string) => Promise<string>
}

async function fetchAttachmentAsBlob(url: string, token: string | null): Promise<Blob> {
  if (isApiAttachmentDownloadUrl(url)) {
    const { blob } = await fetchAttachmentWithAuth(url, token)
    return blob
  }
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error(`فشل تحميل المرفق (${res.status})`)
  return await res.blob()
}

const FIELD_COLORS = [
  '#6366F1', '#10B981', '#F59E0B', '#EF4444', '#3B82F6',
  '#8B5CF6', '#06B6D4', '#EC4899', '#84CC16', '#F97316',
]
function colorForFieldIndex(index: number): string {
  return FIELD_COLORS[index % FIELD_COLORS.length]
}

function defaultDisplayName(url: string): string {
  return getAttachmentDisplayNameFromUrl(url)
}

async function probeAttachmentKindFromBlob(blob: Blob): Promise<'image' | 'pdf' | 'other'> {
  const mime = (blob.type || '').toLowerCase()
  if (mime.startsWith('image/')) return 'image'
  if (mime === 'application/pdf') return 'pdf'
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
  if (head.length >= 4 && head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46) return 'pdf'
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image'
  if (head.length >= 8 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'image'
  return 'other'
}

/** Sort words on one OCR line into human reading order (RTL Arabic vs LTR Latin). */
function sortWordsOnLine(words: InteractiveOcrWord[]): InteractiveOcrWord[] {
  const sample = words.map((w) => w.text).join('')
  const rtl = isPrimarilyArabicScript(sample)
  return [...words].sort((a, b) => (rtl ? b.bbox.x0 - a.bbox.x0 : a.bbox.x0 - b.bbox.x0))
}

function combineWordsInReadingOrder(words: InteractiveOcrWord[]): string {
  if (!words.length) return ''
  const lines = new Map<number, InteractiveOcrWord[]>()
  for (const w of words) {
    const arr = lines.get(w.lineId) ?? []
    arr.push(w)
    lines.set(w.lineId, arr)
  }
  const ids = Array.from(lines.keys()).sort((a, b) => a - b)
  const out: string[] = []
  for (const id of ids) {
    const sorted = sortWordsOnLine(lines.get(id)!)
    out.push(sorted.map((w) => w.text).join(' '))
  }
  return out.join(' ').replace(/\s+/g, ' ').trim()
}

/** Suggest fields whose label most overlaps the selected text. */
function suggestFieldsForText(text: string, fields: InteractivePickerField[]): string[] {
  const norm = normalizeArabicForMatch(text)
  if (!norm) return []
  const scored: Array<{ id: string; score: number }> = []
  for (const f of fields) {
    const label = normalizeArabicForMatch(f.label)
    if (!label) continue
    let score = 0
    if (norm === label) score += 5
    if (norm.includes(label)) score += 3
    if (label.includes(norm)) score += 2
    if (f.type === 'number' && /\d/.test(text)) score += 1
    if (f.type === 'email' && /@/.test(text)) score += 3
    if (f.type === 'date' && /\d{1,4}[\/.\-]\d{1,2}/.test(text)) score += 2
    if (score > 0) scored.push({ id: f.id, score })
  }
  scored.sort((a, b) => b.score - a.score)
  return scored.map((s) => s.id)
}

const PHONE_REGEX = /(?:\+?\d[\d\s\-]{6,}\d)/
const EMAIL_REGEX = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/
const DATE_REGEX = /\b(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})\b/
const ID_REGEX = /\b(\d{9,12})\b/

/**
 * Parse free-form OCR text into label→value pairs for auto-fill all.
 * Looks for "<label> [:؛-] <value>" patterns line by line.
 */
function parseLabelValuePairs(text: string): Array<{ label: string; value: string }> {
  const out: Array<{ label: string; value: string }> = []
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  for (const line of lines) {
    const m = line.match(/^([^:؛\-]{2,40})\s*[:؛\-]\s*(.+)$/)
    if (m) out.push({ label: m[1].trim(), value: m[2].trim() })
  }
  return out
}

/** Build auto-fill suggestions for ALL fields from a chunk of raw OCR text. */
function buildAutoFillSuggestions(
  text: string,
  fields: InteractivePickerField[]
): Record<string, string> {
  const result: Record<string, string> = {}
  if (!text.trim()) return result
  const pairs = parseLabelValuePairs(text)
  const wholeNorm = normalizeArabicForMatch(text)

  for (const f of fields) {
    const labelNorm = normalizeArabicForMatch(f.label)
    if (!labelNorm) continue

    // 1) Look for "label: value" pair
    const pair = pairs.find((p) => {
      const pn = normalizeArabicForMatch(p.label)
      return pn === labelNorm || pn.includes(labelNorm) || labelNorm.includes(pn)
    })
    if (pair?.value) {
      result[f.id] = pair.value
      continue
    }

    // 2) Type-specific extraction
    if (f.type === 'email') {
      const m = text.match(EMAIL_REGEX)
      if (m) { result[f.id] = m[0]; continue }
    }
    if (f.type === 'date') {
      const m = text.match(DATE_REGEX)
      if (m) { result[f.id] = arabicDigitsToWestern(m[1]); continue }
    }
    if (f.type === 'number' || /هاتف|جوال|موبايل|تلفون|phone/i.test(f.label)) {
      const m = arabicDigitsToWestern(text).match(PHONE_REGEX)
      if (m) { result[f.id] = m[0].replace(/[\s-]/g, ''); continue }
    }
    if (/هوي|سجل|رقم.*وطن|id\b|national/i.test(f.label)) {
      const m = arabicDigitsToWestern(text).match(ID_REGEX)
      if (m) { result[f.id] = m[1]; continue }
    }

    // 3) Word after label inside flat text ("الاسم محمد علي")
    if (wholeNorm.includes(labelNorm)) {
      const idx = wholeNorm.indexOf(labelNorm)
      const tail = wholeNorm.slice(idx + labelNorm.length).trim()
      const firstChunk = tail.split(/[:\s|،,]/).filter(Boolean).slice(0, 4).join(' ')
      if (firstChunk && firstChunk.length <= 80) {
        result[f.id] = firstChunk
      }
    }
  }
  return result
}

/** Compute relative bbox for templates. */
function toRelBbox(w: InteractiveOcrWord, pageW: number, pageH: number) {
  if (!pageW || !pageH) return { x: 0, y: 0, w: 0, h: 0 }
  return {
    x: w.bbox.x0 / pageW,
    y: w.bbox.y0 / pageH,
    w: (w.bbox.x1 - w.bbox.x0) / pageW,
    h: (w.bbox.y1 - w.bbox.y0) / pageH,
  }
}

function unionRelBbox(words: InteractiveOcrWord[], pageW: number, pageH: number) {
  if (!words.length || !pageW || !pageH) return { x: 0, y: 0, w: 0, h: 0 }
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const w of words) {
    x0 = Math.min(x0, w.bbox.x0)
    y0 = Math.min(y0, w.bbox.y0)
    x1 = Math.max(x1, w.bbox.x1)
    y1 = Math.max(y1, w.bbox.y1)
  }
  return {
    x: x0 / pageW,
    y: y0 / pageH,
    w: (x1 - x0) / pageW,
    h: (y1 - y0) / pageH,
  }
}

/** Try to locate OCR words for a field value (used after auto-fill). */
function findWordsForValueOnPage(
  page: { ocr?: InteractiveOcrPage },
  value: string
): InteractiveOcrWord[] {
  if (!page.ocr?.words.length) return []
  const normVal = normalizeArabicForMatch(value)
  if (!normVal) return []

  const tokens = normVal.split(' ').filter((t) => t.length >= 2)
  if (!tokens.length) return []

  const matched = page.ocr.words.filter((w) => {
    const wn = normalizeArabicForMatch(w.text)
    if (!wn) return false
    return tokens.some((t) => wn === t || (t.length >= 3 && (wn.includes(t) || t.includes(wn))))
  })

  if (!matched.length) return []

  // Prefer words on the same line when multiple tokens matched.
  const byLine = new Map<number, InteractiveOcrWord[]>()
  for (const w of matched) {
    const arr = byLine.get(w.lineId) ?? []
    arr.push(w)
    byLine.set(w.lineId, arr)
  }
  let best: InteractiveOcrWord[] = matched
  let bestScore = 0
  for (const lineWords of byLine.values()) {
    const joined = normalizeArabicForMatch(lineWords.map((w) => w.text).join(' '))
    let score = 0
    for (const t of tokens) if (joined.includes(t)) score++
    if (score > bestScore) {
      bestScore = score
      best = lineWords
    }
  }
  return best
}

/** Find word whose absolute bbox best matches a saved relative bbox. */
function findWordForRelBbox(
  words: InteractiveOcrWord[],
  pageW: number,
  pageH: number,
  rel: { x: number; y: number; w: number; h: number }
): InteractiveOcrWord | null {
  if (!pageW || !pageH || !words.length) return null
  const targetCx = (rel.x + rel.w / 2) * pageW
  const targetCy = (rel.y + rel.h / 2) * pageH
  const tolerance = Math.max(pageW, pageH) * 0.05
  let best: { w: InteractiveOcrWord; d: number } | null = null
  for (const w of words) {
    const cx = (w.bbox.x0 + w.bbox.x1) / 2
    const cy = (w.bbox.y0 + w.bbox.y1) / 2
    const dx = cx - targetCx
    const dy = cy - targetCy
    const d = Math.hypot(dx, dy)
    if (d > tolerance) continue
    if (!best || d < best.d) best = { w, d }
  }
  return best?.w ?? null
}

function confidenceColor(conf: number): string {
  if (conf >= 80) return 'rgba(16, 185, 129, 0.18)'
  if (conf >= 70) return 'rgba(99, 102, 241, 0.1)'
  if (conf >= 60) return 'rgba(245, 158, 11, 0.2)'   // yellow — review suggested
  return 'rgba(239, 68, 68, 0.24)'
}

function confidenceBorder(conf: number): string {
  if (conf >= 80) return 'rgba(16, 185, 129, 0.55)'
  if (conf >= 70) return 'rgba(99, 102, 241, 0.4)'
  if (conf >= 60) return 'rgba(245, 158, 11, 0.75)'  // yellow border < 70% review band
  return 'rgba(239, 68, 68, 0.75)'
}

/** Choose a stricter Tesseract config for a focused field, e.g. digits-only for numeric. */
function recognizeOptionsForField(field?: InteractivePickerField): RecognizeOptions {
  if (!field) return {}
  const isPhone = /هاتف|جوال|موبايل|phone|tel/i.test(field.label)
  const isId = /هوي|سجل|رقم.*وطن|national|id\b/i.test(field.label)
  if (field.type === 'number' || isPhone || isId) {
    return { charWhitelist: '0123456789٠١٢٣٤٥٦٧٨٩/-' }
  }
  return {}
}

function collectTextFromOcrPayload(node: unknown): string[] {
  if (!node) return []
  if (typeof node === 'string') return [node]
  if (Array.isArray(node)) return node.flatMap((item) => collectTextFromOcrPayload(item))
  if (typeof node !== 'object') return []
  const record = node as Record<string, unknown>
  const chunks: string[] = []
  for (const [k, v] of Object.entries(record)) {
    if (typeof v === 'string' && ['text', 'markdown', 'content'].includes(k.toLowerCase())) {
      chunks.push(v)
    } else {
      chunks.push(...collectTextFromOcrPayload(v))
    }
  }
  return chunks
}

/** Merge cloud OCR text into word boxes (one word per token, evenly spaced on a line). */
function mergeCloudTextIntoPage(
  page: InteractiveOcrPage,
  rawText: string
): InteractiveOcrPage {
  const tokens = rawText
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => /[\u0600-\u06FFA-Za-z0-9]/.test(t))
  if (!tokens.length) return page

  const lineY = page.height * 0.08
  const lineH = Math.max(24, page.height * 0.04)
  const gap = page.width / (tokens.length + 1)
  const words: InteractiveOcrWord[] = tokens.map((text, i) => {
    const cx = gap * (i + 1)
    const halfW = Math.min(page.width * 0.12, gap * 0.45)
    return {
      id: `cloud_${i}`,
      text,
      confidence: 92,
      bbox: { x0: cx - halfW, y0: lineY, x1: cx + halfW, y1: lineY + lineH },
      lineId: 1,
      blockId: 0,
    }
  })
  return { width: page.width, height: page.height, words: [...page.words, ...words] }
}

export default function InteractiveOcrPicker({
  attachments,
  fields,
  formData,
  onFillField,
  onClose,
  getAttachmentDisplayName,
  initialFieldId,
  authToken = null,
  formId = '',
  onCloudOcrRequest,
}: InteractiveOcrPickerProps) {
  const [pages, setPages] = useState<LoadedPage[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMessage, setLoadingMessage] = useState('جاري تحضير المستند...')
  const [loadError, setLoadError] = useState('')
  const [currentPageIdx, setCurrentPageIdx] = useState(0)
  const [focusedFieldId, setFocusedFieldId] = useState<string>(initialFieldId || '')
  const [hoverWordId, setHoverWordId] = useState<string>('')
  const [pendingSelection, setPendingSelection] = useState<PendingSelection | null>(null)
  const [assignments, setAssignments] = useState<FieldAssignment[]>([])
  const [imageLayout, setImageLayout] = useState({ scaleX: 1, scaleY: 1 })
  const [zoom, setZoom] = useState(1)
  const [hideOcrLayer, setHideOcrLayer] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [cloudOcrLoading, setCloudOcrLoading] = useState(false)
  const [qualityWarning, setQualityWarning] = useState<string>('')
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([])
  const [autoFillPreview, setAutoFillPreview] = useState<Record<string, string> | null>(null)
  const [documentType, setDocumentType] = useState<'auto' | 'form' | 'id_card'>('auto')
  const [templateSaveNotice, setTemplateSaveNotice] = useState('')

  const overlayRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const lassoStartRef = useRef<{ x: number; y: number } | null>(null)
  const lassoDraggingRef = useRef(false)
  const [lassoRect, setLassoRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null)

  const fieldColorById = useMemo(() => {
    const map: Record<string, string> = {}
    fields.forEach((f, idx) => { map[f.id] = colorForFieldIndex(idx) })
    return map
  }, [fields])

  const fieldById = useMemo(() => {
    const map: Record<string, InteractivePickerField> = {}
    fields.forEach((f) => { map[f.id] = f })
    return map
  }, [fields])

  const attachmentsKey = useMemo(() => attachments.join('\0'), [attachments])

  const runOcrForPage = useCallback(
    async (pageIdx: number, loaded: LoadedPage[], opts?: RecognizeOptions) => {
      const page = loaded[pageIdx]
      if (!page) return

      const cacheKey = await buildOcrCacheKey({
        attachmentUrl: page.attachmentUrl,
        pageNumber: page.pageNumber,
        engine: OCR_ENGINE_ID,
        version: OCR_ENGINE_VERSION,
      })

      const cached = await readOcrCache(cacheKey)
      if (cached) {
        setPages((prev) => {
          const next = [...prev]
          if (next[pageIdx]) next[pageIdx] = { ...next[pageIdx], ocr: cached }
          return next
        })
        return
      }

      const ocr = await recognizeImageForInteractive(page.canvas, (p) => {
        setLoadingMessage(`OCR صفحة ${pageIdx + 1}/${loaded.length} - ${p.status} ${Math.round((p.progress || 0) * 100)}%`)
      }, { ...opts, documentType, dualPass: true })

      await writeOcrCache(cacheKey, ocr)
      setPages((prev) => {
        const next = [...prev]
        if (next[pageIdx]) next[pageIdx] = { ...next[pageIdx], ocr }
        return next
      })
    },
    [documentType]
  )

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadError('')
    setPages([])
    setLoadingMessage('جاري تحضير المستند...')
    const blobUrlsToRevoke: string[] = []

    ;(async () => {
      try {
        const loaded: LoadedPage[] = []
        for (let attIdx = 0; attIdx < attachments.length; attIdx++) {
          const url = attachments[attIdx]
          const name = (getAttachmentDisplayName ?? defaultDisplayName)(url)
          setLoadingMessage(`جاري تحضير المرفق ${attIdx + 1} / ${attachments.length}...`)

          const blob = await fetchAttachmentAsBlob(url, authToken)
          let kind = getAttachmentKindFromUrl(url)
          if (kind === 'other') kind = await probeAttachmentKindFromBlob(blob)

          if (kind === 'pdf') {
            const buf = await blob.arrayBuffer()
            const rendered: RenderedPdfPage[] = await renderAllPdfPages(buf)
            rendered.forEach((p) => {
              loaded.push({
                pageKey: `${url}#p${p.pageNumber}`,
                attachmentUrl: url,
                attachmentName: name,
                pageNumber: p.pageNumber,
                totalPagesInAttachment: rendered.length,
                canvas: p.canvas,
                dataUrl: p.canvas.toDataURL('image/png'),
                width: p.width,
                height: p.height,
                sharpness: assessImageQuality(p.canvas).sharpness,
              })
            })
          } else if (kind === 'image') {
            const objectUrl = URL.createObjectURL(blob)
            blobUrlsToRevoke.push(objectUrl)
            const img = await loadImageElement(objectUrl)
            const canvas = imageToCanvas(img)
            loaded.push({
              pageKey: `${url}#p1`,
              attachmentUrl: url,
              attachmentName: name,
              pageNumber: 1,
              totalPagesInAttachment: 1,
              canvas,
              dataUrl: canvas.toDataURL('image/png'),
              width: canvas.width,
              height: canvas.height,
              sharpness: assessImageQuality(canvas).sharpness,
            })
          }
        }

        if (cancelled) return
        if (!loaded.length) {
          setLoadError('لا توجد مرفقات قابلة للعرض (الصور أو PDF فقط).')
          setLoading(false)
          return
        }

        const qualityMsgs = new Set<string>()
        for (const p of loaded) {
          const q = assessImageQuality(p.canvas)
          q.warnings.forEach((w) => qualityMsgs.add(w))
        }
        if (qualityMsgs.size) {
          setQualityWarning(Array.from(qualityMsgs).slice(0, 3).join(' '))
        }

        setPages(loaded)
        setLoadingMessage('جاري التعرف على الكلمات (OCR)...')

        const queue = loaded.map((_, i) => i)
        const workers = Math.min(2, queue.length)
        const runWorker = async () => {
          while (queue.length && !cancelled) {
            const idx = queue.shift()!
            try {
              await runOcrForPage(idx, loaded)
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'فشل OCR'
              setPages((prev) => {
                const next = [...prev]
                if (next[idx]) next[idx] = { ...next[idx], ocrError: msg }
                return next
              })
            }
          }
        }
        await Promise.all(Array.from({ length: workers }, () => runWorker()))

        if (!cancelled) {
          setLoading(false)
          setLoadingMessage('')
        }
      } catch (err) {
        if (cancelled) return
        setLoadError(err instanceof Error ? err.message : 'تعذر تحضير المستند للنمط التفاعلي')
        setLoading(false)
      }
    })()

    return () => {
      cancelled = true
      blobUrlsToRevoke.forEach((u) => {
        try { URL.revokeObjectURL(u) } catch { /* ignore */ }
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attachmentsKey, authToken, runOcrForPage])

  useEffect(() => {
    return () => { void terminateInteractiveOcrWorker() }
  }, [])

  const currentPage = pages[currentPageIdx]

  const syncImageLayout = useCallback(() => {
    const img = imgRef.current
    if (!currentPage?.width || !currentPage?.height) return
    const dw = img?.clientWidth ?? 0
    const dh = img?.clientHeight ?? 0
    if (dw < 1 || dh < 1) return
    setImageLayout({ scaleX: dw / currentPage.width, scaleY: dh / currentPage.height })
  }, [currentPage])

  useEffect(() => {
    syncImageLayout()
    const img = imgRef.current
    if (!img) return
    const ro = new ResizeObserver(() => syncImageLayout())
    ro.observe(img)
    return () => ro.disconnect()
  }, [currentPageIdx, pages, currentPage?.ocr, zoom, syncImageLayout])

  const { scaleX, scaleY } = imageLayout

  /** Assignments linked to real OCR word boxes (required for template save). */
  const saveableAssignments = useMemo(() => {
    return assignments.filter((a) => {
      if (!a.wordIds.length) return false
      const page = pages.find((p) => p.pageKey === a.pageKey)
      if (!page?.ocr) return false
      return a.wordIds.some((id) => page.ocr!.words.some((w) => w.id === id))
    })
  }, [assignments, pages])

  const searchHighlightIds = useMemo(() => {
    if (!searchQuery.trim() || !currentPage?.ocr) return new Set<string>()
    const q = normalizeArabicForMatch(searchQuery)
    const ids = new Set<string>()
    for (const w of currentPage.ocr.words) {
      if (normalizeArabicForMatch(w.text).includes(q)) ids.add(w.id)
    }
    return ids
  }, [searchQuery, currentPage])

  const applyTemplateIfAny = useCallback(() => {
    if (!formId || !currentPage?.ocr) return
    const tpl = loadTemplate(formId)
    if (!tpl?.slots.length) return

    const newAssignments: FieldAssignment[] = []
    for (const slot of tpl.slots) {
      const word = findWordForRelBbox(currentPage.ocr.words, currentPage.width, currentPage.height, slot.bbox)
      if (!word) continue
      const text = cleanArabicForDisplay(word.text)
      onFillField(slot.fieldId, text)
      newAssignments.push({
        fieldId: slot.fieldId,
        text,
        pageKey: currentPage.pageKey,
        wordIds: [word.id],
        color: fieldColorById[slot.fieldId] || '#6366F1',
        confidence: word.confidence,
      })
    }
    if (newAssignments.length) {
      setAssignments((prev) => {
        const byField = new Map(prev.map((a) => [a.fieldId, a]))
        newAssignments.forEach((a) => byField.set(a.fieldId, a))
        return Array.from(byField.values())
      })
    }
  }, [formId, currentPage, onFillField, fieldColorById])

  useEffect(() => {
    if (currentPage?.ocr && formId) applyTemplateIfAny()
  }, [currentPage?.ocr, formId, applyTemplateIfAny])

  const pushUndo = useCallback((fieldId: string) => {
    const prevVal = formData[fieldId]
    const prevStr = typeof prevVal === 'string' ? prevVal : prevVal == null ? '' : String(prevVal)
    const prevAssignment = assignments.find((a) => a.fieldId === fieldId)
    setUndoStack((s) => [...s.slice(-19), { fieldId, previousValue: prevStr, previousAssignment: prevAssignment }])
  }, [formData, assignments])

  const handleUndo = useCallback(() => {
    setUndoStack((stack) => {
      if (!stack.length) return stack
      const last = stack[stack.length - 1]
      onFillField(last.fieldId, last.previousValue)
      setAssignments((prev) => {
        if (last.previousAssignment) {
          const without = prev.filter((a) => a.fieldId !== last.fieldId)
          return [...without, last.previousAssignment]
        }
        return prev.filter((a) => a.fieldId !== last.fieldId)
      })
      return stack.slice(0, -1)
    })
  }, [onFillField])

  const fillFieldWithText = useCallback(
    (fieldId: string, text: string, wordIds: string[], confidences?: number[]) => {
      const trimmed = cleanArabicForDisplay(text.trim())
      if (!fieldId || !trimmed || !currentPage) {
        setPendingSelection(null)
        return
      }

      pushUndo(fieldId)
      const field = fieldById[fieldId]
      let valueToApply = trimmed

      if (field?.type === 'number') {
        const parsed = extractNumber(trimmed)
        if (parsed !== null) valueToApply = String(parsed)
      } else if ((field?.type === 'dropdown' || field?.type === 'radio_group') && field.options?.length) {
        const lower = trimmed.toLowerCase()
        const match = field.options.find((opt) => opt.label.toLowerCase() === lower)
        if (match) valueToApply = match.label
      }

      let resolvedWordIds = wordIds
      let resolvedConfs = confidences
      if (!resolvedWordIds.length && currentPage.ocr) {
        const found = findWordsForValueOnPage(currentPage, trimmed)
        if (found.length) {
          resolvedWordIds = found.map((w) => w.id)
          resolvedConfs = found.map((w) => w.confidence)
        }
      }

      const minConf = resolvedConfs?.length ? Math.min(...resolvedConfs) : 100

      onFillField(fieldId, valueToApply)
      setAssignments((prev) => {
        const without = prev.filter((a) => a.fieldId !== fieldId)
        return [
          ...without,
          {
            fieldId,
            text: trimmed,
            pageKey: currentPage.pageKey,
            wordIds: resolvedWordIds,
            color: fieldColorById[fieldId] || '#6366F1',
            confidence: minConf,
          },
        ]
      })
      setPendingSelection(null)
      setHoverWordId('')
    },
    [currentPage, fieldById, fieldColorById, onFillField, pushUndo]
  )

  const handleWordClick = useCallback(
    (word: InteractiveOcrWord) => {
      if (lassoDraggingRef.current) return
      if (!currentPage) return
      const text = word.text
      if (focusedFieldId) {
        fillFieldWithText(focusedFieldId, text, [word.id], [word.confidence])
        return
      }
      setPendingSelection({ text, wordIds: [word.id], pageKey: currentPage.pageKey })
    },
    [currentPage, focusedFieldId, fillFieldWithText]
  )

  const handleLassoMouseDown = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!currentPage || hideOcrLayer || e.button !== 0) return
      const rect = overlayRef.current?.getBoundingClientRect()
      if (!rect) return
      const x = e.clientX - rect.left
      const y = e.clientY - rect.top
      lassoStartRef.current = { x, y }
      lassoDraggingRef.current = false
      setLassoRect({ x, y, w: 0, h: 0 })
    },
    [currentPage, hideOcrLayer]
  )

  const handleLassoMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!lassoStartRef.current) return
    const rect = overlayRef.current?.getBoundingClientRect()
    if (!rect) return
    const cx = e.clientX - rect.left
    const cy = e.clientY - rect.top
    const sx = lassoStartRef.current.x
    const sy = lassoStartRef.current.y
    if (Math.hypot(cx - sx, cy - sy) > 6) lassoDraggingRef.current = true
    setLassoRect({
      x: Math.min(sx, cx),
      y: Math.min(sy, cy),
      w: Math.abs(cx - sx),
      h: Math.abs(cy - sy),
    })
  }, [])

  const handleLassoMouseUp = useCallback(() => {
    if (!lassoStartRef.current || !lassoRect || !currentPage?.ocr) {
      lassoStartRef.current = null
      setLassoRect(null)
      lassoDraggingRef.current = false
      return
    }
    const minDim = 8
    if (lassoRect.w < minDim || lassoRect.h < minDim) {
      lassoStartRef.current = null
      setLassoRect(null)
      lassoDraggingRef.current = false
      return
    }

    const sx0 = lassoRect.x / scaleX
    const sy0 = lassoRect.y / scaleY
    const sx1 = (lassoRect.x + lassoRect.w) / scaleX
    const sy1 = (lassoRect.y + lassoRect.h) / scaleY

    const inside: InteractiveOcrWord[] = []
    for (const w of currentPage.ocr.words) {
      const cx = (w.bbox.x0 + w.bbox.x1) / 2
      const cy = (w.bbox.y0 + w.bbox.y1) / 2
      if (cx >= sx0 && cx <= sx1 && cy >= sy0 && cy <= sy1) inside.push(w)
    }

    lassoStartRef.current = null
    setLassoRect(null)
    lassoDraggingRef.current = false

    if (!inside.length) return

    const combined = combineWordsInReadingOrder(inside)
    const wordIds = inside.map((w) => w.id)
    const confs = inside.map((w) => w.confidence)

    if (focusedFieldId) {
      fillFieldWithText(focusedFieldId, combined, wordIds, confs)
    } else {
      setPendingSelection({ text: combined, wordIds, pageKey: currentPage.pageKey })
    }
  }, [lassoRect, currentPage, scaleX, scaleY, focusedFieldId, fillFieldWithText])

  const handleClearAssignment = useCallback(
    (fieldId: string) => {
      pushUndo(fieldId)
      onFillField(fieldId, '')
      setAssignments((prev) => prev.filter((a) => a.fieldId !== fieldId))
    },
    [onFillField, pushUndo]
  )

  const handleSaveTemplate = useCallback(() => {
    if (!formId || !saveableAssignments.length) {
      setTemplateSaveNotice('اربط الحقول بكلمات على المستند (انقر كلمة أو اسحب مستطيلاً) ثم احفظ القالب.')
      return
    }
    const slots: TemplateSlot[] = []
    for (const a of saveableAssignments) {
      const page = pages.find((p) => p.pageKey === a.pageKey)
      if (!page?.ocr) continue
      const words = a.wordIds
        .map((id) => page.ocr!.words.find((w) => w.id === id))
        .filter((w): w is InteractiveOcrWord => Boolean(w))
      if (!words.length) continue
      slots.push({
        fieldId: a.fieldId,
        bbox: words.length === 1 ? toRelBbox(words[0], page.width, page.height) : unionRelBbox(words, page.width, page.height),
        text: a.text,
      })
    }
    if (!slots.length) {
      setTemplateSaveNotice('لم يتم العثور على مواقع كلمات صالحة للحفظ. جرّب الربط من المستند مباشرة.')
      return
    }
    saveTemplate({ formId, updatedAt: Date.now(), slots })
    setTemplateSaveNotice(`تم حفظ القالب (${slots.length} حقل). سيُطبَّق تلقائياً على المستندات المشابهة.`)
  }, [formId, saveableAssignments, pages])

  const handleAutoFillAll = useCallback(() => {
    const ocrPages = pages
      .filter((p) => p.ocr)
      .map((p) => ({ width: p.width, height: p.height, words: p.ocr!.words }))
    const geo = buildAutoFillFromWords(ocrPages, fields)
    const allText = pages.flatMap((p) => p.ocr?.words.map((w) => w.text) ?? []).join('\n')
    const textBased = buildAutoFillSuggestions(allText, fields)
    const merged = { ...textBased, ...geo }
    if (!Object.keys(merged).length) return
    setAutoFillPreview(merged)
  }, [pages, fields])

  const applyAutoFillPreview = useCallback(() => {
    if (!autoFillPreview) return
    for (const [fieldId, value] of Object.entries(autoFillPreview)) {
      if (value) fillFieldWithText(fieldId, value, [], [85])
    }
    setAutoFillPreview(null)
  }, [autoFillPreview, fillFieldWithText])

  const handleCloudOcr = useCallback(async () => {
    if (!onCloudOcrRequest || !currentPage) return
    setCloudOcrLoading(true)
    try {
      const raw = await onCloudOcrRequest(currentPage.attachmentUrl)
      const text = collectTextFromOcrPayload(raw).join('\n').trim() || (typeof raw === 'string' ? raw : '')
      if (!text) return
      setPages((prev) => {
        const next = [...prev]
        const p = next[currentPageIdx]
        if (!p?.ocr) return prev
        next[currentPageIdx] = { ...p, ocr: mergeCloudTextIntoPage(p.ocr, text) }
        return next
      })
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'فشل التعرف الضوئي السحابي')
    } finally {
      setCloudOcrLoading(false)
    }
  }, [onCloudOcrRequest, currentPage, currentPageIdx])

  const handleReOcrPage = useCallback(async () => {
    if (!currentPage) return
    const field = focusedFieldId ? fieldById[focusedFieldId] : undefined
    const opts: RecognizeOptions = { ...recognizeOptionsForField(field), documentType, dualPass: true }
    setPages((prev) => {
      const next = [...prev]
      next[currentPageIdx] = { ...next[currentPageIdx], ocr: undefined, ocrError: undefined }
      return next
    })
    try {
      await runOcrForPage(currentPageIdx, pages, opts)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'فشل OCR'
      setPages((prev) => {
        const next = [...prev]
        next[currentPageIdx] = { ...next[currentPageIdx], ocrError: msg }
        return next
      })
    }
  }, [currentPage, currentPageIdx, focusedFieldId, fieldById, pages, runOcrForPage, documentType])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPendingSelection(null)
        setFocusedFieldId('')
        setLassoRect(null)
        lassoStartRef.current = null
        setAutoFillPreview(null)
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault()
        handleUndo()
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault()
        searchInputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [handleUndo])

  const renderWordBoxes = () => {
    if (!currentPage?.ocr || hideOcrLayer) return null
    return (
      <>
        {currentPage.ocr.words.map((w) => {
          const isHovered = hoverWordId === w.id
          const isPending = pendingSelection?.wordIds.includes(w.id) && pendingSelection.pageKey === currentPage.pageKey
          const assignment = assignments.find((a) => a.pageKey === currentPage.pageKey && a.wordIds.includes(w.id))
          const isSearchHit = searchHighlightIds.has(w.id)
          const color = assignment?.color || (focusedFieldId ? fieldColorById[focusedFieldId] : '#6366F1') || '#6366F1'
          const conf = assignment?.confidence ?? w.confidence

          const style: React.CSSProperties = {
            position: 'absolute',
            left: `${w.bbox.x0 * scaleX}px`,
            top: `${w.bbox.y0 * scaleY}px`,
            width: `${Math.max(2, (w.bbox.x1 - w.bbox.x0) * scaleX)}px`,
            height: `${Math.max(2, (w.bbox.y1 - w.bbox.y0) * scaleY)}px`,
            border: assignment
              ? `2px solid ${color}`
              : isPending || isSearchHit
                ? `2px solid ${color}`
                : isHovered
                  ? `2px solid ${color}`
                  : `1px solid ${confidenceBorder(conf)}`,
            background: assignment
              ? `${color}22`
              : isPending || isSearchHit
                ? `${color}33`
                : confidenceColor(conf),
            cursor: 'pointer',
            borderRadius: '3px',
            boxSizing: 'border-box',
          }
          return (
            <div
              key={w.id}
              data-word-id={w.id}
              style={style}
              title={`${w.text} (${Math.round(w.confidence)}%)${assignment ? ` → ${fieldById[assignment.fieldId]?.label}` : ''}`}
              onMouseEnter={() => setHoverWordId(w.id)}
              onMouseLeave={() => setHoverWordId((prev) => (prev === w.id ? '' : prev))}
              onClick={(e) => {
                e.stopPropagation()
                handleWordClick(w)
              }}
            />
          )
        })}
        {lassoRect && (
          <div
            style={{
              position: 'absolute',
              left: `${lassoRect.x}px`,
              top: `${lassoRect.y}px`,
              width: `${lassoRect.w}px`,
              height: `${lassoRect.h}px`,
              border: '2px dashed #6366F1',
              background: 'rgba(99, 102, 241, 0.12)',
              pointerEvents: 'none',
              borderRadius: '4px',
            }}
          />
        )}
      </>
    )
  }

  const renderPendingPopup = () => {
    if (!pendingSelection) return null
    const suggestedIds = suggestFieldsForText(pendingSelection.text, fields)
    const splitSuggestions = splitSelectionForFields(pendingSelection.text, fields)
    return (
      <div className="absolute z-30 top-3 left-3 right-3 sm:right-auto sm:max-w-md bg-white border border-indigo-200 shadow-xl rounded-xl p-3" dir="rtl">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-bold text-indigo-700">القيمة المختارة</p>
            <p className="text-sm text-gray-900 font-semibold break-words">{pendingSelection.text}</p>
          </div>
          <button type="button" onClick={() => setPendingSelection(null)} className="text-gray-400 hover:text-gray-600" aria-label="إلغاء">
            <X size={16} />
          </button>
        </div>
        {splitSuggestions.length > 0 && (
          <div className="mt-2 p-2 rounded-lg bg-sky-50 border border-sky-100 space-y-1">
            <p className="text-[10px] font-bold text-sky-800">اقتراحات متعددة:</p>
            {splitSuggestions.map((s) => (
              <button
                key={`${s.fieldId}-${s.reason}`}
                type="button"
                onClick={() => fillFieldWithText(s.fieldId, s.value, pendingSelection.wordIds)}
                className="w-full text-right px-2 py-1 text-[11px] rounded border border-sky-200 bg-white hover:bg-sky-50"
              >
                <span className="font-semibold">{fieldById[s.fieldId]?.label}</span>
                <span className="text-sky-700 mr-1">({s.reason})</span>
                <span className="block text-gray-700 truncate">{s.value}</span>
              </button>
            ))}
          </div>
        )}
        <p className="text-xs text-gray-600 mt-2">اختر الحقل:</p>
        <div className="mt-2 max-h-44 overflow-auto pr-1 space-y-1">
          {fields.map((f) => {
            const rank = suggestedIds.indexOf(f.id)
            const isSuggested = rank >= 0 && rank < 3
            return (
              <button
                type="button"
                key={f.id}
                onClick={() => fillFieldWithText(f.id, pendingSelection.text, pendingSelection.wordIds)}
                className={`w-full text-right px-2 py-1.5 text-xs rounded-md border transition-colors ${
                  isSuggested ? 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900' : 'border-gray-200 bg-white hover:bg-gray-50 text-gray-800'
                }`}
              >
                <span className="font-semibold">{f.label}</span>
                {isSuggested && <span className="mr-1 text-emerald-700 text-[10px]">(اقتراح)</span>}
              </button>
            )
          })}
        </div>
      </div>
    )
  }

  const renderAutoFillPreview = () => {
    if (!autoFillPreview) return null
    return (
      <div className="absolute z-30 bottom-3 left-3 right-3 sm:right-auto sm:max-w-lg bg-white border border-emerald-200 shadow-xl rounded-xl p-3" dir="rtl">
        <p className="text-xs font-bold text-emerald-800 mb-2">معاينة التعبئة التلقائية</p>
        <ul className="text-xs space-y-1 max-h-40 overflow-auto">
          {Object.entries(autoFillPreview).map(([fid, val]) => (
            <li key={fid} className="flex justify-between gap-2 border-b border-gray-100 pb-1">
              <span className="font-semibold text-gray-800">{fieldById[fid]?.label || fid}</span>
              <span className="text-gray-600 truncate">{val}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex gap-2 justify-end">
          <button type="button" onClick={() => setAutoFillPreview(null)} className="px-3 py-1 text-xs rounded-lg border border-gray-200">إلغاء</button>
          <button type="button" onClick={applyAutoFillPreview} className="px-3 py-1 text-xs rounded-lg bg-emerald-600 text-white font-bold">تطبيق الكل</button>
        </div>
      </div>
    )
  }

  const lowConfidenceFields = assignments.filter((a) => a.confidence < 70)

  return (
    <div className="bg-white rounded-2xl border-2 border-indigo-200 shadow-lg overflow-hidden" dir="rtl">
      <div className="bg-gradient-to-l from-indigo-50 to-purple-50 px-4 py-3 border-b border-indigo-100 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
            <ScanSearch size={18} />
          </div>
          <div>
            <h3 className="text-base font-black text-indigo-900">النمط التفاعلي للتعرف الضوئي</h3>
            <p className="text-xs text-indigo-700">اضغط كلمة أو اسحب مستطيلاً. Ctrl+Z تراجع · Ctrl+F بحث.</p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={documentType}
            onChange={(e) => setDocumentType(e.target.value as 'auto' | 'form' | 'id_card')}
            className="text-[11px] font-bold border border-slate-200 rounded-lg px-2 py-1.5 bg-white text-slate-700"
            title="نوع المستند"
          >
            <option value="auto">تلقائي</option>
            <option value="form">نموذج</option>
            <option value="id_card">هوية/بطاقة</option>
          </select>
          <button type="button" onClick={handleUndo} disabled={!undoStack.length} className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-bold rounded-lg border border-slate-200 bg-white disabled:opacity-40" title="تراجع">
            <Undo2 size={12} /> تراجع
          </button>
          <button type="button" onClick={handleAutoFillAll} disabled={!pages.some((p) => p.ocr)} className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-bold rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 disabled:opacity-40">
            <Wand2 size={12} /> تعبئة تلقائية
          </button>
          {onCloudOcrRequest && (
            <button type="button" onClick={() => void handleCloudOcr()} disabled={cloudOcrLoading || !currentPage} className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-bold rounded-lg border border-sky-200 bg-sky-50 text-sky-800 disabled:opacity-40">
              {cloudOcrLoading ? <Loader2 size={12} className="animate-spin" /> : <Cloud size={12} />}
              تحسين الدقة
            </button>
          )}
          {formId && (
            <button
              type="button"
              onClick={handleSaveTemplate}
              disabled={saveableAssignments.length === 0}
              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-bold rounded-lg border border-violet-200 bg-violet-50 text-violet-800 disabled:opacity-40"
              title={
                saveableAssignments.length === 0
                  ? 'فعّل حقلاً ثم اختر كلماته من المستند (نقرة أو سحب). التعبئة اليدوية وحدها لا تكفي.'
                  : `حفظ ${saveableAssignments.length} موقع حقل`
              }
            >
              <Save size={12} /> حفظ القالب
            </button>
          )}
          <button type="button" onClick={() => void handleReOcrPage()} disabled={!currentPage} className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-bold rounded-lg border border-indigo-200 bg-white text-indigo-700">
            <RefreshCw size={12} /> إعادة OCR
          </button>
          <button type="button" onClick={() => setHideOcrLayer((v) => !v)} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold rounded-lg border border-indigo-200 bg-white text-indigo-700">
            <MousePointerClick size={12} />
            {hideOcrLayer ? 'إظهار الصناديق' : 'إخفاء الصناديق'}
          </button>
          {onClose && (
            <button type="button" onClick={onClose} className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-gray-200 bg-white" aria-label="إغلاق">
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {qualityWarning && (
        <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 flex items-center gap-2 text-xs text-amber-900" dir="rtl">
          <AlertTriangle size={14} className="flex-shrink-0" />
          {qualityWarning}
        </div>
      )}

      {templateSaveNotice && (
        <div className="px-4 py-2 bg-violet-50 border-b border-violet-200 text-xs text-violet-900" dir="rtl">
          {templateSaveNotice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-0">
        <div className="lg:col-span-8 relative bg-slate-50 min-h-[400px]">
          {loading && (
            <div className="absolute inset-0 z-40 bg-white/85 backdrop-blur-sm flex items-center justify-center">
              <Loader2 size={26} className="animate-spin text-indigo-700" />
              <p className="text-sm font-bold text-indigo-700 mr-2">{loadingMessage}</p>
            </div>
          )}
          {!loading && loadError && <p className="p-6 text-center text-rose-700 text-sm font-bold">{loadError}</p>}

          {!loading && !loadError && currentPage && (
            <>
              <div className="px-3 py-2 border-b border-slate-200 bg-white flex items-center justify-between gap-2 flex-wrap text-xs">
                <span className="font-bold">{currentPage.attachmentName} • ص {currentPage.pageNumber}/{currentPage.totalPagesInAttachment} • {currentPageIdx + 1}/{pages.length}</span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <div className="relative">
                    <Search size={12} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      ref={searchInputRef}
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="بحث (Ctrl+F)..."
                      className="pr-7 pl-2 py-1 text-[11px] border border-slate-200 rounded-md w-36"
                      dir="rtl"
                    />
                  </div>
                  <button type="button" onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.15) * 100) / 100))} disabled={zoom <= 0.5} className="w-7 h-7 rounded border border-slate-200 bg-white disabled:opacity-40"><ZoomOut size={14} /></button>
                  <span className="text-[11px] font-bold min-w-[2.5rem] text-center">{Math.round(zoom * 100)}%</span>
                  <button type="button" onClick={() => setZoom((z) => Math.min(2.5, Math.round((z + 0.15) * 100) / 100))} disabled={zoom >= 2.5} className="w-7 h-7 rounded border border-slate-200 bg-white disabled:opacity-40"><ZoomIn size={14} /></button>
                  <button type="button" disabled={currentPageIdx === 0} onClick={() => setCurrentPageIdx((i) => Math.max(0, i - 1))} className="px-2 py-1 rounded border border-slate-200 bg-white disabled:opacity-50"><ChevronRight size={12} /> السابق</button>
                  <button type="button" disabled={currentPageIdx >= pages.length - 1} onClick={() => setCurrentPageIdx((i) => Math.min(pages.length - 1, i + 1))} className="px-2 py-1 rounded border border-slate-200 bg-white disabled:opacity-50">التالي <ChevronLeft size={12} /></button>
                </div>
              </div>

              <div
                className="relative overflow-auto max-h-[68vh]"
                onMouseMove={handleLassoMouseMove}
                onMouseUp={handleLassoMouseUp}
                onMouseLeave={handleLassoMouseUp}
              >
                <div
                  ref={overlayRef}
                  className="relative inline-block min-w-full"
                  style={{ width: zoom === 1 ? '100%' : `${100 * zoom}%` }}
                  onMouseDown={handleLassoMouseDown}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img ref={imgRef} src={currentPage.dataUrl} alt="" className="w-full h-auto block select-none" draggable={false} onLoad={syncImageLayout} />
                  <div className="absolute inset-0" style={{ pointerEvents: hideOcrLayer ? 'none' : 'auto' }}>
                    {renderWordBoxes()}
                    {renderPendingPopup()}
                    {renderAutoFillPreview()}
                  </div>
                </div>
                {currentPage.ocrError && (
                  <p className="absolute bottom-3 right-3 bg-rose-50 border border-rose-200 rounded-lg px-3 py-1.5 text-xs text-rose-700 font-semibold">{currentPage.ocrError}</p>
                )}
                {!currentPage.ocr && !currentPage.ocrError && (
                  <p className="absolute bottom-3 right-3 bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-1.5 text-xs text-indigo-700 font-semibold flex items-center gap-2">
                    <Loader2 size={12} className="animate-spin" /> جاري OCR...
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        <div className="lg:col-span-4 border-r border-slate-200 bg-white max-h-[78vh] overflow-y-auto">
          <div className="p-3 border-b border-slate-100 bg-slate-50">
            <p className="text-xs font-black text-slate-800">حقول النموذج</p>
            <p className="text-[11px] text-slate-600 mt-0.5">اضغط حقلاً ثم اختر كلمات من المستند. اسحب مستطيلاً لاختيار عدة كلمات.</p>
            <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-600">
              <MoveDiagonal size={12} className="text-indigo-600" />
              <span>الأصفر/الأحمر = ثقة منخفضة في OCR</span>
            </div>
          </div>

          {lowConfidenceFields.length > 0 && (
            <div className="mx-3 mt-2 p-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex gap-2" dir="rtl">
              <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
              <span>{lowConfidenceFields.length} حقل(اً) بدقة منخفضة — يُنصح بالمراجعة.</span>
            </div>
          )}

          <div className="divide-y divide-slate-100">
            {fields.map((f) => {
              const color = fieldColorById[f.id] || '#6366F1'
              const isFocused = focusedFieldId === f.id
              const assignment = assignments.find((a) => a.fieldId === f.id)
              const currentValue = formData[f.id]
              const display = typeof currentValue === 'string' ? currentValue : currentValue == null ? '' : String(currentValue)
                      const needsReview = assignment && assignment.confidence < 70
              return (
                <div
                  key={f.id}
                  className={`p-2.5 cursor-pointer ${isFocused ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}
                  onClick={() => { setFocusedFieldId((c) => (c === f.id ? '' : f.id)); setPendingSelection(null) }}
                >
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 w-3 h-3 rounded-sm flex-shrink-0" style={{ backgroundColor: color }} />
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between gap-1">
                        <p className="text-xs font-bold text-slate-900 truncate">{f.label}</p>
                        {assignment && (
                          <button type="button" onClick={(e) => { e.stopPropagation(); handleClearAssignment(f.id) }} className="text-rose-500"><Eraser size={12} /></button>
                        )}
                      </div>
                      {display && <p className="text-[11px] text-slate-700 mt-1 break-words bg-white border rounded px-1.5 py-1">{display}</p>}
                      {needsReview && (
                        <p className="text-[10px] text-amber-700 mt-1 font-semibold flex items-center gap-1">
                          <AlertTriangle size={10} /> يحتاج مراجعة ({Math.round(assignment.confidence)}%)
                        </p>
                      )}
                      {isFocused && (
                        <p className="text-[10px] text-indigo-700 mt-1 font-semibold flex items-center gap-1">
                          <MousePointerClick size={10} /> اضغط كلمات في المستند
                        </p>
                      )}
                      {assignment && !isFocused && (
                        <p className="text-[10px] text-emerald-700 mt-1 font-semibold flex items-center gap-1"><Check size={10} /> تم الالتقاط</p>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {focusedFieldId && (
            <div className="sticky bottom-0 bg-indigo-600 text-white p-2.5 text-xs flex justify-between">
              <span className="font-bold">وضع الالتقاط: {fieldById[focusedFieldId]?.label}</span>
              <button type="button" onClick={() => setFocusedFieldId('')} className="px-2 py-1 rounded bg-white text-indigo-700 font-bold">إلغاء</button>
            </div>
          )}

          <div className="p-3 border-t">
            <button
              type="button"
              onClick={() => { setAssignments([]); fields.forEach((f) => onFillField(f.id, '')) }}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg border border-rose-200 bg-rose-50 text-rose-700"
            >
              <RefreshCw size={12} /> مسح كل ما تم التقاطه
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}