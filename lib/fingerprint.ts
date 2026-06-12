import { createHash } from 'crypto'

/**
 * Computes the SHA-256 fingerprint of a certificate's DER-encoded bytes.
 * This is the canonical change-detection key — two certs with the same
 * fingerprint are identical. Any renewal produces a different fingerprint.
 */
export function computeFingerprint(derBuffer: Buffer): string {
  return createHash('sha256').update(derBuffer).digest('hex')
}

/** Convenience: format fingerprint as colon-separated pairs for display */
export function formatFingerprint(hex: string): string {
  return hex.toUpperCase().match(/.{2}/g)?.join(':') ?? hex
}
