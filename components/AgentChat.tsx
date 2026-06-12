'use client'

import { useState, useRef, useEffect } from 'react'
import type { AgentMessage } from '@/lib/agent'

interface ChatMessage {
  role:    'user' | 'assistant'
  content: string
}

const SUGGESTIONS = [
  'Which certs expire in the next 30 days?',
  'Show me all critical or expired certs',
  'Summarise the current state of all endpoints',
  'When was the last renewal detected?',
]

export default function AgentChat() {
  const [open, setOpen]         = useState(false)
  const [input, setInput]       = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [loading, setLoading]   = useState(false)
  const bottomRef               = useRef<HTMLDivElement>(null)
  const inputRef                = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 100)
  }, [open])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, loading])

  const send = async (text?: string) => {
    const q = (text ?? input).trim()
    if (!q || loading) return

    const userMsg: ChatMessage = { role: 'user', content: q }
    const next = [...messages, userMsg]
    setMessages(next)
    setInput('')
    setLoading(true)

    try {
      const res = await fetch('/api/agent', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ messages: next as AgentMessage[] }),
      })
      const data = await res.json()
      setMessages([...next, { role: 'assistant', content: data.response ?? data.error ?? 'No response.' }])
    } catch {
      setMessages([...next, { role: 'assistant', content: 'Request failed — check the server logs.' }])
    } finally {
      setLoading(false)
    }
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
  }

  return (
    <>
      {/* Floating toggle button */}
      <button
        onClick={() => setOpen(!open)}
        style={{
          position: 'fixed', bottom: '24px', right: '24px', zIndex: 60,
          width: '48px', height: '48px', borderRadius: '50%',
          background: open ? 'var(--bg-elevated)' : 'var(--accent)',
          border: `1px solid ${open ? 'var(--border-bright)' : 'transparent'}`,
          color: open ? 'var(--text-secondary)' : '#0a0c0f',
          fontSize: '18px', cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 4px 24px rgba(0,0,0,0.4)',
          transition: 'all 0.2s ease',
        }}
        title={open ? 'Close AI assistant' : 'Open AI assistant'}
      >
        {open ? '✕' : '◈'}
      </button>

      {/* Chat panel */}
      {open && (
        <div className="animate-slide-right" style={{
          position: 'fixed', bottom: '84px', right: '24px', zIndex: 60,
          width: '420px', maxHeight: '560px',
          background: 'var(--bg-surface)', border: '1px solid var(--border-bright)',
          borderRadius: '10px', display: 'flex', flexDirection: 'column',
          boxShadow: '0 8px 48px rgba(0,0,0,0.6)', overflow: 'hidden',
        }}>

          {/* Header */}
          <div style={{
            padding: '12px 16px', borderBottom: '1px solid var(--border)',
            display: 'flex', alignItems: 'center', gap: '10px',
          }}>
            <div style={{
              width: '28px', height: '28px', borderRadius: '50%',
              background: 'var(--accent-dim)', border: '1px solid rgba(56,189,248,0.3)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: '13px', color: 'var(--accent)',
            }}>◈</div>
            <div>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>
                Cert AI
              </div>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-muted)' }}>
                mTLS certificate assistant
              </div>
            </div>
          </div>

          {/* Messages */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>

            {messages.length === 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <p style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                  Ask me anything about your certificates:
                </p>
                {SUGGESTIONS.map((s) => (
                  <button key={s} onClick={() => send(s)} style={{
                    background: 'var(--bg-elevated)', border: '1px solid var(--border)',
                    borderRadius: '4px', padding: '8px 10px', textAlign: 'left',
                    cursor: 'pointer', color: 'var(--text-secondary)',
                    fontFamily: 'var(--font-mono)', fontSize: '11px',
                    transition: 'border-color 0.15s, color 0.15s',
                  }}
                    onMouseEnter={(e) => { (e.target as HTMLElement).style.borderColor = 'var(--accent)'; (e.target as HTMLElement).style.color = 'var(--accent)' }}
                    onMouseLeave={(e) => { (e.target as HTMLElement).style.borderColor = 'var(--border)'; (e.target as HTMLElement).style.color = 'var(--text-secondary)' }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            {messages.map((m, i) => (
              <div key={i} style={{
                display: 'flex',
                justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start',
              }}>
                <div style={{
                  maxWidth: '90%', padding: '9px 12px', borderRadius: '6px',
                  fontFamily: m.role === 'assistant' ? 'var(--font-sans)' : 'var(--font-mono)',
                  fontSize: m.role === 'assistant' ? '13px' : '12px',
                  lineHeight: 1.6,
                  background: m.role === 'user' ? 'var(--accent-dim)' : 'var(--bg-elevated)',
                  border: `1px solid ${m.role === 'user' ? 'rgba(56,189,248,0.25)' : 'var(--border)'}`,
                  color: m.role === 'user' ? 'var(--accent)' : 'var(--text-primary)',
                  whiteSpace: 'pre-wrap',
                }}>
                  {m.content}
                </div>
              </div>
            ))}

            {loading && (
              <div style={{ display: 'flex', gap: '4px', padding: '4px 0' }}>
                {[0,1,2].map((i) => (
                  <div key={i} style={{
                    width: '6px', height: '6px', borderRadius: '50%', background: 'var(--accent)',
                    animation: `blink 1.2s ease-in-out ${i * 0.2}s infinite`,
                  }} />
                ))}
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {/* Input */}
          <div style={{ padding: '12px 16px', borderTop: '1px solid var(--border)', display: 'flex', gap: '8px' }}>
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKey}
              placeholder="Ask about certs…"
              disabled={loading}
              style={{
                flex: 1, padding: '8px 10px',
                background: 'var(--bg-elevated)', border: '1px solid var(--border)',
                borderRadius: '4px', color: 'var(--text-primary)',
                fontFamily: 'var(--font-mono)', fontSize: '12px', outline: 'none',
                opacity: loading ? 0.6 : 1,
              }}
            />
            <button
              onClick={() => send()}
              disabled={!input.trim() || loading}
              style={{
                padding: '8px 14px', borderRadius: '4px',
                background: input.trim() && !loading ? 'var(--accent)' : 'var(--bg-elevated)',
                border: '1px solid var(--border)',
                color: input.trim() && !loading ? '#0a0c0f' : 'var(--text-muted)',
                fontFamily: 'var(--font-mono)', fontSize: '12px', fontWeight: 600,
                cursor: input.trim() && !loading ? 'pointer' : 'default',
                transition: 'all 0.15s',
              }}
            >
              →
            </button>
          </div>
        </div>
      )}
    </>
  )
}
