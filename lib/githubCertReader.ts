import * as forge from 'node-forge'
import type { RawCertData } from './types'

interface GitHubContentsResponse {
  content: string       // base64-encoded file content
  encoding: string
  sha: string
  name: string
}

export interface ClientCertData extends RawCertData {
  certPem: string
  keyPem: string
}

/**
 * Fetches a PEM file from a GitHub repository and parses the client
 * certificate plus the private key.
 *
 * Requires env vars: GITHUB_TOKEN, GITHUB_REPO, GITHUB_BRANCH
 *
 * @param filePath  - Path within the repo, e.g. "certs/bank-a/client.crt"
 */
export async function readCertFromGitHub(filePath: string): Promise<ClientCertData> {
  const token  = process.env.GITHUB_TOKEN
  const repo   = process.env.GITHUB_REPO
  const branch = process.env.GITHUB_BRANCH ?? 'main'

  if (!token || !repo) {
    console.error('[githubCertReader] Missing GitHub credentials')
    throw new Error('GITHUB_TOKEN and GITHUB_REPO must be set to read client certs')
  }

  console.log(`[githubCertReader] Fetching ${filePath} from GitHub repo=${repo} ref=${branch}`)

  const url = `https://api.github.com/repos/${repo}/contents/${filePath}?ref=${branch}`

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept:        'application/vnd.github.v3+json',
      'User-Agent':  'cert-scanner/1.0',
    },
    // Next.js: revalidate every hour — cert files rarely change mid-day
    next: { revalidate: 3600 },
  })

  if (!response.ok) {
    const body = await response.text()
    throw new Error(
      `GitHub API error fetching ${filePath}: ${response.status} ${response.statusText} — ${body}`
    )
  }

  const data = (await response.json()) as GitHubContentsResponse

  if (data.encoding !== 'base64') {
    throw new Error(`Unexpected encoding from GitHub API: ${data.encoding}`)
  }

  const pem = Buffer.from(data.content, 'base64').toString('utf8')
  console.log(`[githubCertReader] Successfully fetched ${filePath} from GitHub`)
  return parsePemClientCert(pem)
}

function parsePemClientCert(pem: string): ClientCertData {
  const entries = forge.pem.decode(pem)
  const certEntries = entries.filter((entry) => entry.type === 'CERTIFICATE')
  const keyEntries = entries.filter((entry) => entry.type.endsWith('PRIVATE KEY'))

  if (certEntries.length === 0) {
    throw new Error('No certificate found in GitHub PEM file')
  }
  if (keyEntries.length === 0) {
    throw new Error('No private key found in GitHub PEM file')
  }

  const certPem = certEntries.map((entry) => forge.pem.encode(entry)).join('\n')
  const keyPem = keyEntries.map((entry) => forge.pem.encode(entry)).join('\n')

  let cert: forge.pki.Certificate
  try {
    cert = forge.pki.certificateFromPem(certPem)
  } catch (err) {
    throw new Error(`Failed to parse PEM certificate: ${(err as Error).message}`)
  }

  const getField = (attrs: forge.pki.CertificateField[], name: string): string | null => {
    const val = attrs.find((a) => a.shortName === name)?.value
    if (val == null) return null
    return Array.isArray(val) ? String(val[0] ?? '') : String(val)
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

  return {
    subject_cn:    getField(cert.subject.attributes, 'CN') ?? '',
    subject_o:     getField(cert.subject.attributes, 'O'),
    issuer_cn:     getField(cert.issuer.attributes,  'CN') ?? '',
    issuer_o:      getField(cert.issuer.attributes,  'O') as string | null,
    serial_number: cert.serialNumber,
    valid_from:    toIso(cert.validity.notBefore),
    valid_to:      toIso(cert.validity.notAfter),
    san,
    raw:           der,
    certPem,
    keyPem,
  }
}
