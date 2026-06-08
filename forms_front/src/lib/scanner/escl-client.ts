/**
 * eSCL / AirScan client (IPP Everywhere).
 * Works with many network scanners: Epson, Canon, Fujitsu fi-*, Brother, HP, etc.
 * Requests go through /api/scanner/escl proxy to avoid browser CORS limits.
 */

export type EsclCapabilities = {
  makeAndModel?: string
  manufacturer?: string
  serialNumber?: string
  platen?: boolean
  adf?: boolean
  colorModes: string[]
  documentFormats: string[]
  resolutions: number[]
}

export type EsclScanOptions = {
  host: string
  inputSource?: 'Platen' | 'Feeder'
  colorMode?: 'RGB24' | 'Grayscale8' | 'BlackAndWhite1'
  resolution?: number
  documentFormat?: 'image/jpeg' | 'application/pdf'
}

function normalizeScannerOrigin(host: string): string {
  let input = host.trim()
  if (!input) throw new Error('أدخل عنوان IP أو hostname للماسح.')
  if (!/^https?:\/\//i.test(input)) input = `http://${input}`
  const url = new URL(input)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('البروتوكول غير مدعوم.')
  }
  return url.origin
}

function buildProxyUrl(host: string, path: string): string {
  const params = new URLSearchParams({ host, path })
  return `/api/scanner/escl?${params.toString()}`
}

/**
 * Prefer direct browser → scanner (same LAN). Falls back to server proxy only if direct fails.
 * Scanners on the user's local network (192.168.x.x) are NOT reachable from the cloud server.
 */
async function esclFetch(
  host: string,
  path: string,
  init?: { method?: string; body?: string; headers?: Record<string, string> }
): Promise<Response> {
  const origin = normalizeScannerOrigin(host)
  const directUrl = `${origin}${path}`
  const headers: Record<string, string> = {
    Accept: 'application/json, application/xml, text/xml, image/*, application/pdf, */*',
    ...(init?.body ? { 'Content-Type': 'application/xml' } : {}),
    ...init?.headers,
  }

  try {
    const direct = await fetch(directUrl, {
      method: init?.method || 'GET',
      headers,
      body: init?.body,
      cache: 'no-store',
      mode: 'cors',
    })
    if (direct.ok || direct.status === 201 || direct.status === 404) {
      return direct
    }
  } catch {
    // CORS or unreachable — try proxy (e.g. scanner on same network as server)
  }

  const proxyUrl = buildProxyUrl(host, path)
  return fetch(proxyUrl, {
    method: init?.method || 'GET',
    headers,
    body: init?.body,
    cache: 'no-store',
  })
}

function textFromXml(xml: string, tag: string): string | undefined {
  const re = new RegExp(`<(?:[\\w-]+:)?${tag}[^>]*>([^<]*)</(?:[\\w-]+:)?${tag}>`, 'i')
  const m = xml.match(re)
  return m?.[1]?.trim() || undefined
}

function allFromXml(xml: string, tag: string): string[] {
  const re = new RegExp(`<(?:[\\w-]+:)?${tag}[^>]*>([^<]*)</(?:[\\w-]+:)?${tag}>`, 'gi')
  const out: string[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(xml)) !== null) {
    if (m[1]) out.push(m[1].trim())
  }
  return out
}

export function parseEsclCapabilitiesXml(xml: string): EsclCapabilities {
  const makeAndModel = textFromXml(xml, 'MakeAndModel') || textFromXml(xml, 'ScannerName')
  const manufacturer = textFromXml(xml, 'Manufacturer')
  const serialNumber = textFromXml(xml, 'SerialNumber')

  const settingProfiles = xml.match(/<(?:[\w-]+:)?SettingProfile[\s\S]*?<\/(?:[\w-]+:)?SettingProfile>/gi) || []
  let platen = false
  let adf = false
  const colorModes = new Set<string>()
  const documentFormats = new Set<string>()
  const resolutions = new Set<number>()

  if (!settingProfiles.length) {
    platen = true
    colorModes.add('RGB24')
    documentFormats.add('image/jpeg')
    resolutions.add(300)
  }

  for (const profile of settingProfiles) {
    const source = textFromXml(profile, 'InputSource')?.toLowerCase() || ''
    if (source.includes('platen')) platen = true
    if (source.includes('feeder') || source.includes('adf')) adf = true
    for (const cm of allFromXml(profile, 'ColorMode')) colorModes.add(cm)
    for (const df of allFromXml(profile, 'DocumentFormat')) documentFormats.add(df)
    const xRes = Number(textFromXml(profile, 'XResolution'))
    const yRes = Number(textFromXml(profile, 'YResolution'))
    if (Number.isFinite(xRes)) resolutions.add(xRes)
    if (Number.isFinite(yRes)) resolutions.add(yRes)
  }

  if (!platen && !adf) platen = true

  return {
    makeAndModel,
    manufacturer,
    serialNumber,
    platen,
    adf,
    colorModes: Array.from(colorModes),
    documentFormats: Array.from(documentFormats),
    resolutions: Array.from(resolutions).sort((a, b) => a - b),
  }
}

