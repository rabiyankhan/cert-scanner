export interface EndpointConfig {
  id: string
  label: string
  repo?: string
  branch?: string
  environment?: 'sandbox' | 'staging' | 'prod'
  serverUrl?: string
  clientCertGithubPath?: string
  clientKeyGithubPath?: string
  certMonitorGithubPath?: string
  monitoredCertType?: CertType  // Specify 'server' or 'client' for certMonitorGithubPath (defaults to 'client')
}

export interface EndpointGroupConfig {
  repo: string
  branch?: string
  sandbox?: EnvironmentConfig
  staging?: EnvironmentConfig
  prod?: EnvironmentConfig
}

export interface EnvironmentConfig {
  // Overrides the group's top-level `branch` for endpoints in this environment.
  branch?: string
  certs: Array<{
    label: string
    certMonitorGithubPath: string
  }>
}

export type CertType = 'server' | 'client'

export type CertStatus = 'valid' | 'warning' | 'critical' | 'expired'

export interface CertRecord {
  id: string
  endpoint_id: string
  cert_type: CertType
  subject_cn: string
  subject_o: string | null
  issuer_cn: string
  issuer_o: string | null
  serial_number: string
  fingerprint: string
  valid_from: string
  valid_to: string
  san: string[]
  last_scanned: string
  next_check_at: string
  is_current: boolean
  detected_at: string
}

export interface CertRecordWithMeta extends CertRecord {
  label: string
  days_left: number
  status: CertStatus
  repo?: string
  environment?: 'sandbox' | 'staging' | 'prod' | 'unknown'
}

export interface RawCertData {
  subject_cn: string
  subject_o: string | null
  issuer_cn: string
  issuer_o: string | null
  serial_number: string
  valid_from: string
  valid_to: string
  san: string[]
  raw?: Buffer
}

export type NotificationEvent = 'cert.renewed' | 'cert.expiry_critical'

export interface NotificationPayload {
  event: NotificationEvent
  endpoint_id: string
  label: string
  cert_type: CertType
  subject_cn: string
  valid_to: string
  days_left: number
  detected_at: string
}
