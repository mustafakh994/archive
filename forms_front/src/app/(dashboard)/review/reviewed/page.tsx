'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  History,
  Loader2,
  XCircle,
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
  decision?: string
  Decision?: string
  reviewedAt?: string | null
  ReviewedAt?: string | null
  formName?: string
  FormName?: string
  submittedAt?: string
  SubmittedAt?: string
  submitterEmail?: string | null
  notes?: string | null
  Notes?: string | null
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

type DecisionFilter = 'All' | 'Approved' | 'Rejected'

function pickStr(...vals: Array<string | null | undefined>): string {
  for (const v of vals) {
    if (v !== null && v !== undefined && v !== '') return String(v)
  }
  return ''
}

function reviewTaskIdOf(r: Row): string {
  return pickStr(r.reviewTaskId, r.ReviewTaskId)
}

function decisionOf(r: Row): string {
  return pickStr(r.decision, r.Decision)
}

function docStatus(r: Row): string {
  return pickStr(r.documentStatus, r.DocumentStatus)
}

function reviewedAtOf(r: Row): string {
  return pickStr(r.reviewedAt, r.ReviewedAt)
}

function notesOf(r: Row): string {
  return pickStr(r.notes, r.Notes)
}

function formatDt(iso: string): string {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString('ar-SA', {
      dateStyle: 'medium',
      timeStyle: 'short',
    })
  } catch {
    return iso
  }
}

/** Reviewer history of completed review tasks (Approved or Rejected). */
export default function MyReviewedDocumentsPage() {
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
  const [decisionFilter, setDecisionFilter] = useState<DecisionFilter>('All')

  const allowed = useMemo(() => canAccessReviewAvailableDocumentsPage(user), [user])

  useEffect(() => {
    if (user === null && !token) return
    if (user && !allowed) {
      router.replace('/unauthorized')
    }
  }, [user, token, allowed, router])

  // Reset to first page whenever the decision filter changes.
  useEffect(() => {
    setPage(1)
  }, [decisionFilter])

  const fetchRows = useCallback(async () => {
    if (!token || !allowed) return
    setLoading(true)
    setError(null)
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        sortDescending: 'true',
      })
      if (decisionFilter !== 'All') {
        params.set('decision', decisionFilter)
      }
      const res = await fetch(`${apiUrl}/ReviewTasks/my-reviewed-documents?${params.toString()}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      })
      const json = await res.json()
      if (!json.success || !json.data) {
        const msg = json.message || 'تعذر تحميل القائمة'
        setError(msg)
        setRows([])
        if (!json.success) errorToast('تعذر التحميل', msg)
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
          : typeof data.TotalPages === 'number'
            ? data.TotalPages
            : pageSize > 0
              ? Math.max(1, Math.ceil(total / pageSize))
              : 1
      setRows(items)
      setTotalItems(total)
      setTotalPages(tp)
    } catch {
      const msg = 'حدث خطأ أثناء الاتصال بالخادم'
      setError(msg)
      setRows([])
      errorToast('تعذر التحميل', msg)
    } finally {
      setLoading(false)
    }
  }, [token, allowed, page, pageSize, decisionFilter, errorToast])

  useEffect(() => {
    if (token && allowed) void fetchRows()
  }, [token, allowed, fetchRows])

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

  const filterButton = (value: DecisionFilter, label: string) => {
    const active = decisionFilter === value
    return (
      <button
        key={value}
        type="button"
        onClick={() => setDecisionFilter(value)}
        aria-pressed={active}
        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
          active
            ? 'border-indigo-300 bg-indigo-50 text-indigo-800 shadow-sm'
            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
        }`}
      >
        {label}
      </button>
    )
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6" dir="rtl">
      <div className="flex flex-col gap-2 border-b border-slate-200 pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-xl bg-indigo-50 p-2.5 text-indigo-600 ring-1 ring-indigo-100">
            <History className="h-7 w-7" strokeWidth={2.2} />
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight text-slate-900">سجل المراجعات</h1>
            <p className="mt-1 text-sm font-medium text-slate-600">
              الوثائق التي قمت بمراجعتها — حالتا{' '}
              <span className="font-mono text-emerald-800">Approved</span> و{' '}
              <span className="font-mono text-rose-800">Rejected</span>.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {filterButton('All', 'الكل')}
          {filterButton('Approved', 'موافَق عليها')}
          {filterButton('Rejected', 'مرفوضة')}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-800">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full text-right text-sm">
            <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-4 py-3">القالب</th>
                <th className="px-4 py-3">القرار</th>
                <th className="px-4 py-3">حالة الوثيقة</th>
                <th className="px-4 py-3">تاريخ المراجعة</th>
                <th className="px-4 py-3">تاريخ الإيداع</th>
                <th className="min-w-[14rem] px-4 py-3">الملاحظات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-16 text-center">
                    <Loader2 className="mx-auto h-8 w-8 animate-spin text-indigo-600" />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center font-medium text-slate-500">
                    لا توجد مراجعات سابقة ضمن هذا التصفية.
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const rid = reviewTaskIdOf(row)
                  const decision = decisionOf(row)
                  const isApproved = decision === 'Approved'
                  const isRejected = decision === 'Rejected'
                  const ds = docStatus(row)
                  const formLabel = pickStr(row.formName, row.FormName) || '—'
                  const reviewed = reviewedAtOf(row)
                  const submitted = pickStr(row.submittedAt, row.SubmittedAt)
                  const notes = notesOf(row)

                  return (
                    <tr key={`${pickStr(row.documentId, row.DocumentId)}-${rid}`} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-bold text-slate-800">{formLabel}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-mono text-xs ring-1 ${
                            isApproved
                              ? 'bg-emerald-50 text-emerald-900 ring-emerald-200'
                              : isRejected
                                ? 'bg-rose-50 text-rose-900 ring-rose-200'
                                : 'bg-slate-100 text-slate-700 ring-slate-200'
                          }`}
                        >
                          {isApproved ? (
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                          ) : isRejected ? (
                            <XCircle className="h-3.5 w-3.5" aria-hidden />
                          ) : null}
                          {decision || '—'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex rounded-lg bg-slate-100 px-2 py-1 font-mono text-xs text-slate-700">
                          {ds || '—'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{formatDt(reviewed)}</td>
                      <td className="px-4 py-3 text-slate-600">{formatDt(submitted)}</td>
                      <td className="px-4 py-3 text-slate-700">
                        {notes ? (
                          <span
                            className="line-clamp-2 break-words text-xs leading-5"
                            title={notes}
                          >
                            {notes}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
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