export async function fetchEsclCapabilities(host: string): Promise<EsclCapabilities> {
  const res = await esclFetch(host, '/eSCL/ScannerCapabilities')
  if (!res.ok) {
    const err = await res.json().catch(() => ({})) as { message?: string }
    throw new Error(err.message || `تعذر الاتصال بالماسح (${res.status})`)
  }
  const xml = await res.text()
  return parseEsclCapabilitiesXml(xml)
}

function buildScanSettingsXml(options: EsclScanOptions): string {
  const resolution = options.resolution || 300
  const colorMode = options.colorMode || 'RGB24'
  const documentFormat = options.documentFormat || 'image/jpeg'
  const inputSource = options.inputSource || 'Platen'

  return `<?xml version="1.0" encoding="UTF-8"?>
<scan:ScanSettings xmlns:scan="http://schemas.hp.com/imaging/escl/2011/05/03" xmlns:pwg="http://www.pwg.org/schemas/2010/12/sm">
  <pwg:Version>2.0</pwg:Version>
  <scan:Intent>Document</scan:Intent>
  <pwg:ScanRegions>
    <pwg:ScanRegion>
      <pwg:ContentRegionUnits>escl:ThreeHundredthsOfInches</pwg:ContentRegionUnits>
      <pwg:Height>3300</pwg:Height>
      <pwg:Width>2550</pwg:Width>
      <pwg:XOffset>0</pwg:XOffset>
      <pwg:YOffset>0</pwg:YOffset>
    </pwg:ScanRegion>
  </pwg:ScanRegions>
  <pwg:InputSource>${inputSource}</pwg:InputSource>
  <scan:ColorMode>${colorMode}</scan:ColorMode>
  <scan:DocumentFormat>${documentFormat}</scan:DocumentFormat>
  <scan:XResolution>${resolution}</scan:XResolution>
  <scan:YResolution>${resolution}</scan:YResolution>
</scan:ScanSettings>`
}

function parseJobLocation(headerValue: string | null, host: string): string {
  if (!headerValue) throw new Error('لم يُرجع الماسح معرّف مهمة المسح.')
  const trimmed = headerValue.trim()
  if (trimmed.startsWith('http')) {
    try {
      const u = new URL(trimmed)
      return u.pathname + u.search
    } catch {
      return trimmed
    }
  }
  if (trimmed.startsWith('/')) return trimmed
  return `/eSCL/ScanJobs/${encodeURIComponent(trimmed)}`
}

async function waitForJobComplete(host: string, jobPath: string, maxWaitMs = 120_000): Promise<void> {
  const started = Date.now()
  while (Date.now() - started < maxWaitMs) {
    const res = await esclFetch(host, jobPath)
    if (!res.ok) {
      const err = await res.json().catch(() => ({})) as { message?: string }
      throw new Error(err.message || 'فشل متابعة مهمة المسح.')
    }
    const xml = await res.text()
    const state = textFromXml(xml, 'JobState')?.toLowerCase() || ''
    if (state.includes('completed')) return
    if (state.includes('canceled') || state.includes('cancelled')) {
      throw new Error('أُلغيت مهمة المسح من الماسح.')
    }
    if (state.includes('aborted') || state.includes('failed')) {
      throw new Error('فشلت مهمة المسح على الماسح.')
    }
    await new Promise((r) => setTimeout(r, 800))
  }
  throw new Error('انتهت مهلة انتظار المسح. تأكد من وضع الورقة في الماسح.')
}

export async function scanFromEscl(
  options: EsclScanOptions,
  onProgress?: (message: string) => void
): Promise<Blob> {
  const host = options.host
  onProgress?.('جاري إنشاء مهمة المسح...')
  const createRes = await esclFetch(host, '/eSCL/ScanJobs', {
    method: 'POST',
    body: buildScanSettingsXml(options),
  })

  if (!createRes.ok) {
    const err = await createRes.json().catch(() => ({})) as { message?: string }
    throw new Error(err.message || `فشل بدء المسح (${createRes.status})`)
  }

  const jobPath = parseJobLocation(createRes.headers.get('Location'), host)
  onProgress?.('جاري المسح من الجهاز...')
  await waitForJobComplete(host, jobPath)

  onProgress?.('جاري تحميل الصورة...')
  const docRes = await esclFetch(host, `${jobPath}/NextDocument`)
  if (!docRes.ok) {
    const err = await docRes.json().catch(() => ({})) as { message?: string }
    throw new Error(err.message || 'فشل جلب المستند الممسوح.')
  }

  const blob = await docRes.blob()
  if (!blob.size) throw new Error('الماسح أرجع ملفاً فارغاً.')
  return blob
}

export function blobToScanFile(blob: Blob, prefix = 'scan'): File {
  const type = blob.type || 'image/jpeg'
  const ext = type.includes('pdf') ? 'pdf' : type.includes('png') ? 'png' : 'jpg'
  return new File([blob], `${prefix}-${Date.now()}.${ext}`, { type })
}

const STORAGE_KEY = 'archive_scanner_escl_host'

export function loadSavedScannerHost(): string {
  if (typeof window === 'undefined') return ''
  try {
    return localStorage.getItem(STORAGE_KEY) || ''
  } catch {
    return ''
  }
}

export function saveScannerHost(host: string): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, host.trim())
  } catch {
    // ignore
  }
}
