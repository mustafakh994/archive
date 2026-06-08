'use client'

/**
 * Lightweight per-form template store, kept in localStorage.
 *
 * A template remembers, for a given form definition, which words on the
 * document (identified by relative bounding box) were last mapped to which
 * field. When the user opens another document with a similar layout, we
 * propose those mappings automatically.
 */

const STORAGE_KEY = 'ocr-interactive-templates-v1'

export type TemplateSlot = {
  fieldId: string
  /** Relative bbox in [0..1] coordinates so it survives resolution changes. */
  bbox: { x: number; y: number; w: number; h: number }
  text: string
}

export type Template = {
  formId: string
  updatedAt: number
  slots: TemplateSlot[]
}

type Store = Record<string, Template>

function readStore(): Store {
  if (typeof localStorage === 'undefined') return {}
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    return JSON.parse(raw) as Store
  } catch {
    return {}
  }
}

function writeStore(store: Store): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
  } catch {
    // ignore quota errors
  }
}

export function loadTemplate(formId: string): Template | null {
  if (!formId) return null
  const store = readStore()
  return store[formId] ?? null
}

export function saveTemplate(template: Template): void {
  if (!template.formId) return
  const store = readStore()
  store[template.formId] = { ...template, updatedAt: Date.now() }
  writeStore(store)
}

export function clearTemplate(formId: string): void {
  if (!formId) return
  const store = readStore()
  delete store[formId]
  writeStore(store)
}
