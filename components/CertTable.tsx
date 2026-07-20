'use client'

import { useState } from 'react'
import StatusBadge from './StatusBadge'
import type { CertRecordWithMeta } from '@/lib/types'

interface Props {
  certs:          CertRecordWithMeta[]
  onSelectCert:   (cert: CertRecordWithMeta) => void
  selectedId:     string | null
  isScanning:     boolean
}

type SortKey = 'status' | 'label' | 'cert_type' | 'subject_cn' | 'issuer_cn' | 'valid_from' | 'valid_to'

const statusOrder: Record<string, number> = { expired: 0, critical: 1, warning: 2, valid: 3 }

const COL_HEADERS: { key: SortKey; label: string; mono?: boolean }[] = [
  { key: 'status',     label: 'STATUS'       },
  { key: 'label',      label: 'ENDPOINT'     },
  { key: 'cert_type',  label: 'TYPE'         },
  { key: 'subject_cn', label: 'SUBJECT CN',  mono: true },
  { key: 'issuer_cn',  label: 'ISSUER CN',   mono: true },
  { key: 'valid_from', label: 'ISSUED',      mono: true },
  { key: 'valid_to',   label: 'EXPIRES',     mono: true },
]

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

export default function CertTable({ certs, onSelectCert, selectedId, isScanning }: Props) {
  const [sortKey, setSortKey]   = useState<SortKey>('status')
  const [sortAsc, setSortAsc]   = useState(true)
  const [filter, setFilter]     = useState('')

  const handleSort = (key: SortKey) => {
    if (key === sortKey) setSortAsc(!sortAsc)
    else { setSortKey(key); setSortAsc(true) }
  }

  const filtered = certs.filter((c) => {
    const q = filter.toLowerCase()
    return !q || [c.label, c.subject_cn, c.issuer_cn, c.cert_type].some((v) =>
      v?.toLowerCase().includes(q)
    )
  })

  const sorted = [...filtered].sort((a, b) => {
    let va: string | number, vb: string | number
    if (sortKey === 'status') {
      va = statusOrder[a.status] ?? 9
      vb = statusOrder[b.status] ?? 9
    } else if (sortKey === 'valid_from' || sortKey === 'valid_to') {
      va = new Date(a[sortKey]).getTime()
      vb = new Date(b[sortKey]).getTime()
    } else {
      va = (a[sortKey] ?? '').toString().toLowerCase()
      vb = (b[sortKey] ?? '').toString().toLowerCase()
    }
    if (va < vb) return sortAsc ? -1 : 1
    if (va > vb) return sortAsc ? 1 : -1
    return 0
  })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>

      {/* Filter bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <div style={{ position: 'relative', flex: 1, maxWidth: '340px' }}>
          <span style={{
            position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)',
            color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', fontSize: '12px', pointerEvents: 'none',
          }}>⌕</span>
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="filter endpoints, CN, issuer…"
            style={{
              width: '100%', padding: '7px 10px 7px 28px',
              background: 'var(--bg-elevated)', border: '1px solid var(--border)',
              borderRadius: '4px', color: 'var(--text-primary)',
              fontFamily: 'var(--font-mono)', fontSize: '12px', outline: 'none',
            }}
          />
        </div>

        {/* Summary chips */}
        <div style={{ display: 'flex', gap: '8px', marginLeft: 'auto' }}>
          {(['expired','critical','warning','valid'] as const).map((s) => {
            const count = certs.filter((c) => c.status === s).length
            if (!count) return null
            return (
              <span key={s} style={{
                fontFamily: 'var(--font-mono)', fontSize: '11px', fontWeight: 600,
                color: `var(--${s})`, opacity: count ? 1 : 0.3,
              }}>
                {count} {s.toUpperCase()}
              </span>
            )
          })}
          <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', fontSize: '11px' }}>
            {certs.length} total
          </span>
        </div>
      </div>

      {/* Table */}
      <div style={{
        position: 'relative', background: 'var(--bg-surface)',
        border: '1px solid var(--border)', borderRadius: '6px', overflow: 'hidden',
      }}>
        {/* Scan overlay animation */}
        {isScanning && <div className="scan-overlay" />}

        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border)' }}>
              {COL_HEADERS.map(({ key, label }) => (
                <th key={key}
                  onClick={() => handleSort(key)}
                  style={{
                    padding: '10px 14px', textAlign: 'left', whiteSpace: 'nowrap',
                    fontFamily: 'var(--font-mono)', fontSize: '10px', fontWeight: 600,
                    letterSpacing: '0.08em', color: sortKey === key ? 'var(--accent)' : 'var(--text-muted)',
                    cursor: 'pointer', userSelect: 'none',
                    borderRight: '1px solid var(--border)',
                  }}
                >
                  {label} {sortKey === key ? (sortAsc ? '↑' : '↓') : ''}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {sorted.length === 0 && (
              <tr>
                <td colSpan={7} style={{
                  padding: '48px', textAlign: 'center',
                  color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', fontSize: '13px',
                }}>
                  {filter ? 'No certificates match your filter' : 'No certificates found — run a scan first'}
                </td>
              </tr>
            )}
            {sorted.map((cert) => {
              const isSelected = selectedId === cert.id
              return (
                <tr key={cert.id}
                  className={`cert-row${isSelected ? ' selected' : ''}`}
                  onClick={() => onSelectCert(cert)}
                  style={{
                    borderBottom: '1px solid var(--border)',
                    background: isSelected ? 'var(--bg-overlay)' : undefined,
                  }}
                >
                  <td style={{ padding: '10px 14px', borderRight: '1px solid var(--border)' }}>
                    <StatusBadge status={cert.status} daysLeft={cert.days_left} compact />
                  </td>
                  <td style={{ padding: '10px 14px', borderRight: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: '13px' }}>
                    {cert.label}
                  </td>
                  <td style={{ padding: '10px 14px', borderRight: '1px solid var(--border)' }}>
                    <span style={{
                      fontFamily: 'var(--font-mono)', fontSize: '10px', fontWeight: 600,
                      letterSpacing: '0.06em', padding: '2px 6px',
                      borderRadius: '2px', background: 'var(--bg-overlay)',
                      color: cert.cert_type === 'server' ? 'var(--accent)' : 'var(--text-secondary)',
                      border: `1px solid ${cert.cert_type === 'server' ? 'rgba(56,189,248,0.2)' : 'var(--border)'}`,
                    }}>
                      {cert.cert_type.toUpperCase()}
                    </span>
                  </td>
                  <td className="mono" style={{ padding: '10px 14px', borderRight: '1px solid var(--border)', color: 'var(--text-mono)' }}>
                    {cert.subject_cn || '—'}
                  </td>
                  <td className="mono" style={{ padding: '10px 14px', borderRight: '1px solid var(--border)', color: 'var(--text-secondary)' }}>
                    {cert.issuer_cn || '—'}
                  </td>
                  <td className="mono" style={{ padding: '10px 14px', borderRight: '1px solid var(--border)', color: 'var(--text-secondary)', fontSize: '11px' }}>
                    {fmtDate(cert.valid_from)}
                  </td>
                  <td className="mono" style={{ padding: '10px 14px', fontSize: '11px',
                    color: cert.status === 'expired' ? 'var(--expired)' :
                           cert.status === 'critical' ? 'var(--critical)' :
                           cert.status === 'warning' ? 'var(--warning)' : 'var(--text-secondary)',
                  }}>
                    {fmtDate(cert.valid_to)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
