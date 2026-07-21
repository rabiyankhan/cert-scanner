'use client'

import { useState, useEffect, useCallback } from 'react'
import CertTable    from '@/components/CertTable'
import CertDetail   from '@/components/CertDetail'
import AgentChat    from '@/components/AgentChat'
import ThemeToggle  from '@/components/ThemeToggle'
import type { CertRecordWithMeta } from '@/lib/types'

function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

export default function DashboardPage() {
  const [certs,        setCerts]        = useState<CertRecordWithMeta[]>([])
  const [selectedCert, setSelectedCert] = useState<CertRecordWithMeta | null>(null)
  const [loading,      setLoading]      = useState(true)
  const [scanning,     setScanning]     = useState(false)
  const [lastRefresh,  setLastRefresh]  = useState<string | null>(null)
  const [scanResult,   setScanResult]   = useState<{ changed: number; scanned: number } | null>(null)
  const [error,        setError]        = useState<string | null>(null)

  const fetchCerts = useCallback(async () => {
    try {
      const res  = await fetch('/api/certs')
      const data = await res.json()
      setCerts(data.certs ?? [])
      setLastRefresh(new Date().toISOString())
      setError(null)
    } catch {
      setError('Failed to fetch certificate data')
    } finally {
      setLoading(false)
    }
  }, [])

  // Initial load + auto-refresh every 5 minutes
  useEffect(() => {
    fetchCerts()
    const interval = setInterval(fetchCerts, 5 * 60 * 1000)
    return () => clearInterval(interval)
  }, [fetchCerts])

  const handleScanAll = async () => {
    setScanning(true)
    setScanResult(null)
    try {
      const res  = await fetch('/api/scan', { method: 'POST' })
      const data = await res.json()
      setScanResult({ changed: data.changed, scanned: data.scanned })
      await fetchCerts()
    } catch {
      setError('Scan failed — check server logs')
    } finally {
      setScanning(false)
    }
  }

  const handleScanOne = async (endpointId: string) => {
    setScanning(true)
    try {
      await fetch('/api/scan', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ endpoint_id: endpointId }),
      })
      await fetchCerts()
    } finally {
      setScanning(false)
    }
  }

  // Summary counts
  const counts = {
    expired:  certs.filter((c) => c.status === 'expired').length,
    critical: certs.filter((c) => c.status === 'critical').length,
    warning:  certs.filter((c) => c.status === 'warning').length,
    valid:    certs.filter((c) => c.status === 'valid').length,
  }
  const hasAlerts = counts.expired + counts.critical > 0

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-base)', display: 'flex', flexDirection: 'column' }}>

      {/* Top nav */}
      <header style={{
        borderBottom: '1px solid var(--border)',
        background: 'var(--bg-surface)',
        padding: '0 28px',
        display: 'flex', alignItems: 'center', gap: '20px', height: '60px',
        position: 'sticky', top: 0, zIndex: 30,
      }}>
        {/* Logo */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{
            width: '30px', height: '30px', borderRadius: 'var(--radius-sm)',
            background: 'var(--accent)', color: 'var(--accent-fg)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: '15px', fontWeight: 700,
          }}>⬡</div>
          <span style={{ fontSize: '14px', fontWeight: 700, letterSpacing: '-0.01em', color: 'var(--text-primary)' }}>
            Cert Scanner
          </span>
          <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 500 }}>
            mTLS Monitor
          </span>
        </div>

        {/* Alert ticker */}
        {hasAlerts && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: '8px',
            padding: '5px 12px', borderRadius: 'var(--radius-full)',
            background: 'var(--critical-bg)', border: '1px solid var(--critical-border)',
          }}>
            <span className="pulse-critical" style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--critical)', display: 'inline-block' }} />
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--critical)' }}>
              {counts.expired > 0 && `${counts.expired} expired`}
              {counts.expired > 0 && counts.critical > 0 && '  ·  '}
              {counts.critical > 0 && `${counts.critical} critical`}
            </span>
          </div>
        )}

        {/* Spacer */}
        <div style={{ flex: 1 }} />

        {/* Last refresh */}
        {lastRefresh && (
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            refreshed {fmtTime(lastRefresh)}
          </span>
        )}

        {/* Scan result toast */}
        {scanResult && (
          <span style={{
            fontSize: '12px', fontWeight: 500,
            color: scanResult.changed > 0 ? 'var(--warning)' : 'var(--valid)',
          }}>
            {scanResult.changed > 0
              ? `⚑ ${scanResult.changed} cert${scanResult.changed > 1 ? 's' : ''} changed`
              : `✓ ${scanResult.scanned} scanned — no changes`}
          </span>
        )}

        {/* Scan all button */}
        <button
          onClick={handleScanAll}
          disabled={scanning}
          style={{
            padding: '8px 18px', borderRadius: 'var(--radius-full)',
            background: scanning ? 'var(--bg-elevated)' : 'var(--accent)',
            border: `1px solid ${scanning ? 'var(--border)' : 'var(--accent)'}`,
            color: scanning ? 'var(--text-muted)' : 'var(--accent-fg)',
            fontSize: '12px', fontWeight: 600,
            cursor: scanning ? 'default' : 'pointer',
            transition: 'all 0.15s', boxShadow: scanning ? 'none' : 'var(--shadow-sm)',
          }}
        >
          {scanning ? 'Scanning…' : '⟳  Scan all'}
        </button>

        <ThemeToggle />
      </header>

      {/* Stat bar */}
      <div style={{
        display: 'flex', gap: '14px',
        padding: '20px 28px 4px',
      }}>
        {([
          { label: 'Total certs', value: certs.length, color: 'var(--text-primary)' },
          { label: 'Valid',       value: counts.valid,    color: 'var(--valid)'    },
          { label: 'Warning',     value: counts.warning,  color: 'var(--warning)'  },
          { label: 'Critical',    value: counts.critical, color: 'var(--critical)' },
          { label: 'Expired',     value: counts.expired,  color: 'var(--expired)'  },
        ] as const).map(({ label, value, color }) => (
          <div key={label} style={{
            flex: 1, padding: '16px 20px',
            background: 'var(--bg-surface)', border: '1px solid var(--border)',
            borderRadius: 'var(--radius-lg)', boxShadow: 'var(--shadow-sm)',
            display: 'flex', flexDirection: 'column', gap: '6px',
          }}>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 500 }}>
              {label}
            </span>
            <span style={{ fontSize: '26px', fontWeight: 700, color, lineHeight: 1, letterSpacing: '-0.02em' }}>
              {loading ? '—' : value}
            </span>
          </div>
        ))}
      </div>

      {/* Main content */}
      <main style={{ flex: 1, padding: '20px 28px 28px', display: 'flex', flexDirection: 'column', gap: '16px' }}>

        {error && (
          <div style={{
            padding: '12px 16px', borderRadius: 'var(--radius-md)',
            background: 'var(--critical-bg)', border: '1px solid var(--critical-border)',
            fontSize: '13px', fontWeight: 500, color: 'var(--critical)',
          }}>
            ⚠ {error}
          </div>
        )}

        {loading ? (
          <div style={{
            flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: 'var(--text-muted)', fontSize: '13px', gap: '10px',
          }}>
            <span style={{ animation: 'blink 1s ease-in-out infinite' }}>◈</span>
            Initialising…
          </div>
        ) : (
          <div className="animate-fade-in">
            <CertTable
              certs={certs}
              onSelectCert={setSelectedCert}
              selectedId={selectedCert?.id ?? null}
              isScanning={scanning}
            />
          </div>
        )}
      </main>

      {/* Detail drawer */}
      <CertDetail
        cert={selectedCert}
        onClose={() => setSelectedCert(null)}
      />

      {/* AI chat */}
      <AgentChat />
    </div>
  )
}
