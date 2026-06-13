'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import {
  ArrowRight,
  Loader2,
  Play,
  ThumbsDown,
  ThumbsUp,
  User,
  CalendarClock,
  FileWarning,
  X,
} from 'lucide-react'
import { useAuthStore } from '@/lib/store/useAuthStore'
import { canAccessReviewAvailableDocumentsPage } from '@/lib/role-utils'
import { normalizeAttachmentUrl } from '@/lib/attachment-url'
import { useSuccessToast, useErrorToast } from '@/components/ui/Toast'
import {
  SubmissionStyleResponseSection,
  submissionFieldsFromSchemaInput,
} from '@/components/submissions/SubmissionStyleResponseSection'

type DetailPayload = {
  reviewTaskId?: string
  ReviewTaskId?: string
  documentId?: string
  DocumentId?: string
  documentStatus?: string
  DocumentStatus?: string
  reviewTaskStatus?: string
  ReviewTaskStatus?: string
  formName?: string
  FormName?: string
  documentSubmittedAt?: string
  DocumentSubmittedAt?: string
  transcriptionSubmittedAt?: string | null
  TranscriptionSubmittedAt?: string | null
  dataEntryUserName?: string
  DataEntryUserName?: string
  previousRejectionNotes?: string | null
  PreviousRejectionNotes?: string | null
  imageUrls?: string[]
  ImageUrls?: string[]
  draftTranscriptionJson?: string | null
  DraftTranscriptionJson?: string | null
  transcriptionTemplateTitle?: string
  TranscriptionTemplateTitle?: string
  transcriptionFormSchemaJson?: unknown
  TranscriptionFormSchemaJson?: unknown
  transcriptionTemplateId?: string
  TranscriptionTemplateId?: string
}

function formatDt(iso?: string | null): string {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('ar-SA', { dateStyle: 'medium', timeStyle: 'short' })
  } catch {
    return iso
  }
}

function parseTranscriptionValues(json: string | null): Record<string, unknown> {
  if (!json) return {}
  try {
    const o = JSON.parse(json) as Record<string, unknown>
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {}
  } catch {
    return {}
  }
}

/** Document review screen (assigned reviewer only; API enforces). */
export default function ReviewTaskPage() {
  const params = useParams()
  const router = useRouter()
  const taskId = typeof params.taskId === 'string' ? params.taskId : ''
  const { token, user } = useAuthStore()
  const successToast = useSuccessToast()
  const errorToast = useErrorToast()

  const [loading, setLoading] = useState(true)
  const [detail, setDetail] = useState<DetailPayload | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [approveNotes, setApproveNotes] = useState('')
  const [rejectModalOpen, setRejectModalOpen] = useState(false)
  const [rejectNotes, setRejectNotes] = useState('')
  const [acting, setActing] = useState(false)
  const [formSchemaFallback, setFormSchemaFallback] = useState<unknown>(null)
  const [schemaFallbackLoading, setSchemaFallbackLoading] = useState(false)

  const allowed = useMemo(() => canAccessReviewAvailableDocumentsPage(user), [user])

  useEffect(() => {
    if (user === null && !token) return
    if (user && !allowed) {
      router.replace('/unauthorized')
    }
  }, [user, token, allowed, router])

  const docStatus = (d: DetailPayload) => (d.documentStatus ?? d.DocumentStatus ?? '').toString()
  const rtStatus = (d: DetailPayload) => (d.reviewTaskStatus ?? d.ReviewTaskStatus ?? '').toString()

  const fetchDetail = useCallback(async () => {
    if (!token || !allowed || !taskId) return
    setLoading(true)
    setLoadError(null)
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'
      const res = await fetch(`${apiUrl}/ReviewTasks/${taskId}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      })
      const json = await res.json()
      if (!json.success || !json.data) {
        setLoadError(json.message || 'تعذر تحميل المهمة')
        setDetail(null)
        return
      }
      setDetail(json.data as DetailPayload)
    } catch {
      setLoadError('حدث خطأ أثناء الاتصال بالخادم')
      setDetail(null)
    } finally {
      setLoading(false)
    }
  }, [token, allowed, taskId])

  useEffect(() => {
    if (token && allowed && taskId) void fetchDetail()
  }, [token, allowed, taskId, fetchDetail])

  useEffect(() => {
    setFormSchemaFallback(null)
    setSchemaFallbackLoading(false)
  }, [taskId])

  useEffect(() => {
    if (!token || !detail) return

    const fromDto = detail.transcriptionFormSchemaJson ?? detail.TranscriptionFormSchemaJson
    if (submissionFieldsFromSchemaInput(fromDto).length > 0) {
      setFormSchemaFallback(null)
      return
    }

    const tplId =
      detail.transcriptionTemplateId ?? detail.TranscriptionTemplateId ?? ''
    if (!tplId) return

    let cancelled = false
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'

    ;(async () => {
      setSchemaFallbackLoading(true)
      try {
        const res = await fetch(`${apiUrl}/forms/${tplId}`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        })
        const j = await res.json()
        if (cancelled) return
        const fs = j?.data?.formSchema ?? j?.data?.FormSchema
        if (j.success && fs != null) setFormSchemaFallback(fs)
      } catch {
        if (!cancelled) setFormSchemaFallback(null)
      } finally {
        if (!cancelled) setSchemaFallbackLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [detail, token])

  const startReview = async () => {
    if (!token || !taskId) return
    setActing(true)
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'
      const res = await fetch(`${apiUrl}/ReviewTasks/${taskId}/start-review`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      })
      const json = await res.json()
      if (!json.success) {
        errorToast('تعذر البدء', json.message || '')
        return
      }
      successToast('تم بدء المراجعة', json.message || '')
      await fetchDetail()
    } catch {
      errorToast('تعذر البدء', 'تعذر الاتصال بالخادم.')
    } finally {
      setActing(false)
    }
  }

  const complete = async (decision: 'Approved' | 'Rejected', notes: string) => {
    if (!token || !taskId) return
    const trimmed = notes.trim()
    if (decision === 'Rejected' && !trimmed) {
      errorToast('الملاحظات مطلوبة', 'يجب إدخال ملاحظات عند الرفض.')
      return
    }
    setActing(true)
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'
      const res = await fetch(`${apiUrl}/ReviewTasks/${taskId}/complete-review`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          decision,
          notes: trimmed || undefined,
        }),
      })
      const json = await res.json()
      if (!json.success) {
        errorToast('تعذر تنفيذ القرار', json.message || '')
        return
      }
      successToast('تم', json.message || '')
      setRejectModalOpen(false)
      setRejectNotes('')
      router.push('/review/my-documents')
    } catch {
      errorToast('تعذر تنفيذ القرار', 'تعذر الاتصال بالخادم.')
    } finally {
      setActing(false)
    }
  }

  if (!token || !user) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center" dir="rtl">
        <Loader2 className="h-10 w-10 animate-spin text-indigo-600" aria-hidden />
      </div>
    )
  }

  if (!allowed) return null

  const ds = detail ? docStatus(detail) : ''
  const rs = detail ? rtStatus(detail) : ''
  const formName = detail?.formName ?? detail?.FormName ?? 'المهمة'
  const imgs = detail?.imageUrls ?? detail?.ImageUrls ?? []
  const draftJson = detail?.draftTranscriptionJson ?? detail?.DraftTranscriptionJson ?? null
  const transcriptionSchemaFromDto =
    detail?.transcriptionFormSchemaJson ?? detail?.TranscriptionFormSchemaJson ?? null
  const transcriptionTitle =
    detail?.transcriptionTemplateTitle ?? detail?.TranscriptionTemplateTitle ?? ''

  const transcriptionSchemaResolved = useMemo(() => {
    if (submissionFieldsFromSchemaInput(transcriptionSchemaFromDto).length > 0) return transcriptionSchemaFromDto
    if (formSchemaFallback != null) return formSchemaFallback
    return transcriptionSchemaFromDto
  }, [transcriptionSchemaFromDto, formSchemaFallback])

  const transcriptionValues = useMemo(() => parseTranscriptionValues(draftJson), [draftJson])

  const dataEntryName = detail?.dataEntryUserName ?? detail?.DataEntryUserName ?? '—'
  const docSubmitted =
    detail?.documentSubmittedAt ??
    (detail as DetailPayload & { submittedAt?: string })?.submittedAt ??
    (detail as DetailPayload & { SubmittedAt?: string })?.SubmittedAt
  const txSubmitted = detail?.transcriptionSubmittedAt ?? detail?.TranscriptionSubmittedAt
  const prevReject = detail?.previousRejectionNotes ?? detail?.PreviousRejectionNotes ?? null

  const showStart = ds === 'ReservedForReview' && rs === 'Assigned'
  const showDecide =
    ((ds === 'ReservedForReview' && rs === 'Assigned') || (ds === 'ReviewInProgress' && rs === 'InProgress')) &&
    Boolean(detail)

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-24" dir="rtl">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <Link
            href="/review/my-documents"
            className="mb-2 inline-flex items-center gap-1 text-sm font-bold text-teal-700 hover:text-teal-900"
          >
            <ArrowRight className="h-4 w-4 rotate-180" />
            العودة إلى وثائقي للمراجعة
          </Link>
          <h1 className="text-2xl font-black tracking-tight text-slate-900">مراجعة الوثيقة</h1>
          <p className="mt-1 text-sm font-medium text-slate-600">{formName}</p>
          {detail && (
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              <span className="rounded-lg bg-slate-100 px-2 py-1 font-mono text-slate-700">{ds}</span>
              <span className="rounded-lg bg-teal-50 px-2 py-1 font-mono text-teal-900">{rs}</span>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {showStart && (
            <button
              type="button"
              disabled={acting || loading}
              onClick={() => void startReview()}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-bold text-emerald-900 shadow-sm hover:bg-emerald-100 disabled:opacity-50"
            >
              {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              Start Review
            </button>
          )}
          {showDecide && (
            <>
              <button
                type="button"
                disabled={acting || loading}
                onClick={() => void complete('Approved', approveNotes)}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-bold text-white shadow-md hover:bg-teal-700 disabled:opacity-50"
              >
                <ThumbsUp className="h-4 w-4" />
                Approve
              </button>
              <button
                type="button"
                disabled={acting || loading}
                onClick={() => {
                  setRejectNotes('')
                  setRejectModalOpen(true)
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-bold text-rose-900 hover:bg-rose-100 disabled:opacity-50"
              >
                <ThumbsDown className="h-4 w-4" />
                Reject
              </button>
            </>
          )}
        </div>
      </div>

      {loadError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-800">{loadError}</div>
      )}

      {loading && (
        <div className="flex justify-center py-20">
          <Loader2 className="h-10 w-10 animate-spin text-teal-600" />
        </div>
      )}

      {!loading && detail && (
        <>
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
            <h2 className="mb-4 text-lg font-black text-slate-900">معلومات الإيداع والتفريغ</h2>
            <dl className="grid gap-4 sm:grid-cols-2">
              <div className="flex gap-3 rounded-xl bg-slate-50 px-4 py-3 ring-1 ring-slate-100">
                <User className="h-5 w-5 shrink-0 text-teal-600" aria-hidden />
                <div>
                  <dt className="text-xs font-bold uppercase tracking-wide text-slate-500">مستخدم التفريغ</dt>
                  <dd className="mt-0.5 text-sm font-black text-slate-900">{dataEntryName}</dd>
                </div>
              </div>
              <div className="flex gap-3 rounded-xl bg-slate-50 px-4 py-3 ring-1 ring-slate-100">
                <CalendarClock className="h-5 w-5 shrink-0 text-teal-600" aria-hidden />
                <div>
                  <dt className="text-xs font-bold uppercase tracking-wide text-slate-500">تاريخ إرسال التفريغ للمراجعة</dt>
                  <dd className="mt-0.5 font-mono text-sm font-bold text-slate-900">{formatDt(txSubmitted)}</dd>
                </div>
              </div>
              <div className="flex gap-3 rounded-xl bg-slate-50 px-4 py-3 ring-1 ring-slate-100 sm:col-span-2">
                <CalendarClock className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
                <div>
                  <dt className="text-xs font-bold uppercase tracking-wide text-slate-500">تاريخ إيداع الوثيقة الأصلية</dt>
                  <dd className="mt-0.5 font-mono text-sm font-bold text-slate-900">{formatDt(docSubmitted ?? null)}</dd>
                </div>
              </div>
            </dl>
          </section>

          {prevReject != null && prevReject.trim().length > 0 && (
            <section
              className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 shadow-sm ring-1 ring-amber-100"
              aria-labelledby="prev-rejection-heading"
            >
              <div className="flex items-start gap-3">
                <FileWarning className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" aria-hidden />
                <div>
                  <h2 id="prev-rejection-heading" className="text-sm font-black text-amber-950">
                    ملاحظات الرفض السابقة
                  </h2>
                  <p className="mt-2 whitespace-pre-wrap text-sm font-medium leading-relaxed text-amber-950">{prevReject}</p>
                </div>
              </div>
            </section>
          )}

          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
            <h2 className="mb-4 text-lg font-black text-slate-900">صور الوثيقة</h2>
            {imgs.length === 0 ? (
              <p className="text-sm font-medium text-slate-500">لم يُعثر على روابط صور في بيانات الإيداع.</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {imgs.map((url, i) => (
                  <a
                    key={`${i}-${url.slice(0, 48)}`}
                    href={normalizeAttachmentUrl(url)}
                    target="_blank"
                    rel="noreferrer"
                    className="block overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
                  >
                    <img
                      src={normalizeAttachmentUrl(url)}
                      alt={`صورة الوثيقة ${i + 1}`}
                      className="max-h-80 w-full object-contain"
                    />
                  </a>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
            <p className="mb-4 text-sm font-bold text-slate-600">بيانات التفريغ من مستخدم الإدخال</p>
            {!draftJson ? (
              <p className="text-sm font-medium text-slate-500">لا توجد بيانات تفريغ محفوظة لهذه الوثيقة.</p>
            ) : (
              <SubmissionStyleResponseSection
                title="بيانات الإرسال"
                subtitle={transcriptionTitle ? `قالب التفريغ — ${transcriptionTitle}` : undefined}
                schema={transcriptionSchemaResolved}
                values={transcriptionValues}
                token={token ?? null}
                loading={schemaFallbackLoading}
              />
            )}
          </section>

          {showDecide && (
            <section className="rounded-2xl border border-teal-200/80 bg-white p-5 shadow-sm ring-1 ring-teal-50">
              <h2 className="mb-3 text-lg font-black text-slate-900">الموافقة (اختياري)</h2>
              <p className="mb-2 text-xs font-medium text-slate-600">يمكن إضافة ملاحظات عند الموافقة؛ عند الرفض تُفتح نافذة تتطلب الملاحظات.</p>
              <textarea
                value={approveNotes}
                onChange={(e) => setApproveNotes(e.target.value)}
                rows={3}
                className="w-full rounded-xl border border-slate-200 p-3 text-sm font-medium text-slate-800"
                placeholder="ملاحظات اختيارية للموافقة..."
              />
            </section>
          )}
        </>
      )}

      {rejectModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reject-dialog-title"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl" dir="rtl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <h2 id="reject-dialog-title" className="text-lg font-black text-slate-900">
                رفض الوثيقة
              </h2>
              <button
                type="button"
                onClick={() => !acting && setRejectModalOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mb-2 text-sm font-bold text-rose-800">ملاحظات الرفض إلزامية.</p>
            <textarea
              value={rejectNotes}
              onChange={(e) => setRejectNotes(e.target.value)}
              rows={5}
              className="w-full rounded-xl border border-rose-200 bg-rose-50/40 p-3 text-sm font-medium text-slate-900"
              placeholder="اشرح سبب الرفض وما المطلوب من مستخدم الإدخال..."
              aria-required
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={acting}
                onClick={() => setRejectModalOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={acting}
                onClick={() => void complete('Rejected', rejectNotes)}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ThumbsDown className="h-4 w-4" />}
                تأكيد الرفض
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
