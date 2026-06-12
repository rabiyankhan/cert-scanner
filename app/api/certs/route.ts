import { NextResponse } from 'next/server'
import { listCurrentCerts } from '@/lib/db'
import { certStatus, daysLeft } from '@/lib/scheduleCalc'
import { formatFingerprint } from '@/lib/fingerprint'
import endpoints from '@/config/endpoints.json'
import type { EndpointConfig, CertRecordWithMeta } from '@/lib/types'

const endpointMap = new Map(
  (endpoints as EndpointConfig[]).map((e) => [e.id, e.label])
)

export async function GET() {
  try {
    const records = await listCurrentCerts()

    const enriched: CertRecordWithMeta[] = records.map((r) => ({
      ...r,
      label:       endpointMap.get(r.endpoint_id) ?? r.endpoint_id,
      days_left:   daysLeft(r.valid_to),
      status:      certStatus(r.valid_to),
      fingerprint: formatFingerprint(r.fingerprint),
      san:         typeof r.san === 'string' ? JSON.parse(r.san) : r.san,
    }))

    // Sort: critical/expired first, then warning, then valid
    const order = { expired: 0, critical: 1, warning: 2, valid: 3 }
    enriched.sort((a, b) => order[a.status] - order[b.status])

    return NextResponse.json({ certs: enriched, total: enriched.length })
  } catch (err) {
    console.error('[GET /api/certs]', err)
    return NextResponse.json(
      { error: 'Failed to fetch certificate records' },
      { status: 500 }
    )
  }
}
