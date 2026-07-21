import { randomUUID } from 'crypto'
import { scanServerCert } from './certScanner'
import { readCertFromGitHub, readCertOnlyFromGitHub } from './githubCertReader'
import { computeFingerprint } from './fingerprint'
import { getCurrentCert, insertCert, touchCert } from './db'
import { nextCheckDate, certStatus, daysLeft } from './scheduleCalc'
import { notify } from './notifier'
import { logger } from './logger'
import type { EndpointConfig, CertType, RawCertData } from './types'

export interface CheckResult {
  endpoint_id: string
  cert_type: CertType
  changed: boolean
  subject_cn: string
  valid_to: string
  days_left: number
  status: string
  error?: string
}

/**
 * Runs a full check cycle for one endpoint:
 *   1. Fetch the live cert (TLS for server, GitHub for client)
 *   2. Compute fingerprint
 *   3. Compare against stored fingerprint
 *   4. If changed → insert new row, notify, mark old as historical
 *   5. If unchanged → update last_scanned + next_check_at only
 *   6. Recalculate adaptive schedule in both cases
 */
export async function runCheck(
  endpoint: EndpointConfig,
  certType: CertType
): Promise<CheckResult> {
  let rawCert: RawCertData

  logger.log(
    `[runCheck] Starting ${certType} scan for endpoint=${endpoint.id} label=${endpoint.label}`
  )

  try {
    let clientAuth: { cert: string; key: string } | null = null
    let clientCertData: RawCertData | null = null

    if (endpoint.clientCertGithubPath) {
      logger.log(
        `[runCheck] Loading client cert from GitHub for endpoint=${endpoint.id} path=${endpoint.clientCertGithubPath}${endpoint.clientKeyGithubPath ? ` key=${endpoint.clientKeyGithubPath}` : ''}`
      )
      const githubCert = await readCertFromGitHub(endpoint.clientCertGithubPath, endpoint.clientKeyGithubPath, endpoint)
      clientCertData = githubCert
      clientAuth = { cert: githubCert.certPem, key: githubCert.keyPem }
    }

    if (certType === 'server') {
      if (endpoint.serverUrl) {
        // Scan server cert via TLS
        const result = await scanServerCert(endpoint.serverUrl, clientAuth ?? undefined)
        rawCert = result.cert
        rawCert.raw = result.raw
      } else if (endpoint.certMonitorGithubPath) {
        // Monitor server cert from GitHub (cert-only, no TLS)
        logger.log(
          `[runCheck] Loading server cert from GitHub for monitoring (cert only) for endpoint=${endpoint.id} path=${endpoint.certMonitorGithubPath}`
        )
        rawCert = await readCertOnlyFromGitHub(endpoint.certMonitorGithubPath, endpoint)
      } else {
        const errorMessage = 'No serverUrl or certMonitorGithubPath configured for server cert check'
        logger.error(`[runCheck] ${endpoint.id} server cert scan failed: ${errorMessage}`)
        return {
          endpoint_id: endpoint.id,
          cert_type: certType,
          changed: false,
          subject_cn: '',
          valid_to: '',
          days_left: 0,
          status: 'unknown',
          error: errorMessage,
        }
      }
    } else {
      // Client cert check — can use either certMonitorGithubPath (cert only) or clientCertGithubPath (cert + key)
      if (endpoint.certMonitorGithubPath) {
        logger.log(
          `[runCheck] Loading client cert from GitHub for monitoring (cert only) for endpoint=${endpoint.id} path=${endpoint.certMonitorGithubPath}`
        )
        rawCert = await readCertOnlyFromGitHub(endpoint.certMonitorGithubPath, endpoint)
      } else if (endpoint.clientCertGithubPath) {
        rawCert = clientCertData ?? await readCertFromGitHub(endpoint.clientCertGithubPath, undefined, endpoint)
      } else {
        const errorMessage = 'No certMonitorGithubPath or clientCertGithubPath configured for this endpoint'
        logger.error(`[runCheck] ${endpoint.id} client cert scan failed: ${errorMessage}`)
        return {
          endpoint_id: endpoint.id,
          cert_type: certType,
          changed: false,
          subject_cn: '',
          valid_to: '',
          days_left: 0,
          status: 'unknown',
          error: errorMessage,
        }
      }
    }
  } catch (err) {
    logger.error(`[runCheck] ${endpoint.id} (${certType}) scan failed:`, err)
    return {
      endpoint_id: endpoint.id,
      cert_type: certType,
      changed: false,
      subject_cn: '',
      valid_to: '',
      days_left: 0,
      status: 'error',
      error: (err as Error).message,
    }
  }

  const newFingerprint = computeFingerprint(rawCert.raw!)
  const nextCheck      = nextCheckDate(rawCert.valid_to).toISOString()
  const stored         = await getCurrentCert(endpoint.id, certType)
  const changed        = !stored || stored.fingerprint !== newFingerprint
  const dl             = daysLeft(rawCert.valid_to)
  const status         = certStatus(rawCert.valid_to)

  if (changed) {
    logger.log(`[runCheck] About to insert cert for ${endpoint.id} (${certType}):`, {
      subject_cn: rawCert.subject_cn,
      subject_o: rawCert.subject_o,
      issuer_cn: rawCert.issuer_cn,
      issuer_o: rawCert.issuer_o,
      serial_number: rawCert.serial_number,
    })

    await insertCert({
      id:            randomUUID(),
      endpoint_id:   endpoint.id,
      cert_type:     certType,
      subject_cn:    rawCert.subject_cn,
      subject_o:     rawCert.subject_o,
      issuer_cn:     rawCert.issuer_cn,
      issuer_o:      rawCert.issuer_o,
      serial_number: rawCert.serial_number,
      fingerprint:   newFingerprint,
      valid_from:    rawCert.valid_from,
      valid_to:      rawCert.valid_to,
      san:           rawCert.san,
      next_check_at: nextCheck,
      is_current:    true,
    })

    logger.log(
      `[runCheck] ${endpoint.id} (${certType}) cert updated changed=${changed} valid_to=${rawCert.valid_to}`
    )

    // Notify on renewal (not on first-ever scan when stored === null)
    if (stored) {
      await notify({
        event:       'cert.renewed',
        endpoint_id: endpoint.id,
        label:       endpoint.label,
        cert_type:   certType,
        subject_cn:  rawCert.subject_cn,
        valid_to:    rawCert.valid_to,
        days_left:   dl,
        detected_at: new Date().toISOString(),
      })
    }
  } else {
    // No change — just update timestamps
    await touchCert(endpoint.id, certType, nextCheck)
    logger.log(
      `[runCheck] ${endpoint.id} (${certType}) no change updated next_check_at=${nextCheck}`
    )
  }

  // Notify if cert is in critical window regardless of change
  if (status === 'critical' || status === 'expired') {
    await notify({
      event:       'cert.expiry_critical',
      endpoint_id: endpoint.id,
      label:       endpoint.label,
      cert_type:   certType,
      subject_cn:  rawCert.subject_cn,
      valid_to:    rawCert.valid_to,
      days_left:   dl,
      detected_at: new Date().toISOString(),
    })
  }

  logger.log(
    `[runCheck] Completed ${endpoint.id} (${certType}) status=${status} days_left=${dl} changed=${changed}`
  )

  return {
    endpoint_id: endpoint.id,
    cert_type:   certType,
    changed,
    subject_cn:  rawCert.subject_cn,
    valid_to:    rawCert.valid_to,
    days_left:   dl,
    status,
  }
}

