'use client'

import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'

let pdfjsModulePromise: Promise<typeof import('pdfjs-dist')> | null = null

async function loadPdfJs(): Promise<typeof import('pdfjs-dist')> {
  if (pdfjsModulePromise) return pdfjsModulePromise

  pdfjsModulePromise = (async () => {
    const pdfjs = await import('pdfjs-dist')
    // The worker file is served from /public/pdfjs/pdf.worker.min.mjs (copied at install/build time).
    pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs'
    return pdfjs
  })()

  return pdfjsModulePromise
}

/** ~300 DPI render width for A4 pages. */
export const PDF_OCR_TARGET_WIDTH_PX = 2480

export type RenderedPdfPage = {
  pageNumber: number
  canvas: HTMLCanvasElement
  width: number
  height: number
}

/**
 * Load a PDF (via URL or ArrayBuffer) into memory.
 */
export async function loadPdfDocument(source: string | ArrayBuffer | Uint8Array): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfJs()
  if (typeof source === 'string') {
    return await pdfjs.getDocument({ url: source }).promise
  }
  return await pdfjs.getDocument({ data: source }).promise
}

/**
 * Render a single page to a high-DPI canvas suitable for both display and Tesseract OCR.
 * `targetWidthPx` is the maximum rendered pixel width (height is computed to keep aspect ratio).
 */
export async function renderPdfPageToCanvas(
  page: PDFPageProxy,
  targetWidthPx = PDF_OCR_TARGET_WIDTH_PX
): Promise<HTMLCanvasElement> {
  const baseViewport = page.getViewport({ scale: 1 })
  // Aim for ~300 DPI on A4; cap scale at 4× to keep memory sane.
  const scale = Math.max(1, Math.min(4, targetWidthPx / baseViewport.width))
  const viewport = page.getViewport({ scale })

  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)

  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Failed to create 2D canvas context for PDF rendering')

  await page.render({ canvasContext: ctx, viewport, canvas } as Parameters<PDFPageProxy['render']>[0]).promise

  return canvas
}

/**
 * Render every page of a PDF to in-memory canvases.
 */
export async function renderAllPdfPages(
  source: string | ArrayBuffer | Uint8Array,
  targetWidthPx = PDF_OCR_TARGET_WIDTH_PX
): Promise<RenderedPdfPage[]> {
  const pdf = await loadPdfDocument(source)
  const pages: RenderedPdfPage[] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i)
    const canvas = await renderPdfPageToCanvas(page, targetWidthPx)
    pages.push({
      pageNumber: i,
      canvas,
      width: canvas.width,
      height: canvas.height,
    })
    try {
      page.cleanup()
    } catch {
      // ignore
    }
  }
  try {
    await pdf.destroy()
  } catch {
    // ignore
  }
  return pages
}

/**
 * Convert a canvas to a PNG data URL — used for rendering as <img src=...> in the React tree.
 */
export function canvasToDataUrl(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL('image/png')
}

/**
 * Fetch any URL (cross-origin friendly when our server proxies it) into a Blob,
 * then load it as a regular HTMLImageElement for image inputs (PNG/JPG).
 */
export async function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`))
    img.src = url
  })
}

/**
 * Convert an HTMLImageElement to a canvas of equivalent dimensions (so we can pass it to Tesseract
 * and also compute consistent pixel coordinates for the overlay).
 */
export function imageToCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth || img.width
  canvas.height = img.naturalHeight || img.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Failed to create canvas for image')
  ctx.drawImage(img, 0, 0)
  return canvas
}
