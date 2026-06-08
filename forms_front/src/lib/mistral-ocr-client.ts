'use client'

type ApiEnvelope<T> = {
  success: boolean
  message?: string
  data: T
}

export type OcrProcessRequest = {
  submissionId?: string
  model?: string
  tableFormat?: string
  extractHeader?: boolean
  extractFooter?: boolean
  confidenceScoresGranularity?: string
  includeImageBase64?: boolean
}

export type OcrBatchCreateRequest = OcrProcessRequest & {
  fileIds?: string[]
  attachmentUrls?: string[]
  metadata?: Record<string, string>
}

export type OcrBatchCreateResponse = {
  batchJobId: string
  status: string
  endpoint: string
  requestCount: number
}

export type OcrBatchStatusResponse = {
  batchJobId: string
  status: string
  outputFileId?: string
  errorFileId?: string
  raw: unknown
}

async function parseEnvelope<T>(response: Response, fallbackMessage: string): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as Partial<ApiEnvelope<T>>
  if (!response.ok || !body.success || body.data === undefined || body.data === null) {
    throw new Error(body.message || fallbackMessage)
  }
  return body.data
}

export async function runFileOcr(
  token: string | null,
  fileId: string,
  payload: OcrProcessRequest
): Promise<unknown> {
  const response = await fetch(`/api/files/ocr/${encodeURIComponent(fileId)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  })

  return await parseEnvelope<unknown>(response, 'فشل تنفيذ OCR لهذا الملف')
}

export async function runAttachmentUrlOcr(
  token: string | null,
  attachmentUrl: string,
  payload: OcrProcessRequest
): Promise<unknown> {
  const response = await fetch('/api/files/ocr/by-url', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      ...payload,
      attachmentUrl,
    }),
  })

  return await parseEnvelope<unknown>(response, 'فشل تنفيذ OCR لهذا الرابط')
}

export async function createOcrBatch(
  token: string | null,
  payload: OcrBatchCreateRequest
): Promise<OcrBatchCreateResponse> {
  const response = await fetch('/api/files/ocr/batch', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  })

  return await parseEnvelope<OcrBatchCreateResponse>(response, 'فشل إنشاء مهمة OCR المجمعة')
}

export async function getOcrBatchStatus(
  token: string | null,
  batchJobId: string
): Promise<OcrBatchStatusResponse> {
  const response = await fetch(`/api/files/ocr/batch/${encodeURIComponent(batchJobId)}`, {
    method: 'GET',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    cache: 'no-store',
  })

  return await parseEnvelope<OcrBatchStatusResponse>(response, 'فشل جلب حالة مهمة OCR')
}
