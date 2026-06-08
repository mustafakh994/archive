import type { InteractiveOcrWord } from './tesseract-interactive'
import { normalizeArabicForMatch, isPrimarilyArabicScript, arabicDigitsToWestern } from './arabic-text'

export type AutoFillField = {
  id: string
  label: string
  type: string
}

const PHONE_REGEX = /(?:\+?966)?0?5\d{8}|(?:\+?\d[\d\s\-]{6,}\d)/
const EMAIL_REGEX = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/
const DATE_REGEX = /\b(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})\b/
const ID_REGEX = /\b(\d{9,12})\b/

function wordCenter(w: InteractiveOcrWord) {
  return {
    cx: (w.bbox.x0 + w.bbox.x1) / 2,
    cy: (w.bbox.y0 + w.bbox.y1) / 2,
  }
}

function sameLine(a: InteractiveOcrWord, b: InteractiveOcrWord, tolerancePx: number): boolean {
  if (a.lineId === b.lineId && a.lineId > 0) return true
  const { cy: cyA } = wordCenter(a)
  const { cy: cyB } = wordCenter(b)
  const h = Math.max(a.bbox.y1 - a.bbox.y0, b.bbox.y1 - b.bbox.y0, 8)
  return Math.abs(cyA - cyB) <= h * 0.6 + tolerancePx
}

/** Words on the same line as `label`, positioned as the value (RTL: left of label, LTR: right). */
function valueWordsBesideLabel(
  label: InteractiveOcrWord,
  words: InteractiveOcrWord[],
  pageW: number
): InteractiveOcrWord[] {
  const { cx: lx, cy: ly } = wordCenter(label)
  const rtl = isPrimarilyArabicScript(label.text + words.map((w) => w.text).join(''))
  const lineWords = words.filter((w) => w.id !== label.id && sameLine(w, label, pageW * 0.01))

  const candidates = lineWords.filter((w) => {
    const { cx } = wordCenter(w)
    return rtl ? cx < lx - 4 : cx > lx + 4
  })

  candidates.sort((a, b) => {
    const ax = wordCenter(a).cx
    const bx = wordCenter(b).cx
    return rtl ? bx - ax : ax - bx
  })

  if (candidates.length) return candidates

  // Value may be on the line below
  const below = words.filter((w) => {
    if (w.id === label.id) return false
    const { cy } = wordCenter(w)
    return cy > ly + (label.bbox.y1 - label.bbox.y0) * 0.5 && cy < ly + pageW * 0.08
  })
  below.sort((a, b) => wordCenter(a).cx - wordCenter(b).cx)
  return below
}

function findLabelWord(words: InteractiveOcrWord[], field: AutoFillField): InteractiveOcrWord | null {
  const labelNorm = normalizeArabicForMatch(field.label)
  if (!labelNorm) return null
  let best: { w: InteractiveOcrWord; score: number } | null = null
  for (const w of words) {
    const wn = normalizeArabicForMatch(w.text)
    if (!wn) continue
    let score = 0
    if (wn === labelNorm) score = 10
    else if (wn.includes(labelNorm)) score = 6
    else if (labelNorm.includes(wn) && wn.length >= 3) score = 4
    if (score > 0 && (!best || score > best.score)) best = { w, score }
  }
  return best?.w ?? null
}

function joinWords(words: InteractiveOcrWord[]): string {
  if (!words.length) return ''
  const rtl = isPrimarilyArabicScript(words.map((w) => w.text).join(''))
  const sorted = [...words].sort((a, b) => {
    const ax = wordCenter(a).cx
    const bx = wordCenter(b).cx
    return rtl ? bx - ax : ax - bx
  })
  return sorted.map((w) => w.text).join(' ').replace(/\s+/g, ' ').trim()
}

/**
 * Auto-fill using word geometry: find label word on page, take neighbouring value words.
 */
export function buildAutoFillFromWords(
  pages: Array<{ width: number; height: number; words: InteractiveOcrWord[] }>,
  fields: AutoFillField[]
): Record<string, string> {
  const allWords = pages.flatMap((p) => p.words)
  const pageW = pages[0]?.width || 1
  const result: Record<string, string> = {}

  for (const field of fields) {
    const labelWord = findLabelWord(allWords, field)
    if (labelWord) {
      const valueWords = valueWordsBesideLabel(labelWord, allWords, pageW)
      const joined = joinWords(valueWords)
      if (joined) {
        result[field.id] = joined
        continue
      }
    }

    const flat = allWords.map((w) => w.text).join('\n')
    if (field.type === 'email') {
      const m = flat.match(EMAIL_REGEX)
      if (m) result[field.id] = m[0]
    } else if (field.type === 'date') {
      const m = flat.match(DATE_REGEX)
      if (m) result[field.id] = arabicDigitsToWestern(m[1])
    } else if (field.type === 'number' || /هاتف|جوال|موبايل|phone/i.test(field.label)) {
      const m = arabicDigitsToWestern(flat).match(PHONE_REGEX)
      if (m) result[field.id] = m[0].replace(/[\s-]/g, '')
    } else if (/هوي|سجل|رقم.*وطن|national|id\b/i.test(field.label)) {
      const m = arabicDigitsToWestern(flat).match(ID_REGEX)
      if (m) result[field.id] = m[1]
    }
  }
  return result
}

/** Split a selection into name vs phone suggestions for multi-field popup. */
export function splitSelectionForFields(
  text: string,
  fields: AutoFillField[]
): Array<{ fieldId: string; value: string; reason: string }> {
  const out: Array<{ fieldId: string; value: string; reason: string }> = []
  const western = arabicDigitsToWestern(text)

  const phoneMatch = western.match(PHONE_REGEX)
  if (phoneMatch) {
    const phoneField = fields.find((f) => /هاتف|جوال|موبايل|phone|tel/i.test(f.label) || f.type === 'number')
    if (phoneField) {
      out.push({ fieldId: phoneField.id, value: phoneMatch[0].replace(/[\s-]/g, ''), reason: 'رقم جوال' })
    }
    const namePart = text.replace(phoneMatch[0], '').replace(/[\d\s\-+]/g, ' ').replace(/\s+/g, ' ').trim()
    if (namePart.length >= 2) {
      const nameField = fields.find((f) => /اسم|name/i.test(f.label) && f.type !== 'number')
      if (nameField) out.push({ fieldId: nameField.id, value: namePart, reason: 'الاسم' })
    }
  }

  const emailMatch = text.match(EMAIL_REGEX)
  if (emailMatch) {
    const emailField = fields.find((f) => f.type === 'email' || /بريد|email/i.test(f.label))
    if (emailField) out.push({ fieldId: emailField.id, value: emailMatch[0], reason: 'بريد إلكتروني' })
  }

  return out
}
