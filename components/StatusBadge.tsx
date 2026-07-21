'use client'

import type { CertStatus } from '@/lib/types'

interface Props {
  status: CertStatus
  daysLeft: number
  compact?: boolean
}

const config: Record<CertStatus, { label: string; color: string; bg: string; border: string }> = {
  valid:    { label: 'Valid',    color: 'var(--valid)',    bg: 'var(--valid-bg)',    border: 'var(--valid-border)'    },
  warning:  { label: 'Warning',  color: 'var(--warning)',  bg: 'var(--warning-bg)',  border: 'var(--warning-border)'  },
  critical: { label: 'Critical', color: 'var(--critical)', bg: 'var(--critical-bg)', border: 'var(--critical-border)' },
  expired:  { label: 'Expired',  color: 'var(--expired)',  bg: 'var(--expired-bg)',  border: 'var(--expired-border)'  },
}

export default function StatusBadge({ status, daysLeft, compact = false }: Props) {
  const c         = config[status]
  const isPulsing = status === 'critical' || status === 'expired'

  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: '6px',
      padding: compact ? '3px 9px' : '4px 11px', borderRadius: 'var(--radius-full)',
      border: `1px solid ${c.border}`, background: c.bg, color: c.color,
      fontSize: compact ? '11px' : '12px',
      fontWeight: 600, whiteSpace: 'nowrap',
    }}>
      <span className={isPulsing ? 'pulse-critical' : ''} style={{
        width: '6px', height: '6px', borderRadius: '50%',
        background: c.color, flexShrink: 0,
      }} />
      {c.label}
      {!compact && daysLeft > 0 && (
        <span style={{ opacity: 0.7, fontWeight: 400 }}>{daysLeft}d</span>
      )}
    </span>
  )
}
