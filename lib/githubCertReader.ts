import * as forge from 'node-forge'
import type { RawCertData, EndpointConfig } from './types'
import { logger } from './logger'

interface GitHubContentsResponse {
  content: string       // base64-encoded file content
  encoding: string
  sha: string
  name: string
}

function buildBranchCandidates(endpoint?: EndpointConfig): string[] {
  const requested = endpoint?.branch || process.env.GITHUB_BRANCH || 'main'
  const candidates = [requested, 'develop', 'main']
  return [...new Set(candidates.filter(Boolean))]
}

export interface ClientCertData extends RawCertData {
  certPem: string
  keyPem: string
}

/**
 * Helper: Fetches raw file content from GitHub repository
 * @param filePath - Path within the repo
 * @returns Base64-decoded file content
 */
async function fetchFileFromGitHub(filePath: string, endpoint?: EndpointConfig): Promise<string> {
  const token  = process.env.GITHUB_TOKEN
  const repo   = endpoint?.repo || process.env.GITHUB_REPO

  if (!token || !repo) {
    throw new Error('GITHUB_TOKEN and a repository target must be set')
  }

  const branches = buildBranchCandidates(endpoint)
  let lastError: Error | null = null

  for (const branch of branches) {
    const url = `https://api.github.com/repos/${repo}/contents/${filePath}?ref=${branch}`

    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept:        'application/vnd.github.v3+json',
        'User-Agent':  'cert-scanner/1.0',
      },
      cache: 'no-store',
    })

    if (response.ok) {
      const data = (await response.json()) as GitHubContentsResponse
      if (data.encoding !== 'base64') {
        throw new Error(`Unexpected encoding from GitHub API: ${data.encoding}`)
      }
      return Buffer.from(data.content, 'base64').toString('utf8')
    }

    const body = await response.text()

    if (response.status === 404) {
      if (branch === branches[0]) {
        if (repo) {
          logger.error(`MISSING BRANCH: ${branch}`)
        }
      }

      const isMissingRepo = body.includes('Not Found') || body.includes('no commit found')
      if (isMissingRepo) {
        logger.error(`MISSING REPO: ${repo}`)
        throw new Error(`MISSING REPO: ${repo}`)
      }

      lastError = new Error(`GitHub API error fetching ${filePath}: ${response.status} ${response.statusText} — ${body}`)
      continue
    }

    throw new Error(`GitHub API error fetching ${filePath}: ${response.status} ${response.statusText} — ${body}`)
  }

  if (lastError) {
    const missingPath = filePath
    logger.error(`MISSING CERTIFICATE: ${missingPath}`)
    throw new Error(`MISSING CERTIFICATE: ${missingPath}`)
  }

  throw new Error(`Unable to fetch ${filePath} from GitHub`)
}

/**
 * Fetches a PEM file from a GitHub repository and parses the client
 * certificate plus the private key (from same or separate files).
 *
 * Requires env vars: GITHUB_TOKEN, GITHUB_REPO, GITHUB_BRANCH
 *
 * @param certPath  - Path to certificate file within repo
 * @param keyPath   - Optional path to separate key file within repo
 */
export async function readCertFromGitHub(
  certPath: string,
  keyPath?: string,
  endpoint?: EndpointConfig
): Promise<ClientCertData> {
  const repo   = endpoint?.repo || process.env.GITHUB_REPO
  const branch = endpoint?.branch || process.env.GITHUB_BRANCH || 'main'

  logger.log(
    `[githubCertReader] Fetching client cert from GitHub repo=${repo} ref=${branch} cert=${certPath}${keyPath ? ` key=${keyPath}` : ''}`
  )

  let pem: string

  try {
    if (keyPath) {
      // Separate cert and key files
      const certContent = await fetchFileFromGitHub(certPath, endpoint)
      const keyContent = await fetchFileFromGitHub(keyPath, endpoint)
      pem = certContent + '\n' + keyContent
    } else {
      // Combined cert+key file
      pem = await fetchFileFromGitHub(certPath, endpoint)
    }
  } catch (err) {
    const message = (err as Error).message
    if (message.startsWith('MISSING REPO:') || message.startsWith('MISSING BRANCH:') || message.startsWith('MISSING CERTIFICATE:')) {
      throw err
    }
    throw err
  }

  logger.log(`[githubCertReader] Successfully fetched client cert from GitHub`)
  return parsePemClientCert(pem, certPath)
}

