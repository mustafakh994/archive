'use client'

import { useEffect, useMemo, useState } from 'react'
import { Loader2, RefreshCw, ScanSearch, Sparkles } from 'lucide-react'
import { useAuthStore } from '@/lib/store/useAuthStore'
import {
  createOcrBatch,
  getOcrBatchStatus,
  runFileOcr,
  type OcrBatchStatusResponse,
} from '@/lib/mistral-ocr-client'

type JsonLike = Record<string, unknown> | Array<unknown> | string | number | boolean | null

function parseIds(text: string): string[] {
  return Array.from(
    new Set(
      text
        .split(/[\n,\s]+/)
        .map((x) => x.trim())
        .filter(Boolean)
    )
  )
}

export default function OcrDashboardPage() {
  const { token } = useAuthStore()
  const [singleFileId, setSingleFileId] = useState('')
  const [batchIdsRaw, setBatchIdsRaw] = useState('')
  const [tableFormat, setTableFormat] = useState('')
  const [confidence, setConfidence] = useState('')
  const [extractHeader, setExtractHeader] = useState(false)
  const [extractFooter, setExtractFooter] = useState(false)
  const [includeImageBase64, setIncludeImageBase64] = useState(false)

  const [singleLoading, setSingleLoading] = useState(false)
  const [batchLoading, setBatchLoading] = useState(false)
  const [statusLoading, setStatusLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [singleResult, setSingleResult] = useState<JsonLike | null>(null)
  const [batchStatus, setBatchStatus] = useState<OcrBatchStatusResponse | null>(null)
  const [batchJobIdInput, setBatchJobIdInput] = useState('')

  const batchIds = useMemo(() => parseIds(batchIdsRaw), [batchIdsRaw])
  const canPoll = Boolean(batchStatus?.batchJobId) && /queued|running/i.test(batchStatus?.status || '')

  const basePayload = useMemo(
    () => ({
      tableFormat: tableFormat || undefined,
      confidenceScoresGranularity: confidence || undefined,
      extractHeader,
      extractFooter,
      includeImageBase64,
    }),
    [tableFormat, confidence, extractHeader, extractFooter, includeImageBase64]
  )

  useEffect(() => {
    if (!canPoll) return
    const timer = setInterval(() => {
      void handleRefreshBatchStatus()
    }, 3000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canPoll])

  async function handleRunSingle() {
    if (!token) {
      setError('يجب تسجيل الدخول أولاً.')
      return
    }
    if (!singleFileId.trim()) {
      setError('يرجى إدخال fileId.')
      return
    }

    setSingleLoading(true)
    setError(null)
    try {
      const data = await runFileOcr(token, singleFileId.trim(), basePayload)
      setSingleResult((data ?? null) as JsonLike)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'فشل تنفيذ OCR')
    } finally {
      setSingleLoading(false)
    }
  }

  async function handleCreateBatch() {
    if (!token) {
      setError('يجب تسجيل الدخول أولاً.')
      return
    }
    if (batchIds.length === 0) {
      setError('أدخل fileIds (UUID) مفصولة بسطر جديد أو فاصلة.')
      return
    }

    setBatchLoading(true)
    setError(null)
    try {
      const created = await createOcrBatch(token, {
        fileIds: batchIds,
        ...basePayload,
        metadata: { source: 'dashboard-ocr-ui' },
      })
      setBatchJobIdInput(created.batchJobId)
      await handleRefreshBatchStatus(created.batchJobId)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'فشل إنشاء batch OCR')
    } finally {
      setBatchLoading(false)
    }
  }

  async function handleRefreshBatchStatus(explicitBatchId?: string) {
    const id = (explicitBatchId || batchJobIdInput).trim()
    if (!token || !id) return
    setStatusLoading(true)
    try {
      const status = await getOcrBatchStatus(token, id)
      setBatchStatus(status)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'فشل جلب حالة المهمة')
    } finally {
      setStatusLoading(false)
    }
  }

  return (
    <div className="space-y-6" dir="rtl">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center">
          <ScanSearch size={20} />
        </div>
        <div>
          <h1 className="text-2xl font-black text-slate-900">OCR المرفقات</h1>
          <p className="text-sm text-slate-600">تشغيل OCR لملف واحد أو دفعة من الملفات (fileIds).</p>
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-rose-700 text-sm font-semibold">
          {error}
        </div>
      )}

      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h2 className="text-lg font-black text-slate-900">خيارات OCR</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="space-y-1">
            <span className="text-xs font-bold text-slate-600">Table Format</span>
            <select
              value={tableFormat}
              onChange={(e) => setTableFormat(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
            >
              <option value="">default</option>
              <option value="markdown">markdown</option>
              <option value="html">html</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-xs font-bold text-slate-600">Confidence</span>
            <select
              value={confidence}
              onChange={(e) => setConfidence(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
            >
              <option value="">none</option>
              <option value="page">page</option>
              <option value="word">word</option>
            </select>
          </label>

          <div className="grid grid-cols-1 gap-2">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={extractHeader} onChange={(e) => setExtractHeader(e.target.checked)} />
              extract_header
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={extractFooter} onChange={(e) => setExtractFooter(e.target.checked)} />
              extract_footer
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={includeImageBase64}
                onChange={(e) => setIncludeImageBase64(e.target.checked)}
              />
              include_image_base64
            </label>
          </div>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h2 className="text-lg font-black text-slate-900">Single OCR</h2>
        <div className="flex flex-col md:flex-row gap-3">
          <input
            type="text"
            value={singleFileId}
            onChange={(e) => setSingleFileId(e.target.value)}
            placeholder="fileId"
            className="flex-1 border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
          <button
            type="button"
            onClick={handleRunSingle}
            disabled={singleLoading}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white font-bold hover:bg-indigo-700 disabled:opacity-60"
          >
            {singleLoading ? <Loader2 className="animate-spin" size={16} /> : <Sparkles size={16} />}
            تنفيذ OCR
          </button>
        </div>

        {singleResult && (
          <pre className="bg-slate-950 text-slate-100 text-xs rounded-xl p-4 overflow-auto max-h-[420px]">
            {JSON.stringify(singleResult, null, 2)}
          </pre>
        )}
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h2 className="text-lg font-black text-slate-900">Batch OCR</h2>
        <textarea
          value={batchIdsRaw}
          onChange={(e) => setBatchIdsRaw(e.target.value)}
          rows={5}
          placeholder="fileId1,fileId2 ... أو كل fileId في سطر"
          className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
        />
        <div className="text-xs text-slate-500">عدد الملفات: {batchIds.length}</div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleCreateBatch}
            disabled={batchLoading}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700 disabled:opacity-60"
          >
            {batchLoading ? <Loader2 className="animate-spin" size={16} /> : <Sparkles size={16} />}
            إنشاء Batch
          </button>
        </div>

        <div className="flex flex-col md:flex-row gap-3">
          <input
            type="text"
            value={batchJobIdInput}
            onChange={(e) => setBatchJobIdInput(e.target.value)}
            placeholder="batchJobId"
            className="flex-1 border border-slate-300 rounded-lg px-3 py-2 text-sm"
          />
          <button
            type="button"
            onClick={() => void handleRefreshBatchStatus()}
            disabled={statusLoading || !batchJobIdInput.trim()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 font-bold hover:bg-slate-50 disabled:opacity-60"
          >
            {statusLoading ? <Loader2 className="animate-spin" size={16} /> : <RefreshCw size={16} />}
            تحديث الحالة
          </button>
        </div>

        {batchStatus && (
          <pre className="bg-slate-950 text-slate-100 text-xs rounded-xl p-4 overflow-auto max-h-[420px]">
            {JSON.stringify(batchStatus, null, 2)}
          </pre>
        )}
      </section>
    </div>
  )
}
