import * as tls from 'tls'
import type { RawCertData } from './types'
import { logger } from './logger'

export interface ScanResult {
  cert: RawCertData
  raw: Buffer
}

export interface ClientAuthOptions {
  cert: string | Buffer
  key: string | Buffer
}

/**
 * Opens a TLS connection and extracts the server certificate.
 * If client auth details are provided, they are passed into tls.connect.
 * If the server closes the connection before completing the handshake
 * (strict mTLS enforcement), the cert is still captured from the
 * partial handshake and returned.
 */
export async function scanServerCert(
  serverUrl: string,
  clientAuth?: ClientAuthOptions
): Promise<ScanResult> {
  const url = new URL(serverUrl)
  const host = url.hostname
  const port = parseInt(url.port || '443', 10)

  const authMode = clientAuth ? 'with client cert' : 'without client cert'
  logger.log(`[certScanner] Connecting to ${host}:${port} ${authMode}`)

  return new Promise((resolve, reject) => {
    const socket = tls.connect(
      {
        host,
        port,
        servername: host,         // SNI
        rejectUnauthorized: false, // we want the cert even if untrusted
        timeout: 10_000,
        cert: clientAuth?.cert,
        key: clientAuth?.key,
      },
      () => {
        const peerCert = socket.getPeerCertificate(true)
        socket.destroy()

        if (!peerCert || !peerCert.subject) {
          return reject(new Error(`No certificate returned from ${host}:${port}`))
        }

        logger.log(
          `[certScanner] Connected to ${host}:${port} peer_cn=${peerCert.subject?.CN ?? 'unknown'}`
        )
        resolve({ cert: normaliseTlsCert(peerCert), raw: peerCert.raw })
      }
    )

    socket.on('error', (err: NodeJS.ErrnoException) => {
      logger.error(`[certScanner] TLS error to ${host}:${port}:`, err)
      // ECONNRESET can happen on strict mTLS — try to salvage cert first
      try {
        const peerCert = socket.getPeerCertificate(true)
        if (peerCert?.subject) {
          socket.destroy()
          logger.log(
            `[certScanner] Salvaged peer cert after error from ${host}:${port} peer_cn=${peerCert.subject?.CN ?? 'unknown'}`
          )
          return resolve({ cert: normaliseTlsCert(peerCert), raw: peerCert.raw })
        }
      } catch {
        // fall through to reject
      }
      reject(new Error(`TLS connection to ${host}:${port} failed: ${err.message}`))
    })

    socket.setTimeout(10_000, () => {
      logger.error(`[certScanner] TLS timeout to ${host}:${port}`)
      socket.destroy()
      reject(new Error(`TLS connection to ${host}:${port} timed out`))
    })
  })
}

function normaliseTlsCert(cert: tls.DetailedPeerCertificate): RawCertData {
  const san: string[] = []
  if (cert.subjectaltname) {
    cert.subjectaltname.split(', ').forEach((entry) => {
      const value = entry.replace(/^DNS:|^IP Address:/, '').trim()
      if (value) san.push(value)
    })
  }

  const str = (v: string | string[] | undefined): string =>
    Array.isArray(v) ? v[0] ?? '' : v ?? ''
  const strOrNull = (v: string | string[] | undefined): string | null =>
    Array.isArray(v) ? v[0] ?? null : v ?? null

  return {
    subject_cn:    str(cert.subject?.CN),
    subject_o:     strOrNull(cert.subject?.O),
    issuer_cn:     str(cert.issuer?.CN),
    issuer_o:      strOrNull(cert.issuer?.O),
    serial_number: cert.serialNumber  ?? '',
    valid_from:    new Date(cert.valid_from).toISOString(),
    valid_to:      new Date(cert.valid_to).toISOString(),
    san,
    raw:           cert.raw,
  }
}
