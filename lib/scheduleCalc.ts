import type { CertStatus } from './types'

/**
 * Computes the next check timestamp based on how far away expiry is.
 * Certs with more time get checked less frequently; urgency increases
 * as expiry approaches.
 *
 *  > 90 days  → monthly  (check in 30 days)
 *  30–90 days → weekly   (check in 7 days)
 *  14–30 days → daily    (check in 1 day)
 *  < 14 days  → 6-hourly
 *  expired    → hourly   (alert state, keep checking)
 */
export function nextCheckDate(validTo: string): Date {
  const now      = Date.now()
  const expiry   = new Date(validTo).getTime()
  const daysLeft = (expiry - now) / 86_400_000

  const addMs = (ms: number) => new Date(now + ms)
  const hours = (n: number)  => n * 3_600_000
  const days  = (n: number)  => n * 86_400_000

  if (daysLeft > 90)  return addMs(days(30))
  if (daysLeft > 30)  return addMs(days(7))
  if (daysLeft > 14)  return addMs(days(1))
  if (daysLeft > 0)   return addMs(hours(6))
  return addMs(hours(1)) // expired — keep alerting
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
