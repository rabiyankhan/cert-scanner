'use client'

import { Fragment, useEffect, useRef, useState } from 'react'
import StatusBadge from './StatusBadge'
import type { CertRecordWithMeta } from '@/lib/types'

interface Props {
  certs:          CertRecordWithMeta[]
  onSelectCert:   (cert: CertRecordWithMeta) => void
  selectedId:     string | null
  isScanning:     boolean
}

type SortKey = 'status' | 'label' | 'subject_cn' | 'issuer_cn' | 'valid_from' | 'valid_to'
type TabKey = 'all' | 'soon' | 'medium' | 'long'

const statusOrder: Record<string, number> = { expired: 0, critical: 1, warning: 2, valid: 3 }

const MIN_COL_WIDTH = 80

const COL_HEADERS: { key: SortKey; label: string; defaultWidth: number }[] = [
  { key: 'status',     label: 'Status',     defaultWidth: 130 },
  { key: 'label',      label: 'Label',      defaultWidth: 180 },
  { key: 'subject_cn', label: 'Subject CN', defaultWidth: 260 },
  { key: 'issuer_cn',  label: 'Issuer CN',  defaultWidth: 220 },
  { key: 'valid_from', label: 'Issued',     defaultWidth: 130 },
  { key: 'valid_to',   label: 'Expires',    defaultWidth: 130 },
]

const DEFAULT_COL_WIDTHS = COL_HEADERS.reduce((acc, { key, defaultWidth }) => {
  acc[key] = defaultWidth
  return acc
}, {} as Record<SortKey, number>)

const truncate = {
  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block',
} as const

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

