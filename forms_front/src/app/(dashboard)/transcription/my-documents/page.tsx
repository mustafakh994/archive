'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronLeft, ChevronRight, ClipboardPen, Loader2, Play, Pencil, MessageSquareWarning, X } from 'lucide-react'
import { useAuthStore } from '@/lib/store/useAuthStore'
import { canAccessTranscriptionAvailableDocumentsPage } from '@/lib/role-utils'

type Row = {
  documentId: string
  transcriptionTaskId?: string
  TranscriptionTaskId?: string
  documentStatus?: string
  DocumentStatus?: string
  transcriptionTaskStatus?: string
  TranscriptionTaskStatus?: string
  taskStartedAt?: string | null
  TaskStartedAt?: string | null
  taskAssignedAt?: string | null
  taskExpiresAt?: string | null
  formName?: string
  FormName?: string
  submittedAt?: string
  SubmittedAt?: string
  submitterEmail?: string | null
  rejectionNotes?: string | null
  RejectionNotes?: string | null
}

type PagedPayload = {
  items?: Row[]
  Items?: Row[]
  totalItems?: number
  TotalItems?: number
  page?: number
  Page?: number
  pageSize?: number
  PageSize?: number
  totalPages?: number
  TotalPages?: number
}

function docStatus(r: Row): string {
  return (r.documentStatus ?? r.DocumentStatus ?? '').toString()
}

function taskStarted(r: Row): string | null | undefined {
  return r.taskStartedAt ?? r.TaskStartedAt
}

function taskIdOf(r: Row): string {
  return (r.transcriptionTaskId ?? (r as Row & { TranscriptionTaskId?: string }).TranscriptionTaskId ?? '').toString()
}

function rejectionText(r: Row): string | null | undefined {
  return r.rejectionNotes ?? r.RejectionNotes
}

export default function MyTranscriptionDocumentsPage() {
  const router = useRouter()
  const { token, user } = useAuthStore()

  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize] = useState(20)
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [notesModal, setNotesModal] = useState<{ title: string; body: string } | null>(null)

  const allowed = useMemo(() => canAccessTranscriptionAvailableDocumentsPage(user), [user])

  useEffect(() => {
    if (user === null && !token) return
    if (user && !allowed) {
      router.replace('/unauthorized')
    }
  }, [user, token, allowed, router])

  const fetchRows = useCallback(async () => {
    if (!token || !allowed) return
    setLoading(true)
    setError(null)
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        sortBy: 'submittedAt',
        sortDescending: 'true',
      })
      const res = await fetch(`${apiUrl}/formsubmissions/my-transcription-documents?${params.toString()}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      })
      const json = await res.json()
      if (!json.success || !json.data) {
        setError(json.message || 'تعذر تحميل القائمة')
        setRows([])
        return
      }
      const data = json.data as PagedPayload
      const items = data.items ?? data.Items ?? []
      const total =
        typeof data.totalItems === 'number'
          ? data.totalItems
          : typeof data.TotalItems === 'number'
            ? data.TotalItems
            : 0
      const tp =
        typeof data.totalPages === 'number'
          ? data.totalPages
          : pageSize > 0
            ? Math.max(1, Math.ceil(total / pageSize))
            : 1
      setRows(items)
      setTotalItems(total)
      setTotalPages(tp)
    } catch {
      setError('حدث خطأ أثناء الاتصال بالخادم')
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [token, allowed, page, pageSize])

  useEffect(() => {
    if (token && allowed) fetchRows()
  }, [token, allowed, fetchRows])

  const openRejectionNotes = (r: Row) => {
    const notes = rejectionText(r)
    const title = (r.formName ?? r.FormName ?? 'الوثيقة').toString()
    setNotesModal({
      title,
      body:
        notes && notes.trim().length > 0
          ? notes
          : 'لا توجد ملاحظات رفض مسجّلة لهذه الوثيقة بعد. عند توفرها من مسار المراجعة ستظهر هنا.',
    })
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
    <div className="mx-auto max-w-6xl space-y-6" dir="rtl">
      <div className="flex flex-col gap-2 border-b border-slate-200 pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-xl bg-indigo-50 p-2.5 text-indigo-600 ring-1 ring-indigo-100">
            <ClipboardPen className="h-7 w-7" strokeWidth={2.2} />
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight text-slate-900">وثائق التفريغ الخاصة بي</h1>
            <p className="mt-1 text-sm font-medium text-slate-600">
              الوثائق المحجوزة لك بحالات: محجوز للتفريغ، تفريغ قيد التنفيذ، أو مرفوض.
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-800">{error}</div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full text-right text-sm">
            <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-4 py-3">القالب</th>
                <th className="px-4 py-3">حالة الوثيقة</th>
                <th className="px-4 py-3">تاريخ الإيداع</th>
                <th className="min-w-[14rem] px-4 py-3">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={4} className="px-4 py-16 text-center">
                    <Loader2 className="mx-auto h-8 w-8 animate-spin text-indigo-600" />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-12 text-center text-slate-500 font-medium">
                    لا توجد وثائق محجوزة لك ضمن هذه الحالات.
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const st = docStatus(row)
                  const started = Boolean(taskStarted(row))
                  const showStart = st === 'ReservedForTranscription' && !started
                  const showContinue = st === 'TranscriptionInProgress' || (st === 'ReservedForTranscription' && started)
                  const showRejectNotes = st === 'Rejected'
                  const formLabel = row.formName ?? row.FormName ?? '—'
                  const tid = taskIdOf(row)
                  const transcribeHref = tid ? `/transcription/tasks/${tid}` : '#'

                  return (
                    <tr key={`${row.documentId}-${row.transcriptionTaskId}`} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-bold text-slate-800">{formLabel}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex rounded-lg bg-slate-100 px-2 py-1 font-mono text-xs text-slate-700">
                          {st || '—'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {row.submittedAt ?? row.SubmittedAt
                          ? new Date((row.submittedAt ?? row.SubmittedAt) as string).toLocaleString('ar-SA', {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })
                          : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {showStart && tid && (
                            <Link
                              href={transcribeHref}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900 transition hover:bg-emerald-100"
                            >
                              <Play className="h-3.5 w-3.5" />
                              بدء التفريغ
                            </Link>
                          )}
                          {showContinue && tid && (
                            <Link
                              href={transcribeHref}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-900 transition hover:bg-indigo-100"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              متابعة المسودة
                            </Link>
                          )}
                          {showRejectNotes && tid && (
                            <Link
                              href={transcribeHref}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 transition hover:bg-slate-50"
                            >
                              فتح التفريغ
                            </Link>
                          )}
                          {showRejectNotes && (
                            <button
                              type="button"
                              onClick={() => openRejectionNotes(row)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-950 transition hover:bg-amber-100"
                            >
                              <MessageSquareWarning className="h-3.5 w-3.5" />
                              ملاحظات الرفض
                            </button>
                          )}
                          {!showStart && !showContinue && !showRejectNotes && (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {!loading && totalItems > 0 && (
          <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 sm:flex-row">
            <p className="text-xs font-bold text-slate-500">
              إجمالي {totalItems} — الصفحة {page} من {totalPages}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
                السابق
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-40"
              >
                التالي
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {notesModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="rejection-notes-title"
        >
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl" dir="rtl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <h2 id="rejection-notes-title" className="text-lg font-black text-slate-900">
                ملاحظات الرفض — {notesModal.title}
              </h2>
              <button
                type="button"
                onClick={() => setNotesModal(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="whitespace-pre-wrap text-sm font-medium leading-relaxed text-slate-700">{notesModal.body}</p>
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setNotesModal(null)}
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
