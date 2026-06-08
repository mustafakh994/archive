import { NextRequest, NextResponse } from 'next/server'
import { authenticateAttachmentJobRequest } from '@/lib/server/attachment-pdf-auth'

function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'
  return configured.endsWith('/api') ? configured : `${configured}/api`
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ batchJobId: string }> }
) {
  const auth = await authenticateAttachmentJobRequest(request)
  if (!auth) {
    return NextResponse.json(
      {
        success: false,
        message: 'Unauthorized',
        data: null,
      },
      { status: 401 }
    )
  }

  const { batchJobId } = await params
  const apiBase = getApiBaseUrl()
  const upstream = await fetch(`${apiBase}/Files/ocr/batch/${encodeURIComponent(batchJobId)}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${auth.token}`,
      Accept: 'application/json',
    },
    cache: 'no-store',
  })

  const body = await upstream.text()
  return new NextResponse(body, {
    status: upstream.status,
    headers: {
      'Content-Type': upstream.headers.get('Content-Type') || 'application/json',
    },
  })
}