export default function CertTable({ certs, onSelectCert, selectedId, isScanning }: Props) {
  const [sortKey, setSortKey]   = useState<SortKey>('status')
  const [sortAsc, setSortAsc]   = useState(true)
  const [filter, setFilter]     = useState('')
  const [activeTab, setActiveTab] = useState<TabKey>('all')
  const [collapsedRepos, setCollapsedRepos] = useState<Record<string, boolean>>({})
  const [collapsedEnvs, setCollapsedEnvs] = useState<Record<string, boolean>>({})
  const [colWidths, setColWidths] = useState<Record<SortKey, number>>(DEFAULT_COL_WIDTHS)

  const resizing = useRef<{ key: SortKey; startX: number; startWidth: number } | null>(null)

  useEffect(() => {
    const handleMove = (e: MouseEvent) => {
      const state = resizing.current
      if (!state) return
      const delta = e.clientX - state.startX
      setColWidths((prev) => ({ ...prev, [state.key]: Math.max(MIN_COL_WIDTH, state.startWidth + delta) }))
    }
    const handleUp = () => { resizing.current = null }
    document.addEventListener('mousemove', handleMove)
    document.addEventListener('mouseup', handleUp)
    return () => {
      document.removeEventListener('mousemove', handleMove)
      document.removeEventListener('mouseup', handleUp)
    }
  }, [])

  const startResize = (key: SortKey) => (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    resizing.current = { key, startX: e.clientX, startWidth: colWidths[key] }
  }

  const handleSort = (key: SortKey) => {
    if (key === sortKey) setSortAsc(!sortAsc)
    else { setSortKey(key); setSortAsc(true) }
  }

  const tabConfig: Record<TabKey, { label: string; color: string; matcher: (daysLeft: number) => boolean }> = {
    all:    { label: 'All Certificates',         color: 'var(--text-primary)', matcher: () => true },
    soon:   { label: 'Within 30 Days · Critical', color: 'var(--critical)',    matcher: (daysLeft) => daysLeft <= 30 },
    medium: { label: 'Within 90 Days · Warning',  color: 'var(--warning)',     matcher: (daysLeft) => daysLeft > 30 && daysLeft <= 90 },
    long:   { label: 'More than 90 Days · Valid', color: 'var(--valid)',       matcher: (daysLeft) => daysLeft > 90 },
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

  const colCount = COL_HEADERS.length

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

      {/* Segmented tab control */}
      <div style={{
        display: 'inline-flex', gap: '2px', padding: '4px',
        background: 'var(--bg-elevated)', border: '1px solid var(--border)',
        borderRadius: 'var(--radius-full)', width: 'fit-content', flexWrap: 'wrap',
      }}>
        {(Object.entries(tabConfig) as Array<[TabKey, { label: string; color: string; matcher: (daysLeft: number) => boolean }]>).map(([key, config]) => {
          const isActive = activeTab === key
          const count = certs.filter((c) => config.matcher(c.days_left)).length
          return (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              style={{
                display: 'flex', alignItems: 'center', gap: '7px',
                padding: '8px 14px', border: 'none', cursor: 'pointer',
                borderRadius: 'var(--radius-full)',
                background: isActive ? 'var(--bg-surface)' : 'transparent',
                boxShadow: isActive ? 'var(--shadow-sm)' : 'none',
                fontSize: '12.5px', fontWeight: isActive ? 600 : 500,
                color: isActive ? config.color : 'var(--text-muted)',
                transition: 'all 0.15s ease', whiteSpace: 'nowrap',
              }}
            >
              {config.label}
              <span style={{
                fontSize: '10px', padding: '1px 6px', borderRadius: 'var(--radius-full)',
                background: isActive ? 'var(--bg-overlay)' : 'transparent',
                color: isActive ? config.color : 'var(--text-muted)',
                opacity: isActive ? 1 : 0.7,
              }}>
                {count}
              </span>
            </button>
          )
        })}
      </div>

      {/* Filter bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: 1, maxWidth: '360px' }}>
          <span style={{
            position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)',
            color: 'var(--text-muted)', fontSize: '13px', pointerEvents: 'none',
          }}>⌕</span>
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter endpoints, CN, issuer…"
            style={{
              width: '100%', padding: '9px 14px 9px 34px',
              background: 'var(--bg-surface)', border: '1px solid var(--border)',
              borderRadius: 'var(--radius-full)', color: 'var(--text-primary)',
              fontSize: '13px', outline: 'none',
            }}
          />
        </div>

        {/* Summary chips */}
        <div style={{ display: 'flex', gap: '10px', marginLeft: 'auto', alignItems: 'center' }}>
          {(['expired','critical','warning','valid'] as const).map((s) => {
            const count = certs.filter((c) => c.status === s).length
            if (!count) return null
            return (
              <span key={s} style={{
                fontSize: '12px', fontWeight: 600,
                color: `var(--${s})`,
              }}>
                {count} {s[0].toUpperCase() + s.slice(1)}
              </span>
            )
          })}
          <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>
            {certs.length} total
          </span>
        </div>
      </div>

      {/* Table card */}
      <div style={{
        position: 'relative', background: 'var(--bg-surface)',
        border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)',
        boxShadow: 'var(--shadow-sm)', overflow: 'hidden',
      }}>
        {/* Scan overlay animation */}
        {isScanning && <div className="scan-overlay" />}

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
            <colgroup>
              {COL_HEADERS.map(({ key }) => (
                <col key={key} style={{ width: `${colWidths[key]}px` }} />
              ))}
            </colgroup>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)' }}>
                {COL_HEADERS.map(({ key, label }, i) => (
                  <th key={key}
                    onClick={() => handleSort(key)}
                    style={{
                      position: 'relative', padding: '14px 18px', textAlign: 'left',
                      fontSize: '11.5px', fontWeight: 600,
                      letterSpacing: '0.02em', color: sortKey === key ? 'var(--accent)' : 'var(--text-muted)',
                      cursor: 'pointer', userSelect: 'none',
                    }}
                  >
                    <span style={truncate}>{label} {sortKey === key ? (sortAsc ? '↑' : '↓') : ''}</span>
                    {i < COL_HEADERS.length - 1 && (
                      <span
                        onMouseDown={startResize(key)}
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          position: 'absolute', top: 0, right: 0, bottom: 0, width: '8px',
                          cursor: 'col-resize', touchAction: 'none',
                        }}
                      />
                    )}
                  </th>
                ))}
              </tr>
            </thead>

            {groupedSections.length === 0 && (
              <tbody>
                <tr>
                  <td colSpan={colCount} style={{
                    padding: '48px', textAlign: 'center',
                    color: 'var(--text-muted)', fontSize: '13px',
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
                    <tr style={{ background: 'var(--bg-elevated)' }}>
                      <td colSpan={colCount} style={{ padding: '11px 18px', borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }}>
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
                            <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--accent)' }}>
                              {repoGroup.repo}
                            </span>
                          </span>
                          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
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
                          <tr style={{ background: 'var(--bg-overlay)' }}>
                            <td colSpan={colCount} style={{ padding: '9px 18px 9px 34px', borderBottom: '1px solid var(--border)' }}>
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
                                  <span aria-hidden="true" style={{ color: 'var(--text-secondary)', fontSize: '11px', lineHeight: 1 }}>
                                    {envCollapsed ? '＋' : '−'}
                                  </span>
                                  <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)' }}>
                                    {envLabel(envGroup.environment)}
                                  </span>
                                </span>
                                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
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
                                  <td style={{ padding: '13px 18px' }}>
                                    <StatusBadge status={cert.status} daysLeft={cert.days_left} compact />
                                  </td>
                                  <td style={{ padding: '13px 18px', color: 'var(--text-primary)', fontSize: '13px', fontWeight: 500 }}>
                                    <span style={truncate} title={cert.label}>{cert.label}</span>
                                  </td>
                                  <td className="mono" style={{ padding: '13px 18px', color: 'var(--text-mono)' }}>
                                    <span style={truncate} title={cert.subject_cn || undefined}>{cert.subject_cn || '—'}</span>
                                  </td>
                                  <td className="mono" style={{ padding: '13px 18px', color: 'var(--text-secondary)' }}>
                                    <span style={truncate} title={cert.issuer_cn || undefined}>{cert.issuer_cn || '—'}</span>
                                  </td>
                                  <td style={{ padding: '13px 18px', color: 'var(--text-secondary)', fontSize: '12.5px' }}>
                                    <span style={truncate}>{fmtDate(cert.valid_from)}</span>
                                  </td>
                                  <td style={{ padding: '13px 18px', fontSize: '12.5px', fontWeight: 500,
                                    color: cert.status === 'expired' ? 'var(--expired)' :
                                           cert.status === 'critical' ? 'var(--critical)' :
                                           cert.status === 'warning' ? 'var(--warning)' : 'var(--text-secondary)',
                                  }}>
                                    <span style={truncate}>{fmtDate(cert.valid_to)}</span>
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
    </div>
  )
}