/**
 * Fetches a PEM certificate file from GitHub for monitoring purposes.
 * Does not require a private key — only extracts certificate data.
 *
 * Requires env vars: GITHUB_TOKEN, GITHUB_REPO, GITHUB_BRANCH
 *
 * @param filePath  - Path within the repo, e.g. "certs/bank-a/server.crt"
 */
export async function readCertOnlyFromGitHub(filePath: string, endpoint?: EndpointConfig): Promise<RawCertData> {
  const repo   = endpoint?.repo || process.env.GITHUB_REPO
  const branch = endpoint?.branch || process.env.GITHUB_BRANCH || 'main'

  logger.log(`[githubCertReader] Fetching cert (monitor mode) ${filePath} from GitHub repo=${repo} ref=${branch}`)

  const pem = await fetchFileFromGitHub(filePath, endpoint)
  logger.log(`[githubCertReader] Successfully fetched cert ${filePath} from GitHub`)
  return parsePemCertOnly(pem, filePath)
}

// ─── Helper Functions ─────────────────────────────────────────────────────────

const getField = (attrs: forge.pki.CertificateField[], name: string): string => {
  let value: unknown
  const byShortName = attrs.find((a) => a.shortName === name)
  if (byShortName) value = byShortName.value
  if (!value) {
    const byName = attrs.find((a) => a.name === name)
    if (byName) value = byName.value
  }
  if (!value) {
    const byType = attrs.find((a) => (a as Record<string, unknown>).type === name)
    if (byType) value = byType.value
  }
  if (value == null) return ''
  if (Array.isArray(value)) value = value[0]
  return String(value || '')
}

const buildCompositeCN = (subject: Record<string, unknown>, attrs: forge.pki.CertificateField[]): string => {
  const cn = (subject as Record<string, unknown>).commonName || (subject as Record<string, unknown>).CN || getField(attrs, 'CN')
  if (cn) return String(cn)

  const c = getField(attrs, 'C')
  const o = getField(attrs, 'O')
  const ou = getField(attrs, 'OU')

  const parts = [c, o, ou].filter(Boolean)
  return parts.length > 0 ? parts.join(' | ') : ''
}

// ─── Parsing Functions ─────────────────────────────────────────────────────────

function normalizePemInput(pem: string): string {
  const normalized = pem.replace(/\r/g, '').trim()
  const match = normalized.match(/-----BEGIN [A-Z0-9 ]+-----[\s\S]*?-----END [A-Z0-9 ]+-----/)
  const cleaned = match ? match[0].trim() : normalized
  return cleaned
}

function parsePemClientCert(pem: string, sourcePath?: string): ClientCertData {
  const normalizedPem = normalizePemInput(pem)

  let entries: ReturnType<typeof forge.pem.decode>
  try {
    entries = forge.pem.decode(normalizedPem)
  } catch (err) {
    const path = sourcePath || 'certificate'
    logger.error(`PARSE ERROR: ${path}`)
    throw new Error(`PARSE ERROR: ${path}`)
  }
  const certEntries = entries.filter((entry) => entry.type === 'CERTIFICATE')
  const keyEntries = entries.filter((entry) => entry.type.endsWith('PRIVATE KEY'))

  if (certEntries.length === 0 || keyEntries.length === 0) {
    const path = sourcePath || 'certificate'
    logger.error(`PARSE ERROR: ${path}`)
    throw new Error(`PARSE ERROR: ${path}`)
  }

  const certPem = certEntries.map((entry) => forge.pem.encode(entry)).join('\n')
  const keyPem = keyEntries.map((entry) => forge.pem.encode(entry)).join('\n')

  let cert: forge.pki.Certificate
  try {
    cert = forge.pki.certificateFromPem(certPem)
  } catch (err) {
    const path = sourcePath || 'certificate'
    logger.error(`PARSE ERROR: ${path}`)
    throw new Error(`PARSE ERROR: ${path}`)
  }

  const san: string[] = []
  const sanExt = cert.extensions?.find((e) => e.name === 'subjectAltName')
  if (sanExt?.altNames) {
    for (const alt of sanExt.altNames as Array<{ type: number; value: string }>) {
      if (alt.value) san.push(alt.value)
    }
  }

  const toIso = (d: Date) => d.toISOString()
  const der = Buffer.from(forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes(), 'binary')

  const subject_cn = buildCompositeCN(cert.subject as Record<string, unknown>, cert.subject.attributes)
  const subject_o_value = (cert.subject as Record<string, unknown>).organizationName as string || (cert.subject as Record<string, unknown>).O as string || getField(cert.subject.attributes, 'O')
  const subject_o = subject_o_value ? (subject_o_value as string) : null
  const issuer_cn = buildCompositeCN(cert.issuer as Record<string, unknown>, cert.issuer.attributes)
  const issuer_o_value = (cert.issuer as Record<string, unknown>).organizationName as string || (cert.issuer as Record<string, unknown>).O as string || getField(cert.issuer.attributes, 'O')
  const issuer_o = issuer_o_value ? (issuer_o_value as string) : null

  return {
    subject_cn,
    subject_o,
    issuer_cn,
    issuer_o,
    serial_number: cert.serialNumber,
    valid_from:    toIso(cert.validity.notBefore),
    valid_to:      toIso(cert.validity.notAfter),
    san,
    raw:           der,
    certPem,
    keyPem,
  }
}

