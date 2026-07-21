import { NextResponse } from 'next/server'
import { getCertHistory } from '@/lib/db'
import { daysLeft, certStatus } from '@/lib/scheduleCalc'
import { formatFingerprint } from '@/lib/fingerprint'
import { logger } from '@/lib/logger'

interface RouteParams {
  params: Promise<{ id: string }>
}

export async function GET(_req: Request, { params }: RouteParams) {
  const { id: endpointId } = await params

  if (!endpointId) {
    return NextResponse.json({ error: 'endpoint id is required' }, { status: 400 })
  }

  try {
    const history = await getCertHistory(endpointId)

    const enriched = history.map((r) => ({
      ...r,
      days_left:   daysLeft(r.valid_to),
      status:      certStatus(r.valid_to),
      fingerprint: formatFingerprint(r.fingerprint),
      san:         typeof r.san === 'string' ? JSON.parse(r.san) : r.san,
    }))

    return NextResponse.json({ endpoint_id: endpointId, history: enriched })
  } catch (err) {
    logger.error(`[GET /api/certs/${endpointId}/history]`, err)
    return NextResponse.json(
      { error: 'Failed to fetch cert history' },
      { status: 500 }
    )
  }
}
