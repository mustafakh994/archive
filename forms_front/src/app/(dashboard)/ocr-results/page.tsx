'use client'

import { useEffect, useMemo, useState } from 'react'
import { Loader2, Search, RefreshCw, X, Copy, Eye } from 'lucide-react'
import { apiClient, type OcrSubmissionResult, type OcrSubmissionResultDetails } from '@/lib/api/client'
import { useAuthStore } from '@/lib/store/useAuthStore'
import { isSuperAdminUser } from '@/lib/role-utils'

type StatusFilter = 'all' | 'completed' | 'failed'

function formatDate(value: string): string {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleString('ar-SY')
}

function trimText(value?: string | null, max = 180): string {
  if (!value) return '-'
  const normalized = value.replace(/\s+/g, ' ').trim()
  if (!normalized) return '-'
  return normalized.length <= max ? normalized : `${normalized.slice(0, max)}...`
}

export default function OcrResultsPage() {
  const { user } = useAuthStore()
  const [items, setItems] = useState<OcrSubmissionResult[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [viewingItem, setViewingItem] = useState<OcrSubmissionResultDetails | null>(null)
  const [loadingDetailsId, setLoadingDetailsId] = useState<string | null>(null)
  const [detailsError, setDetailsError] = useState<string | null>(null)

  const isSuperAdmin = isSuperAdminUser(user)

  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1)
      setSearch(searchInput.trim())
    }, 350)
    return () => clearTimeout(timer)
  }, [searchInput])

  const fetchData = async () => {
    if (!isSuperAdmin) {
      setItems([])
      setError('هذه الصفحة متاحة فقط للمشرف العام.')
      setLoading(false)
      return
    }

    setLoading(true)
    try {
      const response = await apiClient.getOcrSubmissionResults({
        page,
        pageSize,
        search: search || undefined,
        status: status === 'all' ? undefined : status,
        sortBy: 'createdAt',
        sortDescending: true,
      })

      if (!response.success || !response.data) {
        throw new Error(response.message || 'فشل تحميل بيانات OCR.')
      }

      setItems(response.data.items ?? [])
      setTotalItems(response.data.totalItems ?? 0)
      setTotalPages(Math.max(response.data.totalPages ?? 1, 1))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'فشل تحميل بيانات OCR.')
      setItems([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void fetchData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, pageSize, search, status, isSuperAdmin])

  const hasRows = items.length > 0
  const startRow = useMemo(() => (totalItems === 0 ? 0 : (page - 1) * pageSize + 1), [page, pageSize, totalItems])
  const endRow = useMemo(() => Math.min(page * pageSize, totalItems), [page, pageSize, totalItems])

  const openDetails = async (id: string) => {
    setDetailsError(null)
    setLoadingDetailsId(id)
    try {
      const response = await apiClient.getOcrSubmissionResultById(id)
      if (!response.success || !response.data) {
        throw new Error(response.message || 'تعذر تحميل تفاصيل نتيجة OCR.')
      }
      setViewingItem(response.data)
    } catch (e) {
      setDetailsError(e instanceof Error ? e.message : 'تعذر تحميل تفاصيل نتيجة OCR.')
    } finally {
      setLoadingDetailsId(null)
    }
  }

  const copyFullResult = async () => {
    if (!viewingItem?.rawResultJson) return
    try {
      await navigator.clipboard.writeText(viewingItem.rawResultJson)
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="space-y-5" dir="rtl">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-900">نتائج OCR</h1>
          <p className="text-sm text-slate-600 mt-1">جدول نتائج OCR المرتبطة بالوثائق المؤرشفة.</p>
        </div>
        <button
          type="button"
          onClick={() => {
            void fetchData()
          }}
          className="inline-flex items-center gap-2 px-3 py-2 border border-slate-200 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-sm font-bold"
        >
          <RefreshCw size={14} />
          تحديث
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="relative md:col-span-2">
          <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="بحث بالنص، الإيميل، القالب أو رقم الوثيقة"
            className="w-full border border-slate-200 rounded-lg pr-9 pl-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-100 focus:border-indigo-300"
          />
        </div>
        <select
          value={status}
          onChange={(e) => {
            setPage(1)
            setStatus(e.target.value as StatusFilter)
          }}
          className="border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-100 focus:border-indigo-300"
        >
          <option value="all">كل الحالات</option>
          <option value="completed">completed</option>
          <option value="failed">failed</option>
        </select>
      </div>

      {loading && (
        <div className="bg-white rounded-xl border border-slate-200 p-10 flex items-center justify-center gap-3 text-slate-600">
          <Loader2 className="animate-spin" size={18} />
          <span className="font-semibold">جاري تحميل نتائج OCR...</span>
        </div>
      )}

      {!loading && error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-rose-700 font-semibold">
          {error}
        </div>
      )}

      {!loading && !error && !hasRows && (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-slate-500">
          لا توجد نتائج OCR مطابقة للفلاتر الحالية.
        </div>
      )}

      {!loading && !error && hasRows && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-4 py-3 text-right text-xs font-bold text-slate-600">رقم الوثيقة</th>
                  <th className="px-4 py-3 text-right text-xs font-bold text-slate-600">القالب</th>
                  <th className="px-4 py-3 text-right text-xs font-bold text-slate-600">الحالة</th>
                  <th className="px-4 py-3 text-right text-xs font-bold text-slate-600">المستخلص</th>
                  <th className="px-4 py-3 text-right text-xs font-bold text-slate-600">تاريخ الحفظ</th>
                  <th className="px-4 py-3 text-right text-xs font-bold text-slate-600">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 text-xs text-slate-800 font-mono">{row.submissionId}</td>
                    <td className="px-4 py-3 text-sm text-slate-700">{row.formTitle || '-'}</td>
                    <td className="px-4 py-3 text-sm text-slate-700">{row.status || '-'}</td>
                    <td className="px-4 py-3 text-xs text-slate-700 max-w-[480px]">
                      <p className="line-clamp-3">{trimText(row.extractedTextPreview)}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">{formatDate(row.createdAt)}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      <button
                        type="button"
                        onClick={() => {
                          void openDetails(row.id)
                        }}
                        disabled={loadingDetailsId === row.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50"
                      >
                        {loadingDetailsId === row.id ? <Loader2 size={12} className="animate-spin" /> : <Eye size={12} />}
                        عرض
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="text-xs text-slate-600">
              عرض {startRow} - {endRow} من {totalItems}
            </div>
            <div className="flex items-center gap-2">
              <select
                value={pageSize}
                onChange={(e) => {
                  setPage(1)
                  setPageSize(Number(e.target.value))
                }}
                className="border border-slate-200 rounded-lg px-2 py-1.5 text-xs"
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
              </select>
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 disabled:opacity-50"
              >
                السابق
              </button>
              <span className="text-xs text-slate-700">صفحة {page} / {totalPages}</span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 disabled:opacity-50"
              >
                التالي
              </button>
            </div>
          </div>
        </div>
      )}

      {detailsError && !viewingItem && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-rose-700 text-sm font-semibold">
          {detailsError}
        </div>
      )}

      {viewingItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] p-3 sm:p-6" onClick={() => setViewingItem(null)}>
          <div
            className="mx-auto max-w-5xl bg-white rounded-2xl border border-slate-200 shadow-xl flex flex-col max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-black text-slate-900">النتيجة الكاملة لـ OCR</h2>
                <p className="text-xs text-slate-600 mt-1 truncate">Submission: {viewingItem.submissionId}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void copyFullResult()
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold"
                >
                  <Copy size={13} />
                  نسخ
                </button>
                <button
                  type="button"
                  onClick={() => setViewingItem(null)}
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50"
                  aria-label="إغلاق"
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            <div className="p-4 overflow-auto">
              <pre className="bg-slate-950 text-slate-100 rounded-xl p-4 text-xs leading-6 whitespace-pre-wrap break-words">
                {viewingItem.rawResultJson || '{}'}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
