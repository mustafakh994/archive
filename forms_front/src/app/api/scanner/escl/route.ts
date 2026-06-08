import { NextRequest, NextResponse } from 'next/server'

const ALLOWED_PATH_PREFIX = '/eSCL'

function normalizeScannerOrigin(rawHost: string): string {
  let input = rawHost.trim()
  if (!input) throw new Error('أدخل عنوان IP أو hostname للماسح.')

  if (!/^https?:\/\//i.test(input)) {
    input = `http://${input}`
  }

  const url = new URL(input)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('البروتوكول غير مدعوم. استخدم http أو https فقط.')
  }

  const host = url.hostname.toLowerCase()
  const blocked = ['localhost', '127.0.0.1', '0.0.0.0', '::1', 'metadata.google.internal']
  if (blocked.includes(host)) {
    throw new Error('عنوان الماسح غير مسموح.')
  }

  return url.origin
}

function normalizeEsclPath(path: string): string {
  const trimmed = (path || '/eSCL/ScannerCapabilities').trim()
  if (!trimmed.startsWith(ALLOWED_PATH_PREFIX)) {
    throw new Error('مسار eSCL غير صالح.')
  }
  return trimmed
}

export async function GET(request: NextRequest) {
  return handleProxy(request)
}

export async function POST(request: NextRequest) {
  return handleProxy(request)
}

async function handleProxy(request: NextRequest): Promise<NextResponse> {
  try {
    const hostParam = request.nextUrl.searchParams.get('host') || ''
    const pathParam = request.nextUrl.searchParams.get('path') || '/eSCL/ScannerCapabilities'

    const origin = normalizeScannerOrigin(hostParam)
    const path = normalizeEsclPath(pathParam)
    const targetUrl = `${origin}${path}`

    const method = request.method.toUpperCase()
    const headers: Record<string, string> = {
      Accept: request.headers.get('accept') || '*/*',
    }

    let body: string | undefined
    if (method === 'POST') {
      body = await request.text()
      headers['Content-Type'] = request.headers.get('content-type') || 'application/xml'
    }

    const upstream = await fetch(targetUrl, {
      method,
      headers,
      body,
      cache: 'no-store',
      signal: AbortSignal.timeout(120_000),
    })

    const responseHeaders = new Headers()
    const contentType = upstream.headers.get('content-type')
    if (contentType) responseHeaders.set('Content-Type', contentType)

    const location = upstream.headers.get('location')
    if (location) {
      // Rewrite absolute location to relative path for client polling via proxy.
      try {
        const locUrl = new URL(location, origin)
        responseHeaders.set('Location', locUrl.pathname + locUrl.search)
      } catch {
        responseHeaders.set('Location', location)
      }
    }

    const buffer = await upstream.arrayBuffer()
    return new NextResponse(buffer, {
      status: upstream.status,
      headers: responseHeaders,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'فشل الاتصال بالماسح.'
    return NextResponse.json({ success: false, message }, { status: 502 })
  }
}
