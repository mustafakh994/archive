'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { Download, Eye, FileText, Mail } from 'lucide-react'
import {
  isApiAttachmentDownloadUrl,
  fetchAttachmentWithAuth,
  triggerBrowserDownload,
  openAttachmentInNewTabWithAuth,
  downloadFileAsBlob,
} from '@/lib/attachment-download-client'

interface LocationDisplayProps {
  lat: number
  lng: number
}

const addressCache = new Map<string, string>()
let lastApiCall = 0
const API_DELAY = 1000

function LocationDisplay({ lat, lng }: LocationDisplayProps) {
  const [address, setAddress] = useState<string>('...')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const reverseGeocode = async () => {
      try {
        setLoading(true)
        setError(null)
        const roundedLat = Math.round(lat * 10000) / 10000
        const roundedLng = Math.round(lng * 10000) / 10000
        const cacheKey = `${roundedLat},${roundedLng}`
        if (addressCache.has(cacheKey)) {
          setAddress(addressCache.get(cacheKey)!)
          setLoading(false)
          return
        }
        const now = Date.now()
        if (now - lastApiCall < API_DELAY) {
          await new Promise((resolve) => setTimeout(resolve, API_DELAY - (now - lastApiCall)))
        }
        lastApiCall = Date.now()
        const response = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=json&lat=${roundedLat}&lon=${roundedLng}&zoom=18&addressdetails=1`,
          { headers: { 'User-Agent': 'Forms-App/1.0' } },
        )
        if (!response.ok) throw new Error('Failed')
        const data = await response.json()
        let displayAddress = '—'
        if (data?.display_name) {
          displayAddress = data.display_name
          addressCache.set(cacheKey, displayAddress)
        }
        setAddress(displayAddress)
      } catch {
        setError('تعذر تحميل العنوان')
        setAddress(`${lat}, ${lng}`)
      } finally {
        setLoading(false)
      }
    }
    if (lat && lng && !isNaN(lat) && !isNaN(lng)) reverseGeocode()
    else {
      setAddress('إحداثيات غير صالحة')
      setLoading(false)
    }
  }, [lat, lng])

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-gray-600">
        <div className="h-4 w-4 animate-spin rounded-full border-b-2 border-blue-600" />
        <span>جاري تحديد العنوان...</span>
      </div>
    )
  }

  return (
    <div className="text-sm text-gray-900">
      {error ? (
        <p className="text-red-600">{error}</p>
      ) : (
        <>
          <div className="font-medium">{address}</div>
          <div className="mt-1 text-xs text-gray-500">
            {lat}, {lng}
          </div>
        </>
      )}
    </div>
  )
}

export interface SubmissionStyleFormField {
  id: string
  type: string
  properties: {
    label: string
    placeholder?: string
    required?: boolean
    options?: Array<{ label: string; value?: string }>
    minValue?: number
    maxValue?: number
    maxLength?: number
    isSearchable?: boolean
  }
}

function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

function extractFormFieldsFromSchemaBlob(blob: unknown): any[] {
  const root = parseMaybeJson(blob) ?? blob
  if (!root) return []
  if (Array.isArray(root)) return root as any[]

  if (typeof root !== 'object') return []

  const o = root as Record<string, unknown>

  if (Array.isArray(o.fields)) return o.fields as any[]
  if (Array.isArray(o.Fields)) return o.Fields as any[]

  const nested = o.formSchema as Record<string, unknown> | undefined
  if (nested && Array.isArray(nested.fields)) return nested.fields as any[]
  if (nested && Array.isArray(nested.Fields)) return nested.Fields as any[]

  const content = o.content ?? o.Content
  if (content && typeof content === 'object') {
    const c = content as Record<string, unknown>
    const inner = c.formSchema ?? c.FormSchema
    const fromInner = extractFormFieldsFromSchemaBlob(inner)
    if (fromInner.length > 0) return fromInner
  }

  const pages = o.pages ?? o.Pages
  if (Array.isArray(pages)) {
    const acc: any[] = []
    for (const p of pages) {
      if (!p || typeof p !== 'object') continue
      const rec = p as Record<string, unknown>
      const pf = rec.fields ?? rec.Fields
      if (Array.isArray(pf)) acc.push(...pf)
    }
    if (acc.length > 0) return acc
  }

  return []
}

function normalizeFieldShape(f: any): SubmissionStyleFormField {
  const props = (f?.properties ?? f?.Properties ?? {}) as Record<string, any>
  const rawOptions = props.options ?? props.Options
  const options = Array.isArray(rawOptions)
    ? rawOptions.map((opt: any) => ({
        label: opt.label ?? opt.Label ?? '',
        value: opt.value ?? opt.Value ?? opt.id ?? opt.Id ?? opt.label ?? opt.Label,
      }))
    : undefined
  return {
    id: f.id ?? f.Id ?? '',
    type: (f.type ?? f.Type ?? '') as string,
    properties: {
      label: props.label ?? props.Label ?? '',
      placeholder: props.placeholder ?? props.Placeholder,
      required: props.required ?? props.Required,
      options,
      minValue: props.minValue ?? props.MinValue,
      maxValue: props.maxValue ?? props.MaxValue,
      maxLength: props.maxLength ?? props.MaxLength,
      isSearchable: props.isSearchable ?? props.IsSearchable,
    },
  }
}

/**
 * Resolve fields from transcription / form schema payloads: JSON string, object, `/api/forms` DTO branch, pages[], etc.
 */
export function submissionFieldsFromSchemaInput(schemaInput: unknown): SubmissionStyleFormField[] {
  if (schemaInput === null || schemaInput === undefined) return []
  if (typeof schemaInput === 'string' && !schemaInput.trim()) return []

  const raw = extractFormFieldsFromSchemaBlob(schemaInput)
  return raw
    .filter((x) => {
      const t = (x?.type ?? x?.Type ?? '') as string
      return typeof t === 'string' && !t.startsWith('display_')
    })
    .map(normalizeFieldShape)
}

/** @deprecated Prefer submissionFieldsFromSchemaInput (handles object + string). */
export function submissionFieldsFromSchemaJson(schemaJson: string | null | undefined): SubmissionStyleFormField[] {
  return submissionFieldsFromSchemaInput(schemaJson)
}

export function renderSubmissionFieldValue(
  field: SubmissionStyleFormField,
  value: unknown,
  token: string | null,
): ReactNode {
  if (value === null || value === undefined || value === '') {
    return <span className="italic text-gray-400">لم يتم الإجابة</span>
  }

  switch (field.type) {
    case 'checkbox':
      if (Array.isArray(value)) {
        if (value.length === 0) {
          return <span className="italic text-gray-400">لم يتم الإجابة</span>
        }
        return (
          <div className="flex flex-wrap gap-2">
            {value.map((v) => (
              <span
                key={String(v)}
                className="inline-flex items-center rounded-md bg-blue-50 px-3 py-1.5 text-sm font-medium text-blue-900"
              >
                {String(v)}
              </span>
            ))}
          </div>
        )
      }
      return (
        <span
          className={`rounded-md px-3 py-1.5 text-sm font-medium ${value ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-800'}`}
        >
          {value ? 'نعم ✓' : 'لا'}
        </span>
      )

    case 'date': {
      const dateObj = new Date(value as string | number)
      const formattedDate = dateObj.toLocaleDateString('ar-SY', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
      return (
        <div className="flex items-center gap-2">
          <span className="font-medium text-gray-900">{formattedDate}</span>
          <span className="text-xs text-gray-500">({dateObj.toLocaleDateString('ar-SY', { dateStyle: 'long' })})</span>
        </div>
      )
    }

    case 'dropdown': {
      const dropdownOption = field.properties.options?.find(
        (opt) => opt.value === value || opt.label === value,
      )
      return (
        <span className="inline-flex items-center rounded-md bg-blue-50 px-3 py-1.5 text-sm font-medium text-blue-900">
          {dropdownOption?.label || String(value)}
        </span>
      )
    }

    case 'radio_group': {
      const radioOption = field.properties.options?.find((opt) => opt.value === value || opt.label === value) as
        | ({ label?: string; value?: string; imageUrl?: string } & Record<string, unknown>)
        | undefined
      return (
        <div className="flex items-center gap-3 rounded-md border border-blue-200 bg-blue-50 px-3 py-2">
          <span className="font-medium text-blue-900">{radioOption?.label || String(value)}</span>
          {radioOption?.imageUrl ? (
            <img
              src={radioOption.imageUrl as string}
              alt={radioOption.label as string}
              className="h-16 w-16 rounded border border-blue-300 object-cover"
            />
          ) : null}
        </div>
      )
    }

    case 'number':
    case 'linear_scale':
      return <span className="font-mono font-medium text-gray-900">{String(value)}</span>

    case 'email':
      return (
        <a href={`mailto:${value}`} className="flex items-center gap-2 font-medium text-blue-600 hover:underline">
          <Mail size={16} />
          <span className="text-gray-900">{String(value)}</span>
        </a>
      )

    case 'file_upload':
      if (typeof value === 'string' && isApiAttachmentDownloadUrl(value)) {
        return (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  void openAttachmentInNewTabWithAuth(value, token).catch((e) =>
                    alert(e instanceof Error ? e.message : 'فشل العرض'),
                  )
                }}
                className="inline-flex items-center gap-2 rounded-md border border-indigo-200 bg-indigo-50 px-4 py-2 font-medium text-indigo-800 transition-colors hover:bg-indigo-100"
              >
                <Eye size={16} />
                <span>عرض المرفق</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void fetchAttachmentWithAuth(value, token)
                    .then(({ blob, filename }) => triggerBrowserDownload(blob, filename))
                    .catch((e) => alert(e instanceof Error ? e.message : 'فشل التحميل'))
                }}
                className="inline-flex items-center gap-2 rounded-md border border-green-200 bg-green-50 px-4 py-2 font-medium text-green-800 transition-colors hover:bg-green-100"
              >
                <Download size={16} />
                <span>تحميل</span>
              </button>
            </div>
            <p className="text-xs text-gray-500">المرفقات الخاصة تُفك تشفيرها في الخادم قبل العرض</p>
          </div>
        )
      }

      if (typeof value === 'string' && value.startsWith('http')) {
        return (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                void downloadFileAsBlob(value, token).catch((e) =>
                  alert(e instanceof Error ? e.message : 'فشل التحميل'),
                )
              }}
              className="inline-flex items-center gap-2 rounded-md border border-green-200 bg-green-50 px-4 py-2 font-medium text-green-800 transition-colors hover:bg-green-100"
            >
              <Download size={16} />
              <span>تحميل الملف</span>
            </button>
          </div>
        )
      }

      return <span className="font-medium text-gray-900">{String(value)}</span>

    case 'long_text':
      return (
        <div className="rounded-md border border-gray-200 bg-gray-50 p-4 text-sm leading-relaxed whitespace-pre-wrap text-gray-900">
          {String(value)}
        </div>
      )

    case 'location':
      if (typeof value === 'object' && value !== null) {
        const { accuracy, latitude, longitude, timestamp } = value as Record<string, unknown>
        return (
          <div className="rounded-md border border-blue-200 bg-blue-50 p-4">
            <div className="space-y-3">
              <div className="rounded border border-blue-200 bg-white p-3">
                <div className="mb-2 flex items-center gap-2">
                  <span className="font-semibold text-blue-900">العنوان</span>
                </div>
                <LocationDisplay lat={latitude as number} lng={longitude as number} />
              </div>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <span className="font-semibold text-blue-900">خط العرض:</span>
                  <span className="mr-2 text-blue-800">{String(latitude)}</span>
                </div>
                <div>
                  <span className="font-semibold text-blue-900">خط الطول:</span>
                  <span className="mr-2 text-blue-800">{String(longitude)}</span>
                </div>
                <div>
                  <span className="font-semibold text-blue-900">الدقة:</span>
                  <span className="mr-2 text-blue-800">{accuracy != null ? `${accuracy} م` : '—'}</span>
                </div>
                <div>
                  <span className="font-semibold text-blue-900">الوقت:</span>
                  <span className="mr-2 text-blue-800">
                    {timestamp ? new Date(timestamp as number | string).toLocaleString('ar-SY') : '—'}
                  </span>
                </div>
              </div>
              <div className="pt-2">
                <a
                  href={`https://www.google.com/maps?q=${latitude},${longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700"
                >
                  خريطة Google
                </a>
              </div>
            </div>
          </div>
        )
      }
      return <span className="font-medium text-gray-900">{JSON.stringify(value)}</span>

    case 'signature': {
      if (typeof value !== 'string' || value.length < 11) break
      const isValidBase64 = value.startsWith('data:image/') || /^[A-Za-z0-9+/]+=*$/.test(value)
      if (isValidBase64) {
        const displayUrl = value.startsWith('data:') ? value : `data:image/png;base64,${value}`
        return (
          <div className="mt-2">
            <img src={displayUrl} alt="" className="max-h-96 max-w-full cursor-pointer rounded-lg border border-gray-200 shadow-sm" />
            <a
              href={displayUrl}
              download={`signature-${field.id}.png`}
              className="mt-2 inline-flex text-sm text-purple-600 hover:text-purple-800"
            >
              تحميل التوقيع
            </a>
          </div>
        )
      }
      break
    }

    case 'short_text':
    default:
      if (typeof value === 'object' && value !== null) {
        return (
          <div className="rounded-md border border-gray-200 bg-gray-50 p-3">
            <pre className="whitespace-pre-wrap text-sm text-gray-900">{JSON.stringify(value, null, 2)}</pre>
          </div>
        )
      }

      if (
        typeof value === 'string' &&
        field.properties.label &&
        (field.properties.label.toLowerCase().includes('signature') ||
          field.properties.label.toLowerCase().includes('توقيع'))
      ) {
        const v = value
        const isValidBase64 = v.startsWith('data:image/') || /^[A-Za-z0-9+/]+=*$/.test(v)
        if (isValidBase64 && v.length > 10) {
          const displayUrl = v.startsWith('data:') ? v : `data:image/png;base64,${v}`
          return (
            <div className="mt-2">
              <img
                src={displayUrl}
                alt={field.properties.label}
                className="max-h-96 max-w-full cursor-pointer rounded-lg border border-gray-200 shadow-sm"
              />
              <a
                href={displayUrl}
                download={`signature-${field.id}.png`}
                className="mt-2 inline-flex text-sm text-purple-600 hover:text-purple-800"
              >
                تحميل التوقيع
              </a>
            </div>
          )
        }
      }

      return <span className="font-medium text-gray-900">{String(value)}</span>
  }
}

type Props = {
  title?: string
  subtitle?: string | null
  /** Raw schema: JSON string, parsed object, or `/api/forms` response `formSchema`. */
  schema?: unknown
  fields?: SubmissionStyleFormField[]
  values: Record<string, unknown>
  token: string | null
  loading?: boolean
}

/**
 * Mirrors the archived-submissions modal block «بيانات الإرسال» (dashboard submissions → تفاصيل الإرسال),
 * keyed by `/api/forms/:id`-style schemas.
 */
export function SubmissionStyleResponseSection({
  title = 'بيانات الإرسال',
  subtitle,
  schema,
  fields: fieldsProp,
  values,
  token,
  loading,
}: Props) {
  const fields = fieldsProp ?? submissionFieldsFromSchemaInput(schema)

  return (
    <div dir="rtl">
      <div className="mb-6">
        <h4 className="mb-2 flex items-center gap-3 text-xl font-bold text-gray-900">
          <FileText size={24} className="text-blue-600" aria-hidden />
          {title}
        </h4>
        {subtitle ? <p className="text-sm font-medium text-gray-600">{subtitle}</p> : null}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-blue-600" />
        </div>
      ) : fields.length > 0 ? (
        <div className="space-y-3">
          {fields.map((field) => (
            <div
              key={field.id}
              className="rounded-lg border border-gray-200 bg-white p-6 transition-shadow hover:shadow-sm"
            >
              <label className="mb-4 block text-lg font-bold text-gray-800">
                {field.properties.label || field.id}
                {field.properties.required ? <span className="mr-2 text-xl text-red-500">*</span> : null}
              </label>
              <div>{renderSubmissionFieldValue(field, values[field.id], token)}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-lg bg-gray-50 p-6">
          <p className="mb-3 text-base text-gray-600">لم يتم العثور على تفاصيل الحقول من القالب. عرض البيانات الخام:</p>
          <pre className="whitespace-pre-wrap text-base text-gray-900">{JSON.stringify(values, null, 2)}</pre>
        </div>
      )}
    </div>
  )
}
