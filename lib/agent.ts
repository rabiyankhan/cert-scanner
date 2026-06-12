import Anthropic from '@anthropic-ai/sdk'
import { listCurrentCerts, getCertHistory } from './db'
import { runAllChecksForEndpoint } from './runCheck'
import { certStatus, daysLeft } from './scheduleCalc'
import endpoints from '../config/endpoints.json'
import type { EndpointConfig } from './types'

const client = new Anthropic()

const SYSTEM_PROMPT = `You are a certificate monitoring assistant for an mTLS infrastructure team.
You have access to tools to query certificate records and trigger scans.
When asked about certificates, always use the tools to get current data — never guess or make up values.
Be concise and specific. Flag expiry risks proactively. Format dates as DD Mon YYYY.
When listing certs, group by status: critical/expired first, then warning, then valid.`

const tools: Anthropic.Tool[] = [
  {
    name: 'list_all_certs',
    description: 'Returns all current certificate records across all endpoints, including status, days to expiry, subject CN, issuer, and next scheduled check.',
    input_schema: { type: 'object' as const, properties: {}, required: [] },
  },
  {
    name: 'get_cert_history',
    description: 'Returns the full renewal history for a specific endpoint.',
    input_schema: {
      type: 'object' as const,
      properties: {
        endpoint_id: { type: 'string', description: 'The endpoint id, e.g. "bank-a-prod"' },
      },
      required: ['endpoint_id'],
    },
  },
  {
    name: 'scan_endpoint',
    description: 'Triggers an immediate TLS scan for a specific endpoint, bypassing the schedule.',
    input_schema: {
      type: 'object' as const,
      properties: {
        endpoint_id: { type: 'string', description: 'The endpoint id to scan immediately' },
      },
      required: ['endpoint_id'],
    },
  },
  {
    name: 'list_endpoints',
    description: 'Returns the list of configured endpoints with their IDs, labels, and server URLs.',
    input_schema: { type: 'object' as const, properties: {}, required: [] },
  },
]

async function executeTool(name: string, input: Record<string, string>): Promise<string> {
  switch (name) {
    case 'list_all_certs': {
      const certs = await listCurrentCerts()
      if (certs.length === 0) return 'No certificate records found. Run a scan first.'
      const enriched = certs.map((c) => ({
        endpoint_id:   c.endpoint_id,
        cert_type:     c.cert_type,
        subject_cn:    c.subject_cn,
        issuer_cn:     c.issuer_cn,
        issuer_o:      c.issuer_o,
        valid_from:    c.valid_from,
        valid_to:      c.valid_to,
        days_left:     daysLeft(c.valid_to),
        status:        certStatus(c.valid_to),
        last_scanned:  c.last_scanned,
        next_check_at: c.next_check_at,
        fingerprint:   c.fingerprint.slice(0, 16) + '...',
      }))
      return JSON.stringify(enriched, null, 2)
    }
    case 'get_cert_history': {
      const history = await getCertHistory(input.endpoint_id)
      if (history.length === 0) return `No history found for endpoint: ${input.endpoint_id}`
      return JSON.stringify(history.map((c) => ({
        cert_type:   c.cert_type,
        subject_cn:  c.subject_cn,
        valid_from:  c.valid_from,
        valid_to:    c.valid_to,
        fingerprint: c.fingerprint.slice(0, 16) + '...',
        detected_at: c.detected_at,
        is_current:  c.is_current,
      })), null, 2)
    }
    case 'scan_endpoint': {
      const endpoint = (endpoints as EndpointConfig[]).find((e) => e.id === input.endpoint_id)
      if (!endpoint) return `Unknown endpoint_id: ${input.endpoint_id}`
      const results = await runAllChecksForEndpoint(endpoint)
      return JSON.stringify(results, null, 2)
    }
    case 'list_endpoints': {
      return JSON.stringify((endpoints as EndpointConfig[]).map((e) => ({
        id: e.id, label: e.label, url: e.serverUrl, has_client_cert: !!e.clientCertGithubPath,
      })), null, 2)
    }
    default:
      return `Unknown tool: ${name}`
  }
}

export interface AgentMessage {
  role: 'user' | 'assistant'
  content: string
}

export async function runAgent(messages: AgentMessage[]): Promise<string> {
  const apiMessages: Anthropic.MessageParam[] = messages.map((m) => ({
    role: m.role,
    content: m.content,
  }))

  while (true) {
    const response = await client.messages.create({
      model:    'claude-sonnet-4-20250514',
      max_tokens: 1024,
      system:   SYSTEM_PROMPT,
      tools,
      messages: apiMessages,
    })

    const toolUseBlocks = response.content.filter(
      (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use'
    )

    if (toolUseBlocks.length === 0 || response.stop_reason === 'end_turn') {
      const textBlock = response.content.find(
        (b): b is Anthropic.TextBlock => b.type === 'text'
      )
      return textBlock?.text ?? 'No response generated.'
    }

    apiMessages.push({ role: 'assistant', content: response.content })

    const toolResults: Anthropic.ToolResultBlockParam[] = await Promise.all(
      toolUseBlocks.map(async (block) => ({
        type:        'tool_result' as const,
        tool_use_id: block.id,
        content:     await executeTool(block.name, block.input as Record<string, string>),
      }))
    )

    apiMessages.push({ role: 'user', content: toolResults })
  }
}
