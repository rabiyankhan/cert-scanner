'use client'

import { Fragment, useState } from 'react'
import StatusBadge from './StatusBadge'
import type { CertRecordWithMeta } from '@/lib/types'

interface Props {
  certs:          CertRecordWithMeta[]
  onSelectCert:   (cert: CertRecordWithMeta) => void
  selectedId:     string | null
  isScanning:     boolean
}

type SortKey = 'status' | 'label' | 'cert_type' | 'subject_cn' | 'issuer_cn' | 'valid_from' | 'valid_to'
type TabKey = 'soon' | 'medium' | 'long'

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
  const [activeTab, setActiveTab] = useState<TabKey>('soon')
  const [collapsedRepos, setCollapsedRepos] = useState<Record<string, boolean>>({})
  const [collapsedEnvs, setCollapsedEnvs] = useState<Record<string, boolean>>({})

  const handleSort = (key: SortKey) => {
    if (key === sortKey) setSortAsc(!sortAsc)
    else { setSortKey(key); setSortAsc(true) }
  }

  const tabConfig: Record<TabKey, { label: string; description: string; matcher: (daysLeft: number) => boolean }> = {
    soon:   { label: 'Expiring Soon', description: '30 days or less', matcher: (daysLeft) => daysLeft <= 30 },
    medium: { label: 'Within 90 Days', description: '31–90 days', matcher: (daysLeft) => daysLeft > 30 && daysLeft <= 90 },
    long:   { label: 'Longer Term', description: 'More than 90 days', matcher: (daysLeft) => daysLeft > 90 },
  }

  const filtered = certs.filter((c) => {
    const q = filter.toLowerCase()
    const matchesText = !q || [c.label, c.subject_cn, c.issuer_cn, c.cert_type, c.repo].some((v) =>
      v?.toLowerCase().includes(q)
    )
    const matchesTab = tabConfig[activeTab].matcher(c.days_left)
    return matchesText && matchesTab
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

  const grouped = sorted.reduce<Record<string, Record<string, CertRecordWithMeta[]>>>((acc, cert) => {
    const repoKey = cert.repo || 'Unassigned repo'
    const envKey = cert.environment || 'unknown'
    if (!acc[repoKey]) acc[repoKey] = {}
    if (!acc[repoKey][envKey]) acc[repoKey][envKey] = []
    acc[repoKey][envKey].push(cert)
    return acc
  }, {})

  const groupedSections = Object.entries(grouped)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([repo, envMap]) => ({
      repo,
      environments: Object.entries(envMap)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([environment, items]) => ({
          environment,
          items: items.sort((a, b) => {
            const aRank = statusOrder[a.status] ?? 9
            const bRank = statusOrder[b.status] ?? 9
            if (aRank !== bRank) return aRank - bRank
            return a.days_left - b.days_left
          }),
        })),
    }))

  const envLabel = (environment: string) => {
    switch (environment) {
      case 'sandbox': return 'Sandbox'
      case 'staging': return 'Staging'
      case 'prod': return 'Production'
      case 'unknown': return 'Unassigned'
      default: return environment
    }
  }

  const toggleRepo = (repo: string) => {
    setCollapsedRepos((prev) => ({ ...prev, [repo]: !prev[repo] }))
  }

  const toggleEnvironment = (repo: string, environment: string) => {
    const key = `${repo}-${environment}`
    setCollapsedEnvs((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {(Object.entries(tabConfig) as Array<[TabKey, { label: string; description: string }]>) .map(([key, config]) => {
            const isActive = activeTab === key
            return (
              <button
                key={key}
                onClick={() => setActiveTab(key)}
                style={{
                  padding: '7px 10px', borderRadius: '999px', border: isActive ? '1px solid var(--accent)' : '1px solid var(--border)',
                  background: isActive ? 'var(--accent-dim)' : 'var(--bg-elevated)', color: isActive ? 'var(--accent)' : 'var(--text-secondary)',
                  fontFamily: 'var(--font-mono)', fontSize: '11px', fontWeight: 600, cursor: 'pointer',
                }}
              >
                {config.label}
              </button>
            )
          })}
        </div>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
          {tabConfig[activeTab].description}
        </span>
      </div>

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

          {groupedSections.length === 0 && (
            <tbody>
              <tr>
                <td colSpan={7} style={{
                  padding: '48px', textAlign: 'center',
                  color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', fontSize: '13px',
                }}>
                  {filter ? 'No certificates match your filter' : 'No certificates found — run a scan first'}
                </td>
              </tr>
            </tbody>
          )}

          {groupedSections.map((repoGroup) => {
            const repoCollapsed = !!collapsedRepos[repoGroup.repo]
            return (
              <Fragment key={repoGroup.repo}>
                <tbody>
                  <tr style={{ background: 'var(--bg-overlay)' }}>
                    <td colSpan={7} style={{ padding: '10px 14px', borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }}>
                      <div
                        onClick={() => toggleRepo(repoGroup.repo)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            toggleRepo(repoGroup.repo)
                          }
                        }}
                        role="button"
                        tabIndex={0}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', cursor: 'pointer' }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                          <span aria-hidden="true" style={{ color: 'var(--accent)', fontSize: '12px', lineHeight: 1 }}>
                            {repoCollapsed ? '＋' : '−'}
                          </span>
                          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', fontWeight: 700, letterSpacing: '0.08em', color: 'var(--accent)' }}>
                            REPO • {repoGroup.repo.toUpperCase()}
                          </span>
                        </span>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-muted)' }}>
                          {repoGroup.environments.reduce((sum, env) => sum + env.items.length, 0)} certs
                        </span>
                      </div>
                    </td>
                  </tr>
                </tbody>
                {!repoCollapsed && repoGroup.environments.map((envGroup) => {
                  const envCollapsed = !!collapsedEnvs[`${repoGroup.repo}-${envGroup.environment}`]
                  return (
                    <Fragment key={`${repoGroup.repo}-${envGroup.environment}`}>
                      <tbody>
                        <tr style={{ background: 'var(--bg-elevated)' }}>
                          <td colSpan={7} style={{ padding: '8px 14px', borderBottom: '1px solid var(--border)' }}>
                            <div
                              onClick={() => toggleEnvironment(repoGroup.repo, envGroup.environment)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault()
                                  toggleEnvironment(repoGroup.repo, envGroup.environment)
                                }
                              }}
                              role="button"
                              tabIndex={0}
                              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', cursor: 'pointer' }}
                            >
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                                <span aria-hidden="true" style={{ color: 'var(--text-secondary)', fontSize: '12px', lineHeight: 1 }}>
                                  {envCollapsed ? '＋' : '−'}
                                </span>
                                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', color: 'var(--text-secondary)' }}>
                                  {envLabel(envGroup.environment).toUpperCase()}
                                </span>
                              </span>
                              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-muted)' }}>
                                {envGroup.items.length} certs
                              </span>
                            </div>
                          </td>
                        </tr>
                      </tbody>
                      {!envCollapsed && (
                        <tbody>
                          {envGroup.items.map((cert) => {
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
                      )}
                    </Fragment>
                  )
                })}
              </Fragment>
            )
          })}
        </table>
      </div>
    </div>
  )
}
