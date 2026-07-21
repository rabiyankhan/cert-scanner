import type { NotificationPayload } from './types'
import { logger } from './logger'

/**
 * Dispatches a notification to all configured channels (Slack, webhook).
 * Silently skips any channel whose env var is not set.
 * Errors in one channel do not block the other.
 */
export async function notify(payload: NotificationPayload): Promise<void> {
  await Promise.allSettled([
    notifySlack(payload),
    notifyWebhook(payload),
  ])
}

// ─── Slack ────────────────────────────────────────────────────────────────────

async function notifySlack(payload: NotificationPayload): Promise<void> {
  const url = process.env.SLACK_WEBHOOK_URL
  if (!url) return

  const isRenewed  = payload.event === 'cert.renewed'
  const isCritical = payload.event === 'cert.expiry_critical'
  const colour     = isRenewed ? '#2eb886' : payload.days_left <= 0 ? '#cc0000' : '#e8a838'
  const icon       = isRenewed ? ':white_check_mark:' : ':warning:'

  const title = isRenewed
    ? `${icon} Certificate renewed — ${payload.label}`
    : `${icon} Certificate expiry alert — ${payload.label}`

  const expiryText = payload.days_left <= 0
    ? '*Expired*'
    : `Expires in *${payload.days_left} days* (${formatDate(payload.valid_to)})`

  const body = {
    attachments: [
      {
        color:    colour,
        fallback: title,
        blocks: [
          {
            type: 'section',
            text: { type: 'mrkdwn', text: `*${title}*` },
          },
          {
            type: 'section',
            fields: [
              { type: 'mrkdwn', text: `*Endpoint*\n${payload.label}` },
              { type: 'mrkdwn', text: `*Cert type*\n${payload.cert_type}` },
              { type: 'mrkdwn', text: `*Subject CN*\n${payload.subject_cn}` },
              { type: 'mrkdwn', text: `*Expiry*\n${expiryText}` },
            ],
          },
          ...(isRenewed
            ? [
                {
                  type: 'section',
                  text: {
                    type: 'mrkdwn',
                    text: `Renewal detected at ${formatDate(payload.detected_at)}`,
                  },
                },
              ]
            : []),
        ],
      },
    ],
  }

  const res = await fetch(url, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(body),
  })

  if (!res.ok) {
    logger.error(`[notifier] Slack webhook failed: ${res.status} ${await res.text()}`)
  }
}

// ─── Generic webhook ──────────────────────────────────────────────────────────

async function notifyWebhook(payload: NotificationPayload): Promise<void> {
  const url = process.env.NOTIFICATION_WEBHOOK_URL
  if (!url) return

  const res = await fetch(url, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(payload),
  })

  if (!res.ok) {
    logger.error(`[notifier] Webhook failed: ${res.status} ${await res.text()}`)
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', {
    day:   '2-digit',
    month: 'short',
    year:  'numeric',
  })
}
