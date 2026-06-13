'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ClipboardCheck, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import { useAuthStore } from '@/lib/store/useAuthStore'
import { canAccessReviewAvailableDocumentsPage } from '@/lib/role-utils'
import { useSuccessToast, useErrorToast } from '@/components/ui/Toast'

type SubmissionRow = {
  id?: string
  Id?: string
  formId?: string
  FormId?: string
  formName?: string
  FormName?: string
  submitterEmail?: string | null
  SubmitterEmail?: string | null
  submittedAt: string
  SubmittedAt?: string
  documentStatus?: string
  DocumentStatus?: string
}

type PagedPayload = {
  items?: SubmissionRow[]
  Items?: SubmissionRow[]
  totalItems?: number
  TotalItems?: number
  page?: number
  Page?: number
  pageSize?: number
  PageSize?: number
  totalPages?: number
  TotalPages?: number
}

function rowId(row: SubmissionRow): string {
  return (row.id ?? row.Id ?? '').toString()
}

function rowFormName(row: SubmissionRow): string {
  return (row.formName ?? row.FormName ?? '').toString()
}

function rowSubmitterEmail(row: SubmissionRow): string {
  return (row.submitterEmail ?? row.SubmitterEmail ?? '').toString()
}

function rowSubmittedAt(row: SubmissionRow): string {
  return (row.submittedAt ?? row.SubmittedAt ?? '').toString()
}

/** Reviewer-only queue: documents awaiting review (AvailableForReview). */
export default function AvailableDocumentsForReviewPage() {
  const router = useRouter()
  const { token, user } = useAuthStore()
  const successToast = useSuccessToast()
  const errorToast = useErrorToast()

  const [checked, setChecked] = useState<Set<string>>(() => new Set())
  const [rows, setRows] = useState<SubmissionRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize] = useState(20)
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [reserving, setReserving] = useState(false)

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
      const res = await fetch(`${apiUrl}/formsubmissions/available-for-review`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          page,
          pageSize,
          sortBy: 'submittedAt',
          sortDescending: true,
        }),
      })
      const json = await res.json()
      if (!json.success || !json.data) {
        setError(json.message || 'تعذر تحميل الوثائق')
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
      setChecked((prev) => {
        const next = new Set<string>()
        prev.forEach((id) => {
          if (items.some((r) => rowId(r) === id)) next.add(id)
        })
        return next
      })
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

  const toggleOne = (id: string) => {
    setChecked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const togglePage = () => {
    const pageIds = rows.map((r) => rowId(r)).filter((id) => id.length > 0)
    const allSelected = pageIds.length > 0 && pageIds.every((id) => checked.has(id))
    setChecked((prev) => {
      const next = new Set(prev)
      if (allSelected) {
        pageIds.forEach((id) => next.delete(id))
      } else {
        pageIds.forEach((id) => next.add(id))
      }
      return next
    })
  }

  const handleReserveForReview = async () => {
    if (checked.size === 0) {
      errorToast('لم يتم اختيار وثائق', 'اختر وثيقة واحدة على الأقل ثم اضغط Reserve for Review.')
      return
    }
    if (!token) return
    setReserving(true)
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'
      const documentIds = Array.from(checked)
      const res = await fetch(`${apiUrl}/formsubmissions/reserve-for-review`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ documentIds }),
      })
      const json = (await res.json()) as {
        success?: boolean
        message?: string
        data?: { reservedCount?: number; ReservedCount?: number }
      }
      if (!json.success) {
        errorToast('تعذر الحجز', json.message || 'حدث خطأ من الخادم.')
        return
      }
      const count =
        typeof json.data?.reservedCount === 'number'
          ? json.data.reservedCount
          : typeof json.data?.ReservedCount === 'number'
            ? json.data.ReservedCount
            : documentIds.length
      successToast('تم الحجز', `تم حجز ${count} وثيقة للمراجعة (Reserved for review).`)
      setChecked(new Set())
      await fetchRows()
    } catch {
      errorToast('تعذر الحجز', 'تعذر الاتصال بالخادم.')
    } finally {
      setReserving(false)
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

  const pageAllSelected =
    rows.length > 0 &&
    rows
      .map((r) => rowId(r))
      .filter((id) => id.length > 0)
      .every((id) => checked.has(id))

  return (
    <div className="mx-auto max-w-6xl space-y-6" dir="rtl">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-slate-900">وثائق جاهزة للمراجعة</h1>
          <p className="mt-1 text-sm font-medium text-slate-600">
            Available Documents for Review — الحالة{' '}
            <span className="font-mono text-indigo-700">AvailableForReview</span> فقط.
          </p>
        </div>
        <button
          type="button"
          disabled={reserving}
          onClick={() => void handleReserveForReview()}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-emerald-600 to-teal-600 px-6 py-3 text-sm font-bold text-white shadow-md transition hover:from-emerald-700 hover:to-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {reserving ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
          ) : (
            <ClipboardCheck className="h-5 w-5" strokeWidth={2.5} />
          )}
          Reserve for Review
          {checked.size > 0 ? ` (${checked.size})` : ''}
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-800">{error}</div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full text-right text-sm">
            <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="w-12 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={pageAllSelected}
                    onChange={togglePage}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    aria-label="تحديد كل الوثائق في الصفحة"
                  />
                </th>
                <th className="px-4 py-3">القالب</th>
                <th className="px-4 py-3">البريد</th>
                <th className="px-4 py-3">تاريخ الإيداع</th>
                <th className="px-4 py-3">المعرّف</th>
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
                    لا توجد وثائق جاهزة للمراجعة حالياً.
                  </td>
                </tr>
              ) : (
                rows.map((row, idx) => {
                  const id = rowId(row)
                  const submittedAt = rowSubmittedAt(row)
                  const formName = rowFormName(row)
                  const submitterEmail = rowSubmitterEmail(row)

                  return (
                  <tr key={id || `row-${idx}`} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={id.length > 0 && checked.has(id)}
                        onChange={() => id && toggleOne(id)}
                        disabled={!id}
                        className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        aria-label={`تحديد وثيقة ${id || 'unknown-id'}`}
                      />
                    </td>
                    <td className="px-4 py-3 font-bold text-slate-800">{formName || '—'}</td>
                    <td className="px-4 py-3 text-slate-700">{submitterEmail || '—'}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {submittedAt
                        ? new Date(submittedAt).toLocaleString('ar-SA', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })
                        : '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500">{id || '—'}</td>
                  </tr>
                )})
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