function parsePemCertOnly(pem: string, sourcePath?: string): RawCertData {
  const normalizedPem = normalizePemInput(pem)

  let entries: ReturnType<typeof forge.pem.decode>
  try {
    entries = forge.pem.decode(normalizedPem)
  } catch (err) {
    const path = sourcePath || 'certificate'
    logger.error(`PARSE ERROR: ${path}`)
    throw new Error(`PARSE ERROR: ${path}`)
  }
  const certEntries = entries.filter((entry) => entry.type === 'CERTIFICATE')

  if (certEntries.length === 0) {
    const path = sourcePath || 'certificate'
    logger.error(`PARSE ERROR: ${path}`)
    throw new Error(`PARSE ERROR: ${path}`)
  }

  const certPem = certEntries.map((entry) => forge.pem.encode(entry)).join('\n')

  let cert: forge.pki.Certificate
  try {
    cert = forge.pki.certificateFromPem(certPem)
  } catch (err) {
    const path = sourcePath || 'certificate'
    logger.error(`PARSE ERROR: ${path}`)
    throw new Error(`PARSE ERROR: ${path}`)
  }

  const san: string[] = []
  const sanExt = cert.extensions?.find((e) => e.name === 'subjectAltName')
  if (sanExt?.altNames) {
    for (const alt of sanExt.altNames as Array<{ type: number; value: string }>) {
      if (alt.value) san.push(alt.value)
    }
  }

  const toIso = (d: Date) => d.toISOString()
  const der = Buffer.from(forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes(), 'binary')

  const subject_cn = buildCompositeCN(cert.subject as Record<string, unknown>, cert.subject.attributes)
  const subject_o_value = (cert.subject as Record<string, unknown>).organizationName as string || (cert.subject as Record<string, unknown>).O as string || getField(cert.subject.attributes, 'O')
  const subject_o = subject_o_value ? (subject_o_value as string) : null
  const issuer_cn = buildCompositeCN(cert.issuer as Record<string, unknown>, cert.issuer.attributes)
  const issuer_o_value = (cert.issuer as Record<string, unknown>).organizationName as string || (cert.issuer as Record<string, unknown>).O as string || getField(cert.issuer.attributes, 'O')
  const issuer_o = issuer_o_value ? (issuer_o_value as string) : null

  logger.log(`[parsePemCertOnly] Extracted: subject_cn="${subject_cn}" issuer_cn="${issuer_cn}"`)
  logger.log(`[parsePemCertOnly] subject.attributes:`, (cert.subject.attributes || []).map((a) => ({
    shortName: a.shortName,
    value: a.value
  })))

  return {
    subject_cn,
    subject_o,
    issuer_cn,
    issuer_o,
    serial_number: cert.serialNumber,
    valid_from:    toIso(cert.validity.notBefore),
    valid_to:      toIso(cert.validity.notAfter),
    san,
    raw:           der,
  }
}