'use client'

import React from 'react'

export type TranscriptionFieldValues = Record<string, unknown>

type Props = {
  fields: any[]
  values: TranscriptionFieldValues
  onChange: (fieldId: string, value: unknown) => void
  errors: Record<string, string>
  readOnly: boolean
}

export default function TranscriptionTemplateFields({ fields, values, onChange, errors, readOnly }: Props) {
  const baseInput =
    'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:cursor-not-allowed disabled:bg-slate-50'

  const renderDisplay = (field: any) => {
    const props = field.properties || {}
    switch (field.type) {
      case 'display_text':
        return (
          <div
            key={field.id}
            className="prose prose-sm max-w-none text-slate-800"
            dir="rtl"
            dangerouslySetInnerHTML={{ __html: props.label || '' }}
          />
        )
      case 'display_image':
        return (
          <div key={field.id} className="space-y-2 text-center">
            {props.label && <p className="text-sm font-bold text-slate-800">{props.label}</p>}
            <img
              src={props.src || props.imageUrl}
              alt=""
              className="mx-auto max-h-80 max-w-full rounded-lg border border-slate-200 object-contain"
            />
          </div>
        )
      case 'display_video':
        return (
          <div key={field.id} className="space-y-2">
            {props.label && <p className="text-sm font-bold text-slate-800">{props.label}</p>}
            <video src={props.src || props.videoUrl} controls className="w-full max-w-full rounded-lg border border-slate-200" />
          </div>
        )
      default:
        return (
          <p key={field.id} className="text-xs text-slate-500">
            عنصر عرض غير مدعوم: {field.type}
          </p>
        )
    }
  }

  const renderField = (field: any) => {
    const props = field.properties || {}
    const value = values[field.id] ?? ''
    const err = errors[field.id]
    const disabled = readOnly

    if (typeof field.type === 'string' && field.type.startsWith('display_')) {
      return (
        <div key={field.id} className="rounded-xl border border-slate-100 bg-slate-50/80 p-4">
          {renderDisplay(field)}
        </div>
      )
    }

    const label = (
      <label className="mb-1.5 block text-sm font-bold text-slate-800" htmlFor={`tf-${field.id}`}>
        {props.label ?? field.id}
        {props.required && <span className="mr-1 text-rose-600">*</span>}
      </label>
    )

    switch (field.type) {
      case 'short_text':
        return (
          <div key={field.id}>
            {label}
            <input
              id={`tf-${field.id}`}
              type="text"
              className={`${baseInput} ${err ? 'border-rose-500' : ''}`}
              value={value === null || value === undefined ? '' : String(value)}
              onChange={(e) => onChange(field.id, e.target.value)}
              placeholder={props.placeholder}
              disabled={disabled}
              maxLength={props.maxLength}
            />
            {err && <p className="mt-1 text-xs font-bold text-rose-600">{err}</p>}
          </div>
        )
      case 'long_text':
        return (
          <div key={field.id}>
            {label}
            <textarea
              id={`tf-${field.id}`}
              className={`${baseInput} min-h-[100px] resize-y ${err ? 'border-rose-500' : ''}`}
              value={value === null || value === undefined ? '' : String(value)}
              onChange={(e) => onChange(field.id, e.target.value)}
              placeholder={props.placeholder}
              disabled={disabled}
              maxLength={props.maxLength || 4000}
            />
            {err && <p className="mt-1 text-xs font-bold text-rose-600">{err}</p>}
          </div>
        )
      case 'email':
        return (
          <div key={field.id}>
            {label}
            <input
              id={`tf-${field.id}`}
              type="email"
              className={`${baseInput} ${err ? 'border-rose-500' : ''}`}
              value={value === null || value === undefined ? '' : String(value)}
              onChange={(e) => onChange(field.id, e.target.value)}
              disabled={disabled}
            />
            {err && <p className="mt-1 text-xs font-bold text-rose-600">{err}</p>}
          </div>
        )
      case 'number':
        return (
          <div key={field.id}>
            {label}
            <input
              id={`tf-${field.id}`}
              type="number"
              className={`${baseInput} ${err ? 'border-rose-500' : ''}`}
              value={
                value === '' || value === null || value === undefined
                  ? ''
                  : Number.isFinite(Number(value))
                    ? String(value)
                    : ''
              }
              onChange={(e) => onChange(field.id, e.target.value === '' ? '' : Number(e.target.value))}
              disabled={disabled}
              min={props.minValue}
              max={props.maxValue}
            />
            {err && <p className="mt-1 text-xs font-bold text-rose-600">{err}</p>}
          </div>
        )
      case 'date':
        return (
          <div key={field.id}>
            {label}
            <input
              id={`tf-${field.id}`}
              type="date"
              className={`${baseInput} ${err ? 'border-rose-500' : ''}`}
              value={value === null || value === undefined ? '' : String(value)}
              onChange={(e) => onChange(field.id, e.target.value)}
              disabled={disabled}
            />
            {err && <p className="mt-1 text-xs font-bold text-rose-600">{err}</p>}
          </div>
        )
      case 'dropdown':
        return (
          <div key={field.id}>
            {label}
            <select
              id={`tf-${field.id}`}
              className={`${baseInput} ${err ? 'border-rose-500' : ''}`}
              value={value === null || value === undefined ? '' : String(value)}
              onChange={(e) => onChange(field.id, e.target.value)}
              disabled={disabled}
            >
              <option value="">اختر...</option>
              {(props.options || []).map((opt: any) => (
                <option key={opt.id || opt.label} value={opt.label}>
                  {opt.label}
                </option>
              ))}
            </select>
            {err && <p className="mt-1 text-xs font-bold text-rose-600">{err}</p>}
          </div>
        )
      case 'radio_group':
        return (
          <div key={field.id}>
            {label}
            <div className="space-y-2">
              {(props.options || []).map((opt: any) => (
                <label key={opt.id || opt.label} className="flex items-center gap-2 text-sm text-slate-800">
                  <input
                    type="radio"
                    name={`tf-radio-${field.id}`}
                    checked={String(value) === String(opt.label)}
                    onChange={() => onChange(field.id, opt.label)}
                    disabled={disabled}
                    className="h-4 w-4 text-indigo-600"
                  />
                  {opt.label}
                </label>
              ))}
            </div>
            {err && <p className="mt-1 text-xs font-bold text-rose-600">{err}</p>}
          </div>
        )
      case 'checkbox': {
        const opts = props.options || []
        if (opts.length === 0) {
          return (
            <div key={field.id}>
              <label className="flex items-center gap-2 text-sm font-bold text-slate-800">
                <input
                  type="checkbox"
                  checked={Boolean(value)}
                  onChange={(e) => onChange(field.id, e.target.checked)}
                  disabled={disabled}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                {props.label}
              </label>
              {err && <p className="mt-1 text-xs font-bold text-rose-600">{err}</p>}
            </div>
          )
        }
        const arr = Array.isArray(value) ? (value as string[]) : []
        return (
          <div key={field.id}>
            {label}
            <div className="space-y-2">
              {opts.map((opt: any) => (
                <label key={opt.id || opt.label} className="flex items-center gap-2 text-sm text-slate-800">
                  <input
                    type="checkbox"
                    checked={arr.includes(opt.label)}
                    onChange={(e) => {
                      if (e.target.checked) onChange(field.id, [...arr, opt.label])
                      else onChange(field.id, arr.filter((x) => x !== opt.label))
                    }}
                    disabled={disabled}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  {opt.label}
                </label>
              ))}
            </div>
            {err && <p className="mt-1 text-xs font-bold text-rose-600">{err}</p>}
          </div>
        )
      }
      case 'linear_scale': {
        const min = props.minValue ?? 1
        const max = props.maxValue ?? 5
        const numVal = value === '' || value === null || value === undefined ? '' : Number(value)
        return (
          <div key={field.id}>
            {label}
            <div className="flex flex-wrap items-center gap-2">
              {Array.from({ length: max - min + 1 }, (_, i) => min + i).map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={disabled}
                  onClick={() => onChange(field.id, n)}
                  className={`min-w-[2.25rem] rounded-lg border px-2 py-1.5 text-sm font-bold ${
                    numVal === n ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-200 bg-white text-slate-800'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            {err && <p className="mt-1 text-xs font-bold text-rose-600">{err}</p>}
          </div>
        )
      }
      case 'file_upload':
      case 'signature':
      case 'location':
        return (
          <div key={field.id} className="rounded-lg border border-amber-100 bg-amber-50/80 p-3 text-xs font-medium text-amber-950">
            نوع الحقل «{field.type}» غير مفعّل في شاشة التفريغ بعد. استخدم الحقول النصية أو الاختيار من القائمة.
          </div>
        )
      default:
        return (
          <div key={field.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
            نوع الحقل «{String(field.type)}» غير معروف — يُعرض كقيمة نصية.
            <input
              className={`${baseInput} mt-2`}
              value={value === null || value === undefined ? '' : String(value)}
              onChange={(e) => onChange(field.id, e.target.value)}
              disabled={disabled}
            />
          </div>
        )
    }
  }

  return <div className="space-y-5">{fields.map(renderField)}</div>
}

export function parseTranscriptionFieldsFromSchema(schemaJson: string | null | undefined): any[] {
  if (!schemaJson) return []
  try {
    const o = JSON.parse(schemaJson) as { fields?: any[] }
    return Array.isArray(o.fields) ? o.fields : []
  } catch {
    return []
  }
}

export function validateTranscriptionFields(fields: any[], values: TranscriptionFieldValues): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const field of fields) {
    if (typeof field.type === 'string' && field.type.startsWith('display_')) continue
    const props = field.properties || {}
    if (!props.required) continue
    const v = values[field.id]
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)) {
      errors[field.id] = 'هذا الحقل مطلوب'
    }
  }
  return errors
}
