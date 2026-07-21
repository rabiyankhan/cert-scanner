import { NextResponse } from 'next/server'
import { listCurrentCerts } from '@/lib/db'
import { certStatus, daysLeft } from '@/lib/scheduleCalc'
import { formatFingerprint } from '@/lib/fingerprint'
import { endpoints } from '@/lib/endpoints'
import { logger } from '@/lib/logger'
import type { CertRecordWithMeta } from '@/lib/types'

const endpointMap = new Map(endpoints.map((e) => [e.id, e]))

export async function GET() {
  try {
    const records = await listCurrentCerts()

    const enriched: CertRecordWithMeta[] = records.map((r) => {
      const endpoint = endpointMap.get(r.endpoint_id)
      return {
        ...r,
        label:       endpoint?.label ?? r.endpoint_id,
        repo:        endpoint?.repo ?? 'Unassigned repo',
        environment: endpoint?.environment ?? 'unknown',
        days_left:   daysLeft(r.valid_to),
        status:      certStatus(r.valid_to),
        fingerprint: formatFingerprint(r.fingerprint),
        san:         typeof r.san === 'string' ? JSON.parse(r.san) : r.san,
      }
    })

    // Sort: critical/expired first, then warning, then valid
    const order = { expired: 0, critical: 1, warning: 2, valid: 3 }
    enriched.sort((a, b) => order[a.status] - order[b.status])

    return NextResponse.json({ certs: enriched, total: enriched.length })
  } catch (err) {
    logger.error('[GET /api/certs]', err)
    return NextResponse.json(
      { error: 'Failed to fetch certificate records' },
      { status: 500 }
    )
  }
}
