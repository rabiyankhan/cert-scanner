import { Pool } from 'pg'
import type { CertRecord, CertType } from './types'

let pool: Pool | null = null

export function getPool(): Pool {
  if (!pool) {
    pool = new Pool({ 
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
      max: 20
    })
  }
  return pool
}

// ─── Schema ───────────────────────────────────────────────────────────────────

export async function initDb(): Promise<void> {
  const db = getPool()
  await db.query(`
    CREATE TABLE IF NOT EXISTS cert_records (
      id            TEXT PRIMARY KEY,
      endpoint_id   TEXT NOT NULL,
      cert_type     TEXT NOT NULL CHECK (cert_type IN ('server','client')),
      subject_cn    TEXT NOT NULL,
      subject_o     TEXT,
      issuer_cn     TEXT NOT NULL,
      issuer_o      TEXT,
      serial_number TEXT NOT NULL,
      fingerprint   TEXT NOT NULL,
      valid_from    TIMESTAMPTZ NOT NULL,
      valid_to      TIMESTAMPTZ NOT NULL,
      san           JSONB NOT NULL DEFAULT '[]',
      last_scanned  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      next_check_at TIMESTAMPTZ NOT NULL,
      is_current    BOOLEAN NOT NULL DEFAULT TRUE,
      detected_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_cert_endpoint   ON cert_records (endpoint_id);
    CREATE INDEX IF NOT EXISTS idx_cert_current    ON cert_records (endpoint_id, cert_type, is_current);
    CREATE INDEX IF NOT EXISTS idx_cert_next_check ON cert_records (next_check_at) WHERE is_current = TRUE;
  `)
}

// ─── Queries ──────────────────────────────────────────────────────────────────

/** All current cert records, joined with endpoint label from config */
export async function listCurrentCerts(): Promise<CertRecord[]> {
  const db = getPool()
  const { rows } = await db.query<CertRecord>(`
    SELECT * FROM cert_records
    WHERE is_current = TRUE
    ORDER BY endpoint_id, cert_type
  `)
  return rows
}

/** Current cert record for one endpoint+type combination */
export async function getCurrentCert(
  endpointId: string,
  certType: CertType
): Promise<CertRecord | null> {
  const db = getPool()
  const { rows } = await db.query<CertRecord>(
    `SELECT * FROM cert_records
     WHERE endpoint_id = $1 AND cert_type = $2 AND is_current = TRUE
     LIMIT 1`,
    [endpointId, certType]
  )
  return rows[0] ?? null
}

/** Full renewal history for one endpoint */
export async function getCertHistory(endpointId: string): Promise<CertRecord[]> {
  const db = getPool()
  const { rows } = await db.query<CertRecord>(
    `SELECT * FROM cert_records
     WHERE endpoint_id = $1
     ORDER BY detected_at DESC`,
    [endpointId]
  )
  return rows
}

/** Endpoints whose next_check_at is due */
export async function getDueEndpoints(): Promise<{ endpoint_id: string; cert_type: CertType }[]> {
  const db = getPool()
  const { rows } = await db.query(
    `SELECT DISTINCT endpoint_id, cert_type FROM cert_records
     WHERE is_current = TRUE AND next_check_at <= NOW()`
  )
  return rows
}

/** Insert a brand-new cert record (first scan or renewal) */
export async function insertCert(record: Omit<CertRecord, 'last_scanned' | 'detected_at'>): Promise<void> {
  const db = getPool()

  // Mark previous current cert as historical
  await db.query(
    `UPDATE cert_records SET is_current = FALSE
     WHERE endpoint_id = $1 AND cert_type = $2 AND is_current = TRUE`,
    [record.endpoint_id, record.cert_type]
  )

  await db.query(
    `INSERT INTO cert_records
       (id, endpoint_id, cert_type, subject_cn, subject_o, issuer_cn, issuer_o,
        serial_number, fingerprint, valid_from, valid_to, san,
        next_check_at, is_current, detected_at, last_scanned)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,TRUE,NOW(),NOW())`,
    [
      record.id,
      record.endpoint_id,
      record.cert_type,
      record.subject_cn,
      record.subject_o,
      record.issuer_cn,
      record.issuer_o,
      record.serial_number,
      record.fingerprint,
      record.valid_from,
      record.valid_to,
      JSON.stringify(record.san),
      record.next_check_at,
    ]
  )
}

/** Update last_scanned and next_check_at when fingerprint is unchanged */
export async function touchCert(
  endpointId: string,
  certType: CertType,
  nextCheckAt: string
): Promise<void> {
  const db = getPool()
  await db.query(
    `UPDATE cert_records
     SET last_scanned = NOW(), next_check_at = $3
     WHERE endpoint_id = $1 AND cert_type = $2 AND is_current = TRUE`,
    [endpointId, certType, nextCheckAt]
  )
}

/** Advance next_check_at to now — used by CT log watcher when new serial detected */
export async function advanceCheckToNow(endpointId: string): Promise<void> {
  const db = getPool()
  await db.query(
    `UPDATE cert_records SET next_check_at = NOW()
     WHERE endpoint_id = $1 AND is_current = TRUE`,
    [endpointId]
  )
}
