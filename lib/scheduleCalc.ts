import type { CertStatus } from './types'

/**
 * Computes the next check timestamp based on how far away expiry is.
 * Certs with more time get checked less frequently; urgency increases
 * as expiry approaches.
 *
 *  > 90 days → monthly (check in 30 days)
 *  30–90 days → weekly  (check in 7 days)
 *  ≤ 30 days  → daily   (check in 1 day) — including expired.
 *
 * Daily is the floor here because the poll job itself only ticks once a
 * day (see lib/scheduler.ts) — a shorter computed interval couldn't
 * actually be honored, so critical/expired certs are checked at most
 * once daily too, same as everything else.
 */
export function nextCheckDate(validTo: string): Date {
  const now      = Date.now()
  const expiry   = new Date(validTo).getTime()
  const daysLeft = (expiry - now) / 86_400_000

  const addMs = (ms: number) => new Date(now + ms)
  const days  = (n: number)  => n * 86_400_000

  if (daysLeft > 90) return addMs(days(30))
  if (daysLeft > 30) return addMs(days(7))
  return addMs(days(1)) // ≤ 30 days, including expired
}

/** Maps days-to-expiry to a display status */
export function certStatus(validTo: string): CertStatus {
  const daysLeft = (new Date(validTo).getTime() - Date.now()) / 86_400_000
  if (daysLeft <= 0)  return 'expired'
  if (daysLeft <= 14) return 'critical'
  if (daysLeft <= 90) return 'warning'
  return 'valid'
}

/** Days remaining until expiry (negative if expired) */
export function daysLeft(validTo: string): number {
  return Math.floor((new Date(validTo).getTime() - Date.now()) / 86_400_000)
}
