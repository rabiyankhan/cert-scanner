'use client'

import { useState, useEffect } from 'react'
import StatusBadge from './StatusBadge'
import type { CertRecordWithMeta } from '@/lib/types'

interface HistoryEntry extends CertRecordWithMeta {
  days_left: number
}

interface Props {
  cert:    CertRecordWithMeta | null
  onClose: () => void
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

function Field({ label, value, mono = false }: { label: string; value: string | null | undefined; mono?: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
      <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', letterSpacing: '0.08em', color: 'var(--text-muted)', fontWeight: 600 }}>
        {label}
      </span>
      <span style={{
        fontFamily: mono ? 'var(--font-mono)' : 'var(--font-sans)',
        fontSize: mono ? '11px' : '13px',
        color: value ? (mono ? 'var(--accent)' : 'var(--text-primary)') : 'var(--text-muted)',
        wordBreak: 'break-all',
        letterSpacing: mono ? '0.02em' : '0',
      }}>
        {value || '—'}
      </span>
    </div>
  )
}

function Divider() {
  return <div style={{ height: '1px', background: 'var(--border)', margin: '4px 0' }} />
}

export default function CertDetail({ cert, onClose }: Props) {
  const [history, setHistory]   = useState<HistoryEntry[]>([])
  const [loadingHx, setLoadingHx] = useState(false)

  useEffect(() => {
    if (!cert) { setHistory([]); return }
    setLoadingHx(true)
    fetch(`/api/certs/${cert.endpoint_id}/history`)
      .then((r) => r.json())
      .then((d) => setHistory(d.history ?? []))
      .catch(() => setHistory([]))
      .finally(() => setLoadingHx(false))
  }, [cert?.endpoint_id])

  if (!cert) return null

  const san: string[] = typeof cert.san === 'string' ? JSON.parse(cert.san) : cert.san ?? []

  return (
    <>
      {/* Backdrop */}
      <div onClick={onClose} style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
        backdropFilter: 'blur(2px)', zIndex: 40,
      }} />

      {/* Drawer */}
      <div className="animate-slide-right" style={{
        position: 'fixed', top: 0, right: 0, bottom: 0, width: '440px',
        background: 'var(--bg-surface)', borderLeft: '1px solid var(--border-bright)',
        zIndex: 50, display: 'flex', flexDirection: 'column', overflow: 'hidden',
      }}>

        {/* Header */}
        <div style={{
          padding: '16px 20px', borderBottom: '1px solid var(--border)',
          display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px',
        }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{
                fontFamily: 'var(--font-mono)', fontSize: '10px', fontWeight: 600,
                letterSpacing: '0.08em', padding: '2px 6px', borderRadius: '2px',
                background: 'var(--bg-overlay)', border: '1px solid var(--border-bright)',
                color: cert.cert_type === 'server' ? 'var(--accent)' : 'var(--text-secondary)',
              }}>
                {cert.cert_type.toUpperCase()} CERT
              </span>
              <StatusBadge status={cert.status} daysLeft={cert.days_left} compact />
            </div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', color: 'var(--text-primary)', fontWeight: 500 }}>
              {cert.subject_cn || cert.label}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{cert.label}</div>
          </div>
          <button onClick={onClose} style={{
            background: 'none', border: 'none', color: 'var(--text-muted)',
            cursor: 'pointer', fontSize: '18px', lineHeight: 1, padding: '2px',
            flexShrink: 0,
          }}>✕</button>
        </div>

