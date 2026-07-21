import cron from 'node-cron'
import { getDueEndpoints, advanceCheckToNow } from './db'
import { runCheck } from './runCheck'
import { endpoints } from './endpoints'
import { logger } from './logger'
import type { EndpointConfig, CertType } from './types'

const endpointMap = new Map<string, EndpointConfig>(
  endpoints.map((e) => [e.id, e])
)

let schedulerStarted = false

/**
 * Starts two cron jobs:
 *
 * 1. Poll job — runs every 15 minutes.
 *    Queries DB for endpoints where next_check_at <= now and runs
 *    runCheck() for each. The adaptive schedule in next_check_at
 *    controls actual frequency — most checks are no-ops.
 *
 * 2. CT log watcher — runs once daily at 06:00.
 *    Checks crt.sh for new cert issuances per domain.
 *    If a new serial is found, advances next_check_at to now so
 *    the poll job picks it up on its next sweep.
 */
export function startScheduler(): void {
  if (schedulerStarted) return
  schedulerStarted = true

  // ── Poll job: every 15 minutes ─────────────────────────────────────────────
  cron.schedule('*/15 * * * *', async () => {
    try {
      const due = await getDueEndpoints()
      if (due.length === 0) return

      logger.log(`[scheduler] ${due.length} endpoint(s) due for check`)

      await Promise.allSettled(
        due.map(({ endpoint_id, cert_type }) => {
          const endpoint = endpointMap.get(endpoint_id)
          if (!endpoint) {
            logger.warn(`[scheduler] Unknown endpoint_id: ${endpoint_id}`)
            return Promise.resolve()
          }
          return runCheck(endpoint, cert_type as CertType).then((result) => {
            const tag = `[${endpoint.label} / ${cert_type}]`
            if (result.error) {
              logger.error(`${tag} Check failed: ${result.error}`)
            } else if (result.changed) {
              logger.log(`${tag} Cert renewed — new expiry: ${result.valid_to}`)
            } else {
              logger.log(`${tag} No change. Next check: ${result.days_left}d left`)
            }
          })
        })
      )
    } catch (err) {
      logger.error('[scheduler] Poll job error:', err)
    }
  })

  // ── CT log watcher: daily at 06:00 ─────────────────────────────────────────
  cron.schedule('0 6 * * *', async () => {
    logger.log('[ct-watcher] Running daily CT log check')
    await Promise.allSettled(
      endpoints
        .filter((e) => e.serverUrl)
        .map((e) => checkCtLogs(e))
    )
  })

  logger.log('[scheduler] Started — poll every 15 min, CT log check daily at 06:00')
}

/**
 * Queries crt.sh for the latest cert issued for the endpoint's domain.
 * If the serial number differs from what is currently stored, advances
 * next_check_at to now — the poll job does the actual TLS fetch.
 */
async function checkCtLogs(endpoint: EndpointConfig): Promise<void> {
  try {
    if (!endpoint.serverUrl) return

    const hostname  = new URL(endpoint.serverUrl).hostname
    const url       = `https://crt.sh/?q=${encodeURIComponent(hostname)}&output=json`
    const response  = await fetch(url, { signal: AbortSignal.timeout(15_000) })

    if (!response.ok) return

    type CtEntry = { serial_number: string; not_before: string }
    const entries = (await response.json()) as CtEntry[]
    if (!entries?.length) return

    // Most recently issued cert
    const latest = entries.sort(
      (a, b) => new Date(b.not_before).getTime() - new Date(a.not_before).getTime()
    )[0]

    const { rows } = await import('./db').then(async (db) => {
      const pool = db.getPool()
      return pool.query(
        `SELECT serial_number FROM cert_records
         WHERE endpoint_id = $1 AND cert_type = 'server' AND is_current = TRUE
         LIMIT 1`,
        [endpoint.id]
      )
    })

    const storedSerial = rows[0]?.serial_number ?? null

    if (storedSerial && latest.serial_number !== storedSerial) {
      logger.log(
        `[ct-watcher] New serial detected for ${hostname} — advancing check to now`
      )
      await advanceCheckToNow(endpoint.id)
    }
  } catch (err) {
    logger.error(`[ct-watcher] Error checking ${endpoint.serverUrl}:`, err)
  }
}
