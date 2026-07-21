'use client'

import { useSyncExternalStore } from 'react'

type Theme = 'light' | 'dark'

const listeners = new Set<() => void>()

function getSnapshot(): Theme {
  return (document.documentElement.dataset.theme as Theme) || 'dark'
}

// Matches the fallback the theme-init script and CSS default use, so there's nothing to reconcile once hydrated.
function getServerSnapshot(): Theme {
  return 'dark'
}

function subscribe(callback: () => void) {
  listeners.add(callback)
  return () => listeners.delete(callback)
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  localStorage.setItem('theme', theme)
  listeners.forEach((cb) => cb())
}

export default function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)

  const toggle = () => applyTheme(theme === 'dark' ? 'light' : 'dark')

  return (
    <button
      onClick={toggle}
      title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      style={{
        width: '32px', height: '32px', borderRadius: 'var(--radius-full)',
        background: 'var(--bg-elevated)', border: '1px solid var(--border)',
        color: 'var(--text-secondary)', cursor: 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: '15px', flexShrink: 0, transition: 'all 0.15s ease',
      }}
    >
      {theme === 'dark' ? '☀' : '☾'}
    </button>
  )
}