        {/* Scrollable body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>

          {/* Expiry bar */}
          {cert.days_left > 0 && (
            <div style={{ marginBottom: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-muted)', letterSpacing: '0.06em' }}>
                  VALIDITY REMAINING
                </span>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', fontWeight: 600,
                  color: cert.status === 'critical' ? 'var(--critical)' : cert.status === 'warning' ? 'var(--warning)' : 'var(--valid)' }}>
                  {cert.days_left} DAYS
                </span>
              </div>
              <div style={{ height: '3px', background: 'var(--bg-overlay)', borderRadius: '2px', overflow: 'hidden' }}>
                <div style={{
                  height: '100%', borderRadius: '2px',
                  width: `${Math.min(100, (cert.days_left / 365) * 100)}%`,
                  background: cert.status === 'critical' ? 'var(--critical)' :
                               cert.status === 'warning'  ? 'var(--warning)'  : 'var(--valid)',
                  transition: 'width 0.6s ease',
                }} />
              </div>
            </div>
          )}

          {/* Subject */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '20px' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', letterSpacing: '0.1em', color: 'var(--text-muted)', fontWeight: 600 }}>
              ── SUBJECT
            </span>
            <Field label="COMMON NAME"   value={cert.subject_cn} mono />
            <Field label="ORGANISATION"  value={cert.subject_o} />
          </section>

          <Divider />

          {/* Issuer */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: '12px', margin: '20px 0' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', letterSpacing: '0.1em', color: 'var(--text-muted)', fontWeight: 600 }}>
              ── ISSUER
            </span>
            <Field label="COMMON NAME"   value={cert.issuer_cn} mono />
            <Field label="ORGANISATION"  value={cert.issuer_o} />
          </section>

          <Divider />

          {/* Validity */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: '12px', margin: '20px 0' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', letterSpacing: '0.1em', color: 'var(--text-muted)', fontWeight: 600 }}>
              ── VALIDITY
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <Field label="ISSUED"  value={fmtDate(cert.valid_from)} mono />
              <Field label="EXPIRES" value={fmtDate(cert.valid_to)}   mono />
            </div>
          </section>

          <Divider />

          {/* Identity */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: '12px', margin: '20px 0' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', letterSpacing: '0.1em', color: 'var(--text-muted)', fontWeight: 600 }}>
              ── IDENTITY
            </span>
            <Field label="SERIAL NUMBER" value={cert.serial_number} mono />
            <Field label="SHA-256 FINGERPRINT" value={cert.fingerprint} mono />
          </section>

          {/* SANs */}
          {san.length > 0 && (
            <>
              <Divider />
              <section style={{ margin: '20px 0' }}>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', letterSpacing: '0.1em', color: 'var(--text-muted)', fontWeight: 600, display: 'block', marginBottom: '10px' }}>
                  ── SUBJECT ALT NAMES ({san.length})
                </span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {san.map((name, i) => (
                    <div key={i} style={{
                      fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--text-mono)',
                      padding: '4px 8px', background: 'var(--bg-elevated)', borderRadius: '3px',
                      border: '1px solid var(--border)',
                    }}>
                      {name}
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}

          <Divider />

          {/* Scheduling */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: '12px', margin: '20px 0' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', letterSpacing: '0.1em', color: 'var(--text-muted)', fontWeight: 600 }}>
              ── SCAN SCHEDULE
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <Field label="LAST SCANNED"  value={fmtDate(cert.last_scanned)}  mono />
              <Field label="NEXT CHECK"    value={fmtDate(cert.next_check_at)} mono />
            </div>
          </section>

          {/* Renewal history */}
          <Divider />
          <section style={{ margin: '20px 0' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', letterSpacing: '0.1em', color: 'var(--text-muted)', fontWeight: 600, display: 'block', marginBottom: '12px' }}>
              ── RENEWAL HISTORY
            </span>

            {loadingHx ? (
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
                loading…
              </span>
            ) : history.length <= 1 ? (
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
                No renewals detected yet
              </span>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0' }}>
                {history.map((h, i) => (
                  <div key={h.id} style={{
                    display: 'flex', gap: '12px', alignItems: 'flex-start',
                    paddingBottom: i < history.length - 1 ? '16px' : '0',
                    position: 'relative',
                  }}>
                    {/* Timeline line */}
                    {i < history.length - 1 && (
                      <div style={{
                        position: 'absolute', left: '5px', top: '12px', bottom: '0',
                        width: '1px', background: 'var(--border)',
                      }} />
                    )}
                    {/* Dot */}
                    <div style={{
                      width: '11px', height: '11px', borderRadius: '50%', flexShrink: 0, marginTop: '2px',
                      background: h.is_current ? 'var(--valid)' : 'var(--bg-overlay)',
                      border: `1px solid ${h.is_current ? 'var(--valid)' : 'var(--border-bright)'}`,
                    }} />
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '3px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: h.is_current ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                          {h.is_current ? 'Current' : 'Replaced'}
                        </span>
                        {h.is_current && (
                          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--valid)', fontWeight: 600 }}>ACTIVE</span>
                        )}
                      </div>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--accent)' }}>
                        Expires {fmtDate(h.valid_to)}
                      </span>
                     <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-secondary)' }}>
                        Detected {fmtDate(h.detected_at)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  )
}