/** Extracts cert type from filename using convention: "server" or "client" in the name */
function getCertTypeFromFilename(filePath: string): CertType {
  const filename = filePath.split('/').pop() || ''
  if (filename.includes('server')) return 'server'
  if (filename.includes('client')) return 'client'
  return 'client' // default fallback
}

/** Runs checks for all cert types on one endpoint */
export async function runAllChecksForEndpoint(
  endpoint: EndpointConfig
): Promise<CheckResult[]> {
  const results: CheckResult[] = []

  // Server cert check: if serverUrl is configured
  if (endpoint.serverUrl) {
    results.push(await runCheck(endpoint, 'server'))
  }

  // Certificate monitoring from GitHub: auto-detect type from filename or use explicit monitoredCertType
  if (endpoint.clientCertGithubPath || endpoint.certMonitorGithubPath) {
    let certType: CertType = 'client' // default

    // Use explicit monitoredCertType if provided
    if (endpoint.monitoredCertType) {
      certType = endpoint.monitoredCertType
    } else if (endpoint.certMonitorGithubPath) {
      // Auto-detect from filename
      certType = getCertTypeFromFilename(endpoint.certMonitorGithubPath)
    } else if (endpoint.clientCertGithubPath) {
      // Auto-detect from clientCertGithubPath if certMonitorGithubPath not set
      certType = getCertTypeFromFilename(endpoint.clientCertGithubPath)
    }

    results.push(await runCheck(endpoint, certType))
  }

  return results
}