import { NextResponse } from 'next/server'
import { runAgent } from '@/lib/agent'
import { logger } from '@/lib/logger'
import type { AgentMessage } from '@/lib/agent'

/**
 * POST /api/agent
 *
 * Body:
 *   {
 *     "messages": [
 *       { "role": "user", "content": "Which certs expire in the next 30 days?" }
 *     ]
 *   }
 *
 * Supports multi-turn conversation — pass the full message history each time.
 * The agent calls tools internally (list_all_certs, scan_endpoint, etc.)
 * and returns a final natural language response.
 */
export async function POST(req: Request) {
  let messages: AgentMessage[]

  try {
    const body = await req.json()
    messages = body?.messages

    if (!Array.isArray(messages) || messages.length === 0) {
      return NextResponse.json(
        { error: 'messages array is required and must not be empty' },
        { status: 400 }
      )
    }

    // Validate message shape
    for (const m of messages) {
      if (!m.role || !m.content || !['user', 'assistant'].includes(m.role)) {
        return NextResponse.json(
          { error: 'Each message must have role ("user"|"assistant") and content (string)' },
          { status: 400 }
        )
      }
    }

    // Last message must be from the user
    if (messages[messages.length - 1].role !== 'user') {
      return NextResponse.json(
        { error: 'Last message must be from user' },
        { status: 400 }
      )
    }
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  try {
    const response = await runAgent(messages)
    return NextResponse.json({ response })
  } catch (err) {
    logger.error('[POST /api/agent]', err)
    return NextResponse.json(
      { error: 'Agent request failed', detail: (err as Error).message },
      { status: 500 }
    )
  }
}
