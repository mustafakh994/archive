/**
 * Arabic-aware text helpers used by interactive OCR mapping and auto-fill.
 *
 * These functions stay pure (no DOM / no I/O) so they can be reused in workers,
 * server-side, and tests.
 */

const ARABIC_DIACRITICS = /[\u064B-\u065F\u0670]/g
const TATWEEL = /\u0640/g

const ARABIC_DIGITS_MAP: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
}

/** Convert Arabic / Persian-Indic digits to ASCII. */
export function arabicDigitsToWestern(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (d) => ARABIC_DIGITS_MAP[d] ?? d)
}

/**
 * Normalise Arabic text for *matching* (NOT for display):
 *  - strip diacritics & tatweel
 *  - unify alef / yaa / taa-marbouta
 *  - convert Arabic-Indic digits to ASCII
 *  - lowercase Latin
 *  - collapse whitespace and punctuation
 */
export function normalizeArabicForMatch(input: string): string {
  if (!input) return ''
  let s = input.normalize('NFKD')
  s = s.replace(ARABIC_DIACRITICS, '')
  s = s.replace(TATWEEL, '')
  s = s.replace(/[إأآٱ]/g, 'ا')
  s = s.replace(/ى/g, 'ي')
  s = s.replace(/ؤ/g, 'و')
  s = s.replace(/ئ/g, 'ي')
  s = s.replace(/ة/g, 'ه')
  s = arabicDigitsToWestern(s)
  s = s.toLowerCase()
  s = s.replace(/[^A-Za-z0-9\u0600-\u06FF\s]/g, ' ')
  s = s.replace(/\s+/g, ' ').trim()
  return s
}

/** Lighter display-side cleanup that preserves the original script. */
export function cleanArabicForDisplay(input: string): string {
  if (!input) return ''
  return input
    .normalize('NFKC')
    .replace(TATWEEL, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Detect if a chunk of text is predominantly Arabic script. */
export function isPrimarilyArabicScript(text: string): boolean {
  const arabic = (text.match(/[\u0600-\u06FF]/g) || []).length
  const latin = (text.match(/[A-Za-z]/g) || []).length
  return arabic > 0 && arabic >= latin
}

/** Smart numeric extraction (Arabic-Indic aware). */
export function extractNumber(value: string): number | null {
  const western = arabicDigitsToWestern(value).replace(/[^\d.-]/g, '')
  if (!western) return null
  const n = Number(western)
  return Number.isFinite(n) ? n : null
}
