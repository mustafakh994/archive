'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ChevronLeft,
  ChevronRight,
  FolderCheck,
  Loader2,
  Play,
  Pencil,
} from 'lucide-react'
import { useAuthStore } from '@/lib/store/useAuthStore'
import { canAccessReviewAvailableDocumentsPage } from '@/lib/role-utils'
import { useErrorToast } from '@/components/ui/Toast'

type Row = {
  reviewTaskId?: string
  ReviewTaskId?: string
  documentId?: string
  DocumentId?: string
  transcriptionTaskId?: string
  TranscriptionTaskId?: string
  documentStatus?: string
  DocumentStatus?: string
  reviewTaskStatus?: string
  ReviewTaskStatus?: string
  formName?: string
  FormName?: string
  submittedAt?: string
  SubmittedAt?: string
  submitterEmail?: string | null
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

function reviewTaskIdOf(r: Row): string {
  return (r.reviewTaskId ?? r.ReviewTaskId ?? '').toString()
}

function docStatus(r: Row): string {
  return (r.documentStatus ?? r.DocumentStatus ?? '').toString()
}

function reviewTaskStatus(r: Row): string {
  return (r.reviewTaskStatus ?? r.ReviewTaskStatus ?? '').toString()
}

/** Reviewer-owned documents (ReservedForReview, ReviewInProgress). */
export default function MyReviewDocumentsPage() {
  const router = useRouter()
  const { token, user } = useAuthStore()
  const errorToast = useErrorToast()

  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize] = useState(20)
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  /** While start-review is in flight so DB moves Reserved→InProgress before we navigate. */
  const [startingTaskId, setStartingTaskId] = useState<string | null>(null)

  const allowed = useMemo(() => canAccessReviewAvailableDocumentsPage(user), [user])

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
      const res = await fetch(`${apiUrl}/ReviewTasks/my-documents?${params.toString()}`, {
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
    if (token && allowed) void fetchRows()
  }, [token, allowed, fetchRows])

  const startReviewThenOpenTask = async (reviewTaskId: string) => {
    if (!token) return
    setStartingTaskId(reviewTaskId)
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'
      const res = await fetch(`${apiUrl}/ReviewTasks/${reviewTaskId}/start-review`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      })
      const json = (await res.json()) as { success?: boolean; message?: string }
      if (!json.success) {
        errorToast('تعذر البدء', json.message || '')
        return
      }
      router.push(`/review/tasks/${reviewTaskId}`)
    } catch {
      errorToast('تعذر البدء', 'تعذر الاتصال بالخادم.')
    } finally {
      setStartingTaskId(null)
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
    <div className="mx-auto max-w-6xl space-y-6" dir="rtl">
      <div className="flex flex-col gap-2 border-b border-slate-200 pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-xl bg-teal-50 p-2.5 text-teal-600 ring-1 ring-teal-100">
            <FolderCheck className="h-7 w-7" strokeWidth={2.2} />
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight text-slate-900">وثائقي للمراجعة</h1>
            <p className="mt-1 text-sm font-medium text-slate-600">
              الوثائق المحجوزة لك بحالتي{' '}
              <span className="font-mono text-teal-800">ReservedForReview</span> و{' '}
              <span className="font-mono text-teal-800">ReviewInProgress</span>.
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
                <th className="px-4 py-3">حالة مهمة المراجعة</th>
                <th className="px-4 py-3">تاريخ الإيداع</th>
                <th className="min-w-[18rem] px-4 py-3">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-16 text-center">
                    <Loader2 className="mx-auto h-8 w-8 animate-spin text-indigo-600" />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-slate-500 font-medium">
                    لا توجد وثائق محجوزة لك للمراجعة ضمن هذه الحالات.
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const ds = docStatus(row)
                  const rs = reviewTaskStatus(row)
                  const rid = reviewTaskIdOf(row)
                  const href = `/review/tasks/${rid}`
                  const showStart = ds === 'ReservedForReview' && rs === 'Assigned'
                  const showContinue = ds === 'ReviewInProgress' && rs === 'InProgress'
                  const formLabel = row.formName ?? row.FormName ?? '—'

                  return (
                    <tr key={`${row.documentId}-${rid}`} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-bold text-slate-800">{formLabel}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex rounded-lg bg-slate-100 px-2 py-1 font-mono text-xs text-slate-700">
                          {ds || '—'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex rounded-lg bg-teal-50 px-2 py-1 font-mono text-xs text-teal-900">
                          {rs || '—'}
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
                          {rid && showStart && (
                            <button
                              type="button"
                              disabled={startingTaskId !== null}
                              onClick={() => void startReviewThenOpenTask(rid)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900 transition hover:bg-emerald-100 disabled:opacity-50"
                            >
                              {startingTaskId === rid ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                              ) : (
                                <Play className="h-3.5 w-3.5" />
                              )}
                              Start Review
                            </button>
                          )}
                          {rid && showContinue && (
                            <Link
                              href={href}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-900 transition hover:bg-indigo-100"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Continue Review
                            </Link>
                          )}
                          {!showStart && !showContinue && (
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
    </div>
  )
}
