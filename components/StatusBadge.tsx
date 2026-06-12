'use client'

import type { CertStatus } from '@/lib/types'

interface Props {
  status: CertStatus
  daysLeft: number
  compact?: boolean
}

const config: Record<CertStatus, { label: string; color: string; bg: string; border: string }> = {
  valid:    { label: 'VALID',    color: 'var(--valid)',    bg: 'var(--valid-bg)',    border: 'var(--valid-border)'    },
  warning:  { label: 'WARNING',  color: 'var(--warning)',  bg: 'var(--warning-bg)',  border: 'var(--warning-border)'  },
  critical: { label: 'CRITICAL', color: 'var(--critical)', bg: 'var(--critical-bg)', border: 'var(--critical-border)' },
  expired:  { label: 'EXPIRED',  color: 'var(--expired)',  bg: 'var(--expired-bg)',  border: 'var(--expired-border)'  },
}

export default function StatusBadge({ status, daysLeft, compact = false }: Props) {
  const c         = config[status]
  const isPulsing = status === 'critical' || status === 'expired'

  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: '6px',
      padding: compact ? '2px 7px' : '3px 9px', borderRadius: '3px',
      border: `1px solid ${c.border}`, background: c.bg, color: c.color,
      fontFamily: 'var(--font-mono)', fontSize: compact ? '10px' : '11px',
      fontWeight: 600, letterSpacing: '0.06em', whiteSpace: 'nowrap',
    }}>
      <span className={isPulsing ? 'pulse-critical' : ''} style={{
        width: '5px', height: '5px', borderRadius: '50%',
        background: c.color, flexShrink: 0,
      }} />
      {c.label}
      {!compact && daysLeft > 0 && (
        <span style={{ opacity: 0.7, fontWeight: 400 }}>{daysLeft}d</span>
      )}
    </span>
  )
}
