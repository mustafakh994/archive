'use client'

import React, { useEffect, useState } from 'react'
import { useSubmissionStore } from '@/lib/store/useSubmissionStore'
import { FormSubmission } from '@/lib/api/client'
import { jsPDF } from 'jspdf'
import { 
  X,
  Download,
  Clock,
  User,
  FileText,
  Tag,
  File,
  ExternalLink,
  Sparkles,
  RefreshCw
} from 'lucide-react'
import { DetailDate, TableDate } from '@/components/ui/DateDisplay'
import { useAuthStore } from '@/lib/store/useAuthStore'
import {
  isApiAttachmentDownloadUrl,
  fetchAttachmentWithAuth,
  triggerBrowserDownload,
  openAttachmentInNewTabWithAuth,
  downloadFileAsBlob,
} from '@/lib/attachment-download-client'
import { normalizeAttachmentUrl } from '@/lib/attachment-url'
import {
  runFileOcr,
  runAttachmentUrlOcr,
  createOcrBatch,
  getOcrBatchStatus,
  type OcrBatchStatusResponse,
} from '@/lib/mistral-ocr-client'

interface SubmissionViewerProps {
  submissionId?: string
  submission?: FormSubmission
  onClose?: () => void
  showExportOptions?: boolean
}

export default function SubmissionViewer({ 
  submissionId, 
  submission: propSubmission, 
  onClose,
  showExportOptions = true 
}: SubmissionViewerProps) {
  const { token } = useAuthStore()
  const {
    currentSubmission,
    isLoading,
    error,
    fetchSubmission,
    clearError
  } = useSubmissionStore()

  const [exportFormat, setExportFormat] = useState<'json' | 'csv'>('json')
  const [expandedImage, setExpandedImage] = useState<string | null>(null)
  const [isExportingImagesPdf, setIsExportingImagesPdf] = useState(false)
  const [singleOcrBusyFileId, setSingleOcrBusyFileId] = useState<string | null>(null)
  const [ocrMessage, setOcrMessage] = useState<string | null>(null)
  const [ocrLastResult, setOcrLastResult] = useState<unknown | null>(null)
  const [ocrBatchStatus, setOcrBatchStatus] = useState<OcrBatchStatusResponse | null>(null)
  const [ocrStatusLoading, setOcrStatusLoading] = useState(false)
  const [ocrPollingBatchId, setOcrPollingBatchId] = useState<string | null>(null)

  // Use prop submission or fetch from store
  const submission = propSubmission || currentSubmission

  useEffect(() => {
    if (submissionId && !propSubmission) {
      fetchSubmission(submissionId)
    }
  }, [submissionId, propSubmission, fetchSubmission])

  useEffect(() => {
    return () => {
      clearError()
    }
  }, [clearError])

  useEffect(() => {
    if (!ocrPollingBatchId) return
    const timer = setInterval(() => {
      void refreshOcrBatchStatus(ocrPollingBatchId)
    }, 3000)
    return () => clearInterval(timer)
  }, [ocrPollingBatchId])

  const getFileExtension = (url: string): string => {
    try {
      // Handle both full URLs and relative paths
      if (url.startsWith('http')) {
        const urlObj = new URL(url)
        const pathname = urlObj.pathname
        const extension = pathname.split('.').pop()?.toLowerCase() || ''
        return extension
      } else {
        // Handle relative paths like /uploads/...
        const extension = url.split('.').pop()?.toLowerCase() || ''
        return extension
      }
    } catch {
      return ''
    }
  }

  const getFileType = (url: string): 'image' | 'pdf' | 'video' | 'audio' | 'document' | 'other' => {
    const ext = getFileExtension(url)
    
    const imageExts = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp']
    const videoExts = ['mp4', 'webm', 'ogg', 'mov', 'avi']
    const audioExts = ['mp3', 'wav', 'ogg', 'aac', 'm4a']
    const documentExts = ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv']
    
    // Check for base64 image data
    if (url.startsWith('data:image/')) return 'image'
    
    // Check for raw base64 data that looks like an image
    if (url.length > 50 && 
        !url.includes(' ') && 
        !url.includes('\n') && 
        /^[A-Za-z0-9+/]+=*$/.test(url) && 
        (url.includes('iVBORw0KGgo') || url.includes('/9j/') || 
         url.includes('SuQmCC') || url.includes('AAAAB3NzaC1yc2E'))) {
      return 'image'
    }
    
    if (imageExts.includes(ext)) return 'image'
    if (ext === 'pdf') return 'pdf'
    if (videoExts.includes(ext)) return 'video'
    if (audioExts.includes(ext)) return 'audio'
    if (documentExts.includes(ext)) return 'document'
    
    return 'other'
  }

  const extractFileIdFromAttachmentUrl = (url: string): string | null => {
    const normalized = normalizeAttachmentUrl(url)
    const match = normalized.match(/\/api\/files\/download\/([0-9a-fA-F-]{36})(?:$|[/?#])/)
    return match?.[1] ?? null
  }

  const collectFileIds = (urls: string[]): string[] => {
    const ids = urls.map(extractFileIdFromAttachmentUrl).filter((x): x is string => Boolean(x))
    return Array.from(new Set(ids))
  }

  const refreshOcrBatchStatus = async (batchId?: string) => {
    const targetBatchId = (batchId || ocrBatchStatus?.batchJobId || '').trim()
    if (!targetBatchId) return
    setOcrStatusLoading(true)
    try {
      const status = await getOcrBatchStatus(token, targetBatchId)
      setOcrBatchStatus(status)
      setOcrMessage(`حالة Batch OCR: ${status.status}`)
      const normalized = status.status.toUpperCase()
      if (normalized === 'SUCCESS' || normalized === 'FAILED' || normalized === 'CANCELLED' || normalized === 'TIMEOUT_EXCEEDED') {
        setOcrPollingBatchId(null)
      }
    } catch (e) {
      setOcrMessage(e instanceof Error ? e.message : 'فشل جلب حالة Batch OCR')
      setOcrPollingBatchId(null)
    } finally {
      setOcrStatusLoading(false)
    }
  }

  const runSingleAttachmentOcr = async (fileId: string) => {
    if (!token) {
      setOcrMessage('يجب تسجيل الدخول أولاً.')
      return
    }
    setSingleOcrBusyFileId(fileId)
    setOcrMessage(null)
    try {
      const result = await runFileOcr(token, fileId, {
        submissionId: submission?.id,
      })
      setOcrLastResult(result)
      setOcrMessage('تم تنفيذ OCR للملف بنجاح.')
    } catch (e) {
      setOcrMessage(e instanceof Error ? e.message : 'فشل تنفيذ OCR')
    } finally {
      setSingleOcrBusyFileId(null)
    }
  }

  const runSingleAttachmentUrlOcr = async (attachmentUrl: string) => {
    if (!token) {
      setOcrMessage('يجب تسجيل الدخول أولاً.')
      return
    }
    setSingleOcrBusyFileId(attachmentUrl)
    setOcrMessage(null)
    try {
      const result = await runAttachmentUrlOcr(token, attachmentUrl, {
        submissionId: submission?.id,
      })
      setOcrLastResult(result)
      setOcrMessage('تم تنفيذ OCR للرابط بنجاح.')
    } catch (e) {
      setOcrMessage(e instanceof Error ? e.message : 'فشل تنفيذ OCR')
    } finally {
      setSingleOcrBusyFileId(null)
    }
  }

  const runBatchAttachmentOcr = async (urls: string[]) => {
    if (!token) {
      setOcrMessage('يجب تسجيل الدخول أولاً.')
      return
    }
    const fileIds = collectFileIds(urls)
    const attachmentUrls = urls
      .map((x) => normalizeAttachmentUrl(x))
      .filter((x) => Boolean(x))
    if (fileIds.length === 0 && attachmentUrls.length === 0) {
      setOcrMessage('لا يمكن تنفيذ OCR: لا توجد مرفقات صالحة.')
      return
    }

    setOcrStatusLoading(true)
    setOcrMessage(null)
    try {
      const created = await createOcrBatch(token, {
        fileIds,
        attachmentUrls,
        metadata: { source: 'submission-viewer' },
      })
      setOcrMessage(`تم إنشاء Batch OCR بنجاح. Job ID: ${created.batchJobId}`)
      await refreshOcrBatchStatus(created.batchJobId)
      setOcrPollingBatchId(created.batchJobId)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'فشل إنشاء Batch OCR'
      const isBatchPlanLimit = /402|free trial|batch jobs this big|subscribe/i.test(msg)

      if (!isBatchPlanLimit) {
        setOcrMessage(msg)
        return
      }

      // Fallback for free-trial / batch-disabled accounts.
      try {
        let successCount = 0
        for (const fileId of fileIds) {
          await runFileOcr(token, fileId, {
            submissionId: submission?.id,
          })
          successCount += 1
        }
        for (const url of attachmentUrls) {
          await runAttachmentUrlOcr(token, url, {
            submissionId: submission?.id,
          })
          successCount += 1
        }

        setOcrPollingBatchId(null)
        setOcrBatchStatus({
          batchJobId: 'sync-fallback',
          status: 'SYNC_FALLBACK_COMPLETED',
          raw: { mode: 'sync-fallback', processed: successCount },
        })
        setOcrMessage(`تم تنفيذ OCR مباشرة لعدد ${successCount} مرفق (بدون Batch).`)
      } catch (fallbackError) {
        setOcrMessage(fallbackError instanceof Error ? fallbackError.message : 'فشل OCR المباشر')
      }
    } finally {
      setOcrStatusLoading(false)
    }
  }

  const renderFilePreview = (url: string, fieldLabel: string): React.ReactNode => {
    const resolvedUrl = normalizeAttachmentUrl(url)
    const fileId = extractFileIdFromAttachmentUrl(resolvedUrl)

    if (isApiAttachmentDownloadUrl(resolvedUrl)) {
      return (
        <div className="mt-2 p-3 bg-gray-50 rounded-lg border border-gray-200">
          <p className="text-sm text-gray-600" dir="rtl">
            مرفق محمي — يتطلب المصادقة للمعاينة أو التحميل.
          </p>
          <div className="flex gap-2 mt-2">
            <button
              type="button"
              onClick={() => {
                void openAttachmentInNewTabWithAuth(resolvedUrl, token).catch((e) =>
                  alert(e instanceof Error ? e.message : 'فشل الفتح')
                )
              }}
              className="inline-flex items-center px-3 py-1.5 text-sm text-purple-600 border border-purple-300 rounded-md hover:bg-purple-50"
            >
              <ExternalLink className="h-3 w-3 mr-1" />
              Open
            </button>
            <button
              type="button"
              onClick={() => {
                void fetchAttachmentWithAuth(resolvedUrl, token)
                  .then(({ blob, filename }) => triggerBrowserDownload(blob, filename))
                  .catch((e) => alert(e instanceof Error ? e.message : 'فشل التحميل'))
              }}
              className="inline-flex items-center px-3 py-1.5 text-sm text-purple-600 border border-purple-300 rounded-md hover:bg-purple-50"
            >
              <Download className="h-3 w-3 mr-1" />
              Download
            </button>
            {fileId && (
              <button
                type="button"
                onClick={() => {
                  void runSingleAttachmentOcr(fileId)
                }}
                disabled={singleOcrBusyFileId === fileId}
                className="inline-flex items-center px-3 py-1.5 text-sm text-indigo-600 border border-indigo-300 rounded-md hover:bg-indigo-50 disabled:opacity-50"
              >
                <Sparkles className="h-3 w-3 mr-1" />
                {singleOcrBusyFileId === fileId ? 'OCR...' : 'OCR'}
              </button>
            )}
            {!fileId && (
              <button
                type="button"
                onClick={() => {
                  void runSingleAttachmentUrlOcr(resolvedUrl)
                }}
                disabled={singleOcrBusyFileId === resolvedUrl}
                className="inline-flex items-center px-3 py-1.5 text-sm text-indigo-600 border border-indigo-300 rounded-md hover:bg-indigo-50 disabled:opacity-50"
              >
                <Sparkles className="h-3 w-3 mr-1" />
                {singleOcrBusyFileId === resolvedUrl ? 'OCR...' : 'OCR بالرابط'}
              </button>
            )}
          </div>
        </div>
      )
    }

    const fileType = getFileType(resolvedUrl)
    
    // Debug logging
    console.log('File preview debug:', {
      url,
      resolvedUrl,
      fieldLabel,
      fileType,
      extension: getFileExtension(resolvedUrl)
    })
    
    switch (fileType) {
      case 'image':
        return (
          <div className="mt-2">
            <div className="relative inline-block">
              <img 
                src={resolvedUrl}
                alt={fieldLabel}
                className="max-w-full max-h-96 rounded-lg border border-gray-200 shadow-sm cursor-pointer hover:opacity-90 transition-opacity"
                onClick={() => setExpandedImage(resolvedUrl)}
                onError={(e) => {
                  e.currentTarget.style.display = 'none'
                }}
              />
              <button
                onClick={() => setExpandedImage(resolvedUrl)}
                className="absolute top-2 right-2 bg-white bg-opacity-90 hover:bg-opacity-100 rounded-full p-2 shadow-md transition-all"
                title="Expand image"
              >
                <ExternalLink className="h-4 w-4 text-gray-700" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                void downloadFileAsBlob(resolvedUrl, token).catch((e) =>
                  alert(e instanceof Error ? e.message : 'فشل التحميل')
                )
              }}
              className="inline-flex items-center mt-2 text-sm text-purple-600 hover:text-purple-800"
            >
              <Download className="h-3 w-3 mr-1" />
              Download image
            </button>
          </div>
        )
      
      case 'pdf':
        return (
          <div className="mt-2 space-y-2">
            <div className="border border-gray-300 rounded-lg overflow-hidden bg-gray-50">
              <iframe
                src={resolvedUrl}
                className="w-full h-96"
                title={`PDF: ${fieldLabel}`}
                style={{ border: 'none' }}
                onError={(e) => {
                  console.error('PDF iframe error:', e)
                  // Fallback: show error message
                  const iframe = e.currentTarget
                  iframe.style.display = 'none'
                  const errorDiv = document.createElement('div')
                  errorDiv.className = 'p-4 text-center text-gray-500'
                  errorDiv.innerHTML = `
                    <div class="text-sm">
                      <p class="font-medium">PDF Preview Not Available</p>
                      <p class="text-xs mt-1">The PDF cannot be displayed inline. This might be due to CORS restrictions or the file format.</p>
                    </div>
                  `
                  iframe.parentNode?.insertBefore(errorDiv, iframe.nextSibling)
                }}
              />
            </div>
            <div className="flex items-center gap-3">
              <a 
                href={resolvedUrl}
                target="_blank" 
                rel="noopener noreferrer"
                className="inline-flex items-center text-sm text-purple-600 hover:text-purple-800"
              >
                <ExternalLink className="h-3 w-3 mr-1" />
                Open in new tab
              </a>
              <a 
                href={resolvedUrl}
                download
                className="inline-flex items-center text-sm text-purple-600 hover:text-purple-800"
              >
                <Download className="h-3 w-3 mr-1" />
                Download PDF
              </a>
            </div>
          </div>
        )
      
      case 'video':
        return (
          <div className="mt-2 space-y-2">
            <video
              controls
              className="w-full max-h-96 rounded-lg border border-gray-200 bg-black"
            >
              <source src={resolvedUrl} />
              Your browser does not support the video tag.
            </video>
            <a 
              href={resolvedUrl}
              download
              className="inline-flex items-center text-sm text-purple-600 hover:text-purple-800"
            >
              <Download className="h-3 w-3 mr-1" />
              Download video
            </a>
          </div>
        )
      
      case 'audio':
        return (
          <div className="mt-2 space-y-2">
            <audio
              controls
              className="w-full"
            >
              <source src={resolvedUrl} />
              Your browser does not support the audio tag.
            </audio>
            <a 
              href={resolvedUrl}
              download
              className="inline-flex items-center text-sm text-purple-600 hover:text-purple-800"
            >
              <Download className="h-3 w-3 mr-1" />
              Download audio
            </a>
          </div>
        )
      
      case 'document':
      case 'other':
      default:
        // Check if this might be a PDF that wasn't detected properly
        const ext = getFileExtension(resolvedUrl)
        const isLikelyPdf = ext === 'pdf' || resolvedUrl.toLowerCase().includes('.pdf')
        
        if (isLikelyPdf) {
          return (
            <div className="mt-2 space-y-2">
              <div className="border border-gray-300 rounded-lg overflow-hidden bg-gray-50">
                <iframe
                  src={resolvedUrl}
                  className="w-full h-96"
                  title={`PDF: ${fieldLabel}`}
                  style={{ border: 'none' }}
                  onError={(e) => {
                    console.error('PDF iframe error:', e)
                    // Fallback: show error message
                    const iframe = e.currentTarget
                    iframe.style.display = 'none'
                    const errorDiv = document.createElement('div')
                    errorDiv.className = 'p-4 text-center text-gray-500'
                    errorDiv.innerHTML = `
                      <div class="text-sm">
                        <p class="font-medium">PDF Preview Not Available</p>
                        <p class="text-xs mt-1">The PDF cannot be displayed inline. This might be due to CORS restrictions or the file format.</p>
                      </div>
                    `
                    iframe.parentNode?.insertBefore(errorDiv, iframe.nextSibling)
                  }}
                />
              </div>
              <div className="flex items-center gap-3">
                <a 
                  href={resolvedUrl}
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="inline-flex items-center text-sm text-purple-600 hover:text-purple-800"
                >
                  <ExternalLink className="h-3 w-3 mr-1" />
                  Open in new tab
                </a>
                <a 
                  href={resolvedUrl}
                  download
                  className="inline-flex items-center text-sm text-purple-600 hover:text-purple-800"
                >
                  <Download className="h-3 w-3 mr-1" />
                  Download PDF
                </a>
              </div>
            </div>
          )
        }
        
        return (
          <div className="mt-2 flex items-center gap-3 p-3 bg-gray-50 rounded-lg border border-gray-200">
            <File className="h-8 w-8 text-gray-400" />
            <div className="flex-1">
              <p className="text-sm font-medium text-gray-700">
                {resolvedUrl.split('/').pop()?.substring(0, 50) || 'File'}
              </p>
              <p className="text-xs text-gray-500">
                {getFileExtension(resolvedUrl).toUpperCase()} file
              </p>
            </div>
            <div className="flex gap-2">
              <a 
                href={resolvedUrl}
                target="_blank" 
                rel="noopener noreferrer"
                className="inline-flex items-center px-3 py-1.5 text-sm text-purple-600 hover:text-purple-800 border border-purple-300 rounded-md hover:bg-purple-50"
              >
                <ExternalLink className="h-3 w-3 mr-1" />
                Open
              </a>
              <a 
                href={resolvedUrl}
                download
                className="inline-flex items-center px-3 py-1.5 text-sm text-purple-600 hover:text-purple-800 border border-purple-300 rounded-md hover:bg-purple-50"
              >
                <Download className="h-3 w-3 mr-1" />
                Download
              </a>
            </div>
          </div>
        )
    }
  }

  const renderFieldValue = (key: string, value: any): React.ReactNode => {
    // Debug logging for signature fields
    if (key.toLowerCase().includes('signature') || key.toLowerCase().includes('توقيع')) {
      console.log('Signature field debug:', {
        key,
        value: typeof value === 'string' ? value.substring(0, 100) + '...' : value,
        valueType: typeof value,
        valueLength: typeof value === 'string' ? value.length : 'N/A'
      })
    }

    if (value === null || value === undefined) {
      return <span className="text-gray-400 italic">No response</span>
    }

    if (typeof value === 'boolean') {
      return <span className={value ? 'text-green-600' : 'text-red-600'}>{value ? 'Yes' : 'No'}</span>
    }

    if (Array.isArray(value)) {
      // Check if it's an array of file URLs - matching submissions page logic
      const areAllFiles = value.every(item => 
        typeof item === 'string' && (
          item.startsWith('http') || // Cloudflare R2 URLs
          item.startsWith('/uploads/') ||
          item.includes('/api/attachments/download') ||
          item.startsWith('/api/download/') ||
          item.startsWith('data:') ||
          item.includes('.pdf') ||
          item.includes('.jpg') ||
          item.includes('.jpeg') ||
          item.includes('.png') ||
          item.includes('.gif') ||
          item.includes('.webp') ||
          item.includes('.mp4') ||
          item.includes('.mp3') ||
          item.includes('.doc') ||
          item.includes('.docx')
        )
      )
      
      if (areAllFiles && value.length > 0) {
        const urls = value.filter((x): x is string => typeof x === 'string')
        return (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  void runBatchAttachmentOcr(urls)
                }}
                disabled={ocrStatusLoading}
                className="inline-flex items-center px-3 py-1.5 text-xs text-indigo-700 border border-indigo-300 rounded-md hover:bg-indigo-50 disabled:opacity-50"
              >
                <Sparkles className="h-3 w-3 mr-1" />
                OCR لكل المرفقات في هذا الحقل
              </button>
            </div>
            {value.map((fileUrl, index) => (
              <div key={index}>
                <p className="text-xs text-gray-500 mb-1">File {index + 1}</p>
                {renderFilePreview(fileUrl, `${key} - File ${index + 1}`)}
              </div>
            ))}
          </div>
        )
      }
      
      return (
        <div className="space-y-1">
          {value.map((item, index) => (
            <div key={index} className="flex items-center">
              <span className="w-2 h-2 bg-purple-400 rounded-full mr-2"></span>
              <span>{String(item)}</span>
            </div>
          ))}
        </div>
      )
    }

    if (typeof value === 'object') {
      return (
        <div className="bg-gray-50 rounded-md p-3 mt-1">
          <pre className="text-sm text-gray-700 whitespace-pre-wrap">
            {JSON.stringify(value, null, 2)}
          </pre>
        </div>
      )
    }

    // Handle URLs (images, files, etc.) - matching submissions page logic
    if (typeof value === 'string') {
      // Special handling for signature fields - FORCE them to render as images
      const isSignatureField = key.toLowerCase().includes('signature') || key.toLowerCase().includes('توقيع')
      
      if (isSignatureField) {
        console.log('Signature field detected:', { key, valueLength: value.length, valueStart: value.substring(0, 50) })
        
        // For signature fields, always try to render as image
        const isValidBase64 = /^[A-Za-z0-9+/]+=*$/.test(value)
        
        if (isValidBase64 && value.length > 10) {
          // Force it to be treated as an image
          const displayUrl = value.startsWith('data:') ? value : `data:image/png;base64,${value}`
          console.log('Forcing signature to render as image:', { key, displayUrl: displayUrl.substring(0, 50) + '...' })
          return renderFilePreview(displayUrl, key)
        }
      }
      
      // Check if it's a Cloudflare R2 URL (starts with http)
      const isR2Url = value.startsWith('http')
      
      // Check if it's a base64 image (signature or other image data)
      const isDataImage = value.startsWith('data:image/')
      const isLongEnough = value.length > 50
      const hasNoSpaces = !value.includes(' ')
      const hasNoNewlines = !value.includes('\n')
      const isValidBase64 = /^[A-Za-z0-9+/]+=*$/.test(value)
      const hasImageSignature = value.includes('iVBORw0KGgo') || value.includes('/9j/') || 
                               value.includes('SuQmCC') || value.includes('AAAAB3NzaC1yc2E')
      
      const isBase64Image = isDataImage || 
                           (isLongEnough && hasNoSpaces && hasNoNewlines && isValidBase64 && hasImageSignature)
      
      // Check if it's other file patterns
      const isFileUrl = value.startsWith('/uploads/') ||
                       value.includes('/api/attachments/download') ||
                       value.startsWith('/api/download/') ||
                       value.includes('.pdf') ||
                       value.includes('.jpg') ||
                       value.includes('.jpeg') ||
                       value.includes('.png') ||
                       value.includes('.gif') ||
                       value.includes('.webp') ||
                       value.includes('.mp4') ||
                       value.includes('.mp3') ||
                       value.includes('.doc') ||
                       value.includes('.docx')
      
      if (isR2Url || isFileUrl || isBase64Image) {
        // If it's base64 without proper prefix, add the prefix for image display
        const displayUrl = isBase64Image && !value.startsWith('data:')
          ? `data:image/png;base64,${value}` 
          : normalizeAttachmentUrl(value)
        
        console.log('Rendering as image:', { key, displayUrl: displayUrl.substring(0, 50) + '...' })
        return renderFilePreview(displayUrl, key)
      }
    }

    return <span className="whitespace-pre-wrap">{String(value)}</span>
  }

  const getImageUrlsFromResponseData = (responseData: Record<string, unknown>): string[] => {
    const urls: string[] = []

    const pushIfImage = (candidate: unknown) => {
      if (typeof candidate !== 'string') return
      const trimmed = normalizeAttachmentUrl(candidate.trim())
      if (!trimmed) return
      if (getFileType(trimmed) === 'image') {
        urls.push(trimmed)
      }
    }

    Object.values(responseData).forEach((value) => {
      if (Array.isArray(value)) {
        value.forEach(pushIfImage)
        return
      }
      pushIfImage(value)
    })

    return urls
  }

  const blobToDataUrl = (blob: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result ?? ''))
      reader.onerror = () => reject(new Error('Failed to read image data'))
      reader.readAsDataURL(blob)
    })
  }

  const getImageDimensions = (src: string): Promise<{ width: number; height: number }> => {
    return new Promise((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve({ width: img.naturalWidth || img.width, height: img.naturalHeight || img.height })
      img.onerror = () => reject(new Error('Failed to load image for PDF export'))
      img.src = src
    })
  }

  const fetchImageDataForPdf = async (url: string): Promise<string> => {
    const resolvedUrl = normalizeAttachmentUrl(url)
    if (resolvedUrl.startsWith('data:image/')) {
      return resolvedUrl
    }
    if (isApiAttachmentDownloadUrl(resolvedUrl)) {
      const { blob } = await fetchAttachmentWithAuth(resolvedUrl, token)
      return blobToDataUrl(blob)
    }
    const res = await fetch(resolvedUrl)
    if (!res.ok) {
      throw new Error(`Failed to fetch image (${res.status})`)
    }
    const blob = await res.blob()
    return blobToDataUrl(blob)
  }

  const addImagePageToPdf = async (pdf: jsPDF, dataUrl: string): Promise<void> => {
    const { width, height } = await getImageDimensions(dataUrl)
    const pageWidth = pdf.internal.pageSize.getWidth()
    const pageHeight = pdf.internal.pageSize.getHeight()
    const ratio = Math.min(pageWidth / width, pageHeight / height)
    const renderWidth = width * ratio
    const renderHeight = height * ratio
    const x = (pageWidth - renderWidth) / 2
    const y = (pageHeight - renderHeight) / 2
    pdf.addImage(dataUrl, 'JPEG', x, y, renderWidth, renderHeight)
  }

  const exportAttachmentsAsPdf = async (mode: 'single' | 'separate') => {
    if (!submission?.responseData || typeof submission.responseData !== 'object') return

    const imageUrls = getImageUrlsFromResponseData(submission.responseData as Record<string, unknown>)
    if (imageUrls.length === 0) {
      alert('لا توجد صور مرفقة داخل هذا الرد.')
      return
    }

    setIsExportingImagesPdf(true)
    try {
      const imageDataUrls = await Promise.all(imageUrls.map((url) => fetchImageDataForPdf(url)))
      const baseName = `submission-${submission.id}-attachments`

      if (mode === 'single') {
        const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' })
        for (let i = 0; i < imageDataUrls.length; i++) {
          if (i > 0) pdf.addPage()
          await addImagePageToPdf(pdf, imageDataUrls[i])
        }
        pdf.save(`${baseName}.pdf`)
      } else {
        for (let i = 0; i < imageDataUrls.length; i++) {
          const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' })
          await addImagePageToPdf(pdf, imageDataUrls[i])
          pdf.save(`${baseName}-${i + 1}.pdf`)
        }
      }
    } catch (e) {
      alert(e instanceof Error ? e.message : 'فشل إنشاء PDF للمرفقات')
    } finally {
      setIsExportingImagesPdf(false)
    }
  }

  const exportSubmission = () => {
    if (!submission) return

    const data = {
      id: submission.id,
      formId: submission.formId,
      submitterEmail: submission.submitterEmail,
      submittedAt: submission.submittedAt,
      formVersion: submission.formVersion,
      responseData: submission.responseData,
      form: submission.form
    }

    let content: string
    let filename: string
    let mimeType: string

    if (exportFormat === 'json') {
      content = JSON.stringify(data, null, 2)
      filename = `submission-${submission.id}.json`
      mimeType = 'application/json'
    } else {
      // CSV format
      const headers = ['Field', 'Response']
      const rows = Object.entries(submission.responseData || {}).map(([key, value]) => [
        key,
        Array.isArray(value) ? value.join('; ') : String(value)
      ])
      
      const csvContent = [
        headers.join(','),
        ...rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      ].join('\n')
      
      content = csvContent
      filename = `submission-${submission.id}.csv`
      mimeType = 'text/csv'
    }

    const blob = new Blob([content], { type: mimeType })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  if (error) {
    return (
      <div className="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50">
        <div className="relative top-20 mx-auto p-5 border w-11/12 md:w-3/4 lg:w-1/2 shadow-lg rounded-md bg-white">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-medium text-gray-900">Error</h3>
            {onClose && (
              <button
                onClick={onClose}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="h-6 w-6" />
              </button>
            )}
          </div>
          <div className="bg-red-50 border border-red-200 rounded-lg p-4">
            <p className="text-red-700">{error}</p>
          </div>
        </div>
      </div>
    )
  }

  if (isLoading) {
    return (
      <div className="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50">
        <div className="relative top-20 mx-auto p-5 border w-11/12 md:w-3/4 lg:w-1/2 shadow-lg rounded-md bg-white">
          <div className="flex items-center justify-center py-8">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-purple-600"></div>
            <span className="ml-2 text-gray-600">Loading submission...</span>
          </div>
        </div>
      </div>
    )
  }

  if (!submission) {
    return (
      <div className="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50">
        <div className="relative top-20 mx-auto p-5 border w-11/12 md:w-3/4 lg:w-1/2 shadow-lg rounded-md bg-white">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-medium text-gray-900">Submission Not Found</h3>
            {onClose && (
              <button
                onClick={onClose}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="h-6 w-6" />
              </button>
            )}
          </div>
          <p className="text-gray-600">The requested submission could not be found.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50">
      <div className="relative top-4 mx-auto p-5 border w-11/12 md:w-4/5 lg:w-3/4 xl:w-2/3 shadow-lg rounded-md bg-white mb-8">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h3 className="text-xl font-semibold text-gray-900">Form Submission</h3>
            <p className="text-sm text-gray-500 mt-1">
              {submission.form?.title || `Form ${submission.formId}`}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {showExportOptions && (
              <div className="flex items-center gap-2">
                <select
                  value={exportFormat}
                  onChange={(e) => setExportFormat(e.target.value as 'json' | 'csv')}
                  className="border-gray-300 rounded-md text-sm focus:ring-purple-500 focus:border-purple-500"
                >
                  <option value="json">JSON</option>
                  <option value="csv">CSV</option>
                </select>
                <button
                  onClick={exportSubmission}
                  className="inline-flex items-center px-3 py-2 border border-gray-300 shadow-sm text-sm leading-4 font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-purple-500"
                >
                  <Download className="h-4 w-4 mr-2" />
                  Export
                </button>
                <button
                  onClick={() => {
                    void exportAttachmentsAsPdf('single')
                  }}
                  disabled={isExportingImagesPdf}
                  className="inline-flex items-center px-3 py-2 border border-purple-300 shadow-sm text-sm leading-4 font-medium rounded-md text-purple-700 bg-white hover:bg-purple-50 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <FileText className="h-4 w-4 mr-2" />
                  {isExportingImagesPdf ? 'Processing...' : 'صور في PDF واحد'}
                </button>
                <button
                  onClick={() => {
                    void exportAttachmentsAsPdf('separate')
                  }}
                  disabled={isExportingImagesPdf}
                  className="inline-flex items-center px-3 py-2 border border-purple-300 shadow-sm text-sm leading-4 font-medium rounded-md text-purple-700 bg-white hover:bg-purple-50 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <FileText className="h-4 w-4 mr-2" />
                  {isExportingImagesPdf ? 'Processing...' : 'كل صورة PDF منفصل'}
                </button>
              </div>
            )}
            {onClose && (
              <button
                onClick={onClose}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="h-6 w-6" />
              </button>
            )}
          </div>
        </div>

        {/* Submission Metadata */}
        {(ocrMessage || ocrBatchStatus || ocrLastResult) && (
          <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-4 mb-6">
            <div className="flex items-center justify-between gap-3 mb-2">
              <p className="text-sm font-semibold text-indigo-800">{ocrMessage || 'OCR'}</p>
              {ocrBatchStatus?.batchJobId && (
                <button
                  type="button"
                  onClick={() => {
                    void refreshOcrBatchStatus()
                  }}
                  disabled={ocrStatusLoading}
                  className="inline-flex items-center px-2 py-1 text-xs text-indigo-700 border border-indigo-300 rounded-md hover:bg-indigo-100 disabled:opacity-50"
                >
                  <RefreshCw className="h-3 w-3 mr-1" />
                  تحديث الحالة
                </button>
              )}
            </div>
            {ocrBatchStatus && (
              <p className="text-xs text-indigo-700 mb-2">
                Batch: {ocrBatchStatus.batchJobId} | Status: {ocrBatchStatus.status}
              </p>
            )}
            {ocrLastResult && (
              <pre className="bg-slate-950 text-slate-100 text-xs rounded-md p-3 overflow-auto max-h-64">
                {JSON.stringify(ocrLastResult, null, 2)}
              </pre>
            )}
          </div>
        )}

        <div className="bg-gray-50 rounded-lg p-4 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="flex items-center">
              <User className="h-5 w-5 text-gray-400 mr-2" />
              <div>
                <p className="text-xs text-gray-500">Submitted by</p>
                <p className="text-sm font-medium text-gray-900">{submission.submitterEmail}</p>
              </div>
            </div>
            <div className="flex items-center">
              <Clock className="h-5 w-5 text-gray-400 mr-2" />
              <div>
                <p className="text-xs text-gray-500">Submitted on</p>
                <p className="text-sm font-medium text-gray-900">
                  <DetailDate date={submission.submittedAt} />
                </p>
              </div>
            </div>
            <div className="flex items-center">
              <Tag className="h-5 w-5 text-gray-400 mr-2" />
              <div>
                <p className="text-xs text-gray-500">Form version</p>
                <p className="text-sm font-medium text-gray-900">v{submission.formVersion}</p>
              </div>
            </div>
            <div className="flex items-center">
              <FileText className="h-5 w-5 text-gray-400 mr-2" />
              <div>
                <p className="text-xs text-gray-500">Submission ID</p>
                <p className="text-sm font-medium text-gray-900 font-mono">{submission.id}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Response Data */}
        <div className="space-y-6">
          <h4 className="text-lg font-medium text-gray-900">Responses</h4>
          
          {submission.responseData && typeof submission.responseData === 'object' ? (
            <div className="space-y-4">
              {Object.entries(submission.responseData).map(([key, value]) => {
                // Debug logging for the entire submission data
                console.log('Processing field:', { key, value, submissionData: submission })
                return (
                  <div key={key} className="border border-gray-200 rounded-lg p-4">
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <h5 className="text-sm font-medium text-gray-900 mb-2">
                          {key.replace(/([A-Z])/g, ' $1').replace(/^./, str => str.toUpperCase())}
                        </h5>
                        <div className="text-sm text-gray-700">
                          {renderFieldValue(key, value)}
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="text-center py-8">
              <p className="text-gray-500">No response data available</p>
            </div>
          )}
        </div>

        {/* Raw Data (for debugging) */}
        <details className="mt-8">
          <summary className="cursor-pointer text-sm font-medium text-gray-700 hover:text-gray-900">
            View Raw Data
          </summary>
          <div className="mt-3 bg-gray-50 rounded-md p-4">
            <pre className="text-xs text-gray-600 whitespace-pre-wrap overflow-x-auto">
              {JSON.stringify(submission, null, 2)}
            </pre>
          </div>
        </details>
      </div>
      
      {/* Image Lightbox Modal */}
      {expandedImage && (
        <div 
          className="fixed inset-0 bg-black bg-opacity-90 z-[60] flex items-center justify-center p-4"
          onClick={() => setExpandedImage(null)}
        >
          <button
            onClick={() => setExpandedImage(null)}
            className="absolute top-4 right-4 text-white hover:text-gray-300 transition-colors"
          >
            <X className="h-8 w-8" />
          </button>
          <img
            src={expandedImage}
            alt="Expanded view"
            className="max-w-full max-h-full object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          <button
            type="button"
            className="absolute bottom-4 right-4 inline-flex items-center px-4 py-2 bg-white text-gray-900 rounded-md hover:bg-gray-100 transition-colors"
            onClick={(e) => {
              e.stopPropagation()
              void downloadFileAsBlob(expandedImage!, token).catch((err) =>
                alert(err instanceof Error ? err.message : 'فشل التحميل')
              )
            }}
          >
            <Download className="h-4 w-4 mr-2" />
            Download
          </button>
        </div>
      )}
    </div>
  )
}