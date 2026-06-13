'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { ArrowRight, Loader2, Save, Send } from 'lucide-react'
import { useAuthStore } from '@/lib/store/useAuthStore'
import { canAccessTranscriptionAvailableDocumentsPage } from '@/lib/role-utils'
import { normalizeAttachmentUrl } from '@/lib/attachment-url'
import { useErrorToast, useSuccessToast } from '@/components/ui/Toast'
import TranscriptionTemplateFields, {
  parseTranscriptionFieldsFromSchema,
  validateTranscriptionFields,
  type TranscriptionFieldValues,
} from '@/components/transcription/TranscriptionTemplateFields'

type WorkspacePayload = {
  taskId?: string
  documentId?: string
  documentStatus?: string
  taskStatus?: string
  readOnly?: boolean
  ReadOnly?: boolean
  uploadTemplateTitle?: string
  transcriptionTemplateTitle?: string
  imageUrls?: string[]
  ImageUrls?: string[]
  transcriptionFormSchemaJson?: string | null
  TranscriptionFormSchemaJson?: string | null
  draftResponseDataJson?: string | null
  DraftResponseDataJson?: string | null
}

function parseDraft(json: string | null | undefined): TranscriptionFieldValues {
  if (!json) return {}
  try {
    const o = JSON.parse(json) as Record<string, unknown>
    return o && typeof o === 'object' ? o : {}
  } catch {
    return {}
  }
}

export default function TranscriptionTaskPage() {
  const params = useParams()
  const router = useRouter()
  const taskId = typeof params.taskId === 'string' ? params.taskId : ''
  const { token, user } = useAuthStore()
  const successToast = useSuccessToast()
  const errorToast = useErrorToast()

  const allowed = useMemo(() => canAccessTranscriptionAvailableDocumentsPage(user), [user])

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null)
  const [values, setValues] = useState<TranscriptionFieldValues>({})
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (user === null && !token) return
    if (user && !allowed) {
      router.replace('/unauthorized')
    }
  }, [user, token, allowed, router])

  const loadWorkspace = useCallback(async () => {
    if (!token || !taskId || !allowed) return
    setLoading(true)
    setError(null)
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'
      const res = await fetch(`${apiUrl}/TranscriptionTasks/${taskId}/workspace`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      })
      const json = await res.json()
      if (!json.success || !json.data) {
        setError(json.message || 'تعذر تحميل مساحة التفريغ')
        setWorkspace(null)
        return
      }
      const w = json.data as WorkspacePayload
      setWorkspace(w)
      const draftJson = w.draftResponseDataJson ?? w.DraftResponseDataJson ?? null
      setValues(parseDraft(draftJson))
      setFieldErrors({})
    } catch {
      setError('حدث خطأ أثناء الاتصال بالخادم')
      setWorkspace(null)
    } finally {
      setLoading(false)
    }
  }, [token, taskId, allowed])

  useEffect(() => {
    if (token && allowed && taskId) void loadWorkspace()
  }, [token, allowed, taskId, loadWorkspace])

  const schemaJson = workspace?.transcriptionFormSchemaJson ?? workspace?.TranscriptionFormSchemaJson
  const fields = useMemo(() => parseTranscriptionFieldsFromSchema(schemaJson ?? null), [schemaJson])

  const readOnly = Boolean(workspace?.readOnly ?? workspace?.ReadOnly)

  const imageUrls = workspace?.imageUrls ?? workspace?.ImageUrls ?? []

  const handleChange = (fieldId: string, value: unknown) => {
    setValues((prev) => ({ ...prev, [fieldId]: value }))
    setFieldErrors((prev) => {
      const next = { ...prev }
      delete next[fieldId]
      return next
    })
  }

  const handleSaveDraft = async () => {
    if (!token || !taskId || readOnly) return
    setSaving(true)
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'
      const res = await fetch(`${apiUrl}/TranscriptionTasks/${taskId}/draft`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ responseData: values }),
      })
      const json = await res.json()
      if (!json.success) {
        errorToast('تعذر الحفظ', json.message || '')
        return
      }
      successToast('تم الحفظ', 'تم حفظ مسودة التفريغ.')
      await loadWorkspace()
    } catch {
      errorToast('تعذر الحفظ', 'تعذر الاتصال بالخادم.')
    } finally {
      setSaving(false)
    }
  }

  const handleSubmitReview = async () => {
    if (!token || !taskId || readOnly) return
    const v = validateTranscriptionFields(fields, values)
    setFieldErrors(v)
    if (Object.keys(v).length > 0) {
      errorToast('بيانات ناقصة', 'يرجى تعبئة الحقول المطلوبة قبل الإرسال.')
      return
    }
    setSubmitting(true)
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'
      const res = await fetch(`${apiUrl}/TranscriptionTasks/${taskId}/submit-for-review`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ responseData: values }),
      })
      const json = await res.json()
      if (!json.success) {
        errorToast('تعذر الإرسال', json.message || '')
        return
      }
      successToast('تم الإرسال', 'أُرسلت الوثيقة للمراجعة. مسار المراجعة سيُضاف لاحقاً.')
      router.push('/transcription/my-documents')
    } catch {
      errorToast('تعذر الإرسال', 'تعذر الاتصال بالخادم.')
    } finally {
      setSubmitting(false)
    }
  }

  if (!token || !user) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center" dir="rtl">
        <Loader2 className="h-10 w-10 animate-spin text-indigo-600" aria-hidden />
      </div>
    )
  }

  if (!allowed) {
    return null
  }

  return (
    <div className="mx-auto w-full max-w-[96vw] space-y-6 pb-16" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <Link
            href="/transcription/my-documents"
            className="mb-2 inline-flex items-center gap-1 text-sm font-bold text-indigo-700 hover:text-indigo-900"
          >
            <ArrowRight className="h-4 w-4 rotate-180" />
            العودة إلى وثائقي
          </Link>
          <h1 className="text-2xl font-black tracking-tight text-slate-900">تفريغ الوثيقة</h1>
          {workspace && (
            <p className="mt-1 text-sm font-medium text-slate-600">
              {workspace.transcriptionTemplateTitle ?? 'قالب التفريغ'} —{' '}
              <span className="font-mono text-xs text-slate-500">{taskId}</span>
            </p>
          )}
        </div>
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving || loading}
              onClick={() => void handleSaveDraft()}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              حفظ المسودة
            </button>
            <button
              type="button"
              disabled={submitting || loading}
              onClick={() => void handleSubmitReview()}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-l from-indigo-600 to-blue-600 px-4 py-2.5 text-sm font-bold text-white shadow-md transition hover:from-indigo-700 hover:to-blue-700 disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              إرسال للمراجعة
            </button>
          </div>
        )}
        {readOnly && (
          <p className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700">عرض فقط — تم الإرسال للمراجعة</p>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-800">{error}</div>
      )}

      {loading && (
        <div className="flex justify-center py-20">
          <Loader2 className="h-10 w-10 animate-spin text-indigo-600" />
        </div>
      )}

      {!loading && workspace && (
        <div className="grid items-start gap-6 lg:grid-cols-5" dir="rtl">
          <section
            className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm lg:col-span-3 lg:sticky lg:top-6 lg:max-h-[calc(100vh-7.5rem)] lg:overflow-y-auto"
            dir="rtl"
          >
            <h2 className="mb-4 text-lg font-black text-slate-900">صور الوثيقة</h2>
            {imageUrls.length === 0 ? (
              <p className="text-sm font-medium text-slate-500">لم يُعثر على روابط صور في بيانات الإيداع.</p>
            ) : (
              <div className="space-y-4">
                {imageUrls.map((url, i) => (
                  <a
                    key={`${i}-${url.slice(0, 48)}`}
                    href={normalizeAttachmentUrl(url)}
                    target="_blank"
                    rel="noreferrer"
                    className="block overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
                  >
                    <img
                      src={normalizeAttachmentUrl(url)}
                      alt={`مرفق ${i + 1}`}
                      className="min-h-[75vh] max-h-[98vh] w-full object-contain"
                    />
                  </a>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm lg:col-span-2" dir="rtl">
            <h2 className="mb-4 text-lg font-black text-slate-900">حقول التفريغ</h2>
            {fields.length === 0 ? (
              <p className="text-sm text-slate-500">لا توجد حقول في قالب التفريغ المرتبط.</p>
            ) : (
              <TranscriptionTemplateFields
                fields={fields}
                values={values}
                onChange={handleChange}
                errors={fieldErrors}
                readOnly={readOnly}
              />
            )}
          </section>
        </div>
      )}
    </div>
  )
}
