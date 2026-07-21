import { NextResponse } from 'next/server'
import { runAllChecksForEndpoint, type CheckResult } from '@/lib/runCheck'
import { endpoints } from '@/lib/endpoints'
import { logger } from '@/lib/logger'

type ScanError = { error: string; changed: false; endpoint_id?: string }
type ScanItem  = CheckResult | ScanError

export async function POST(req: Request) {
  let endpointId: string | undefined

  try {
    const body = await req.json().catch(() => ({}))
    endpointId = body?.endpoint_id
  } catch {
    // no body — scan all
  }

  const allEndpoints = endpoints
  const targets = endpointId
    ? allEndpoints.filter((e) => e.id === endpointId)
    : allEndpoints

  logger.log(
    `[scan] Starting scan ${endpointId ? `endpoint_id=${endpointId}` : 'all endpoints'} targets=${targets.length}`
  )

  if (endpointId && targets.length === 0) {
    logger.error(`[scan] Unknown endpoint_id: ${endpointId}`)
    return NextResponse.json(
      { error: `Unknown endpoint_id: ${endpointId}` },
      { status: 404 }
    )
  }

  try {
    const settled = await Promise.allSettled(
      targets.map((e) => runAllChecksForEndpoint(e))
    )

    const results: ScanItem[] = []
    settled.forEach((r, i) => {
      if (r.status === 'fulfilled') {
        results.push(...(r.value as CheckResult[]))
      } else {
        results.push({
          error:       (r.reason as Error)?.message ?? 'Unknown error',
          changed:     false,
          endpoint_id: targets[i]?.id,
        } as ScanError)
      }
    })

    const changed = results.filter((r) => r.changed).length
    const errors  = results.filter((r): r is ScanError => 'error' in r).length

    logger.log(
      `[scan] Completed scan: scanned=${results.length - errors} changed=${changed} errors=${errors}`
    )

    return NextResponse.json({
      scanned: results.length - errors,
      changed,
      errors,
      results,
    })
  } catch (err) {
    logger.error('[POST /api/scan] unexpected failure:', err)
    return NextResponse.json({ error: 'Scan failed unexpectedly' }, { status: 500 })
  }
}
