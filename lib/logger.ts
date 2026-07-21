/**
 * Persistent file logger. Replaces direct console.* calls so log output
 * survives process restarts and can be rotated/archived by lib/logRotation.ts.
 */
import fs from 'fs'
import path from 'path'

const LOG_DIR = path.join(process.cwd(), 'logs')
export const CURRENT_LOG_PATH = path.join(LOG_DIR, 'app.log')

type Level = 'log' | 'info' | 'warn' | 'error' | 'debug'

function ensureLogDir() {
  if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true })
}

function stringifyArg(arg: unknown): string {
  if (typeof arg === 'string') return arg
  if (arg instanceof Error) return arg.stack || arg.message
  try {
    return JSON.stringify(arg)
  } catch {
    return String(arg)
  }
}

function write(level: Level, args: unknown[]) {
  const line = `[${new Date().toISOString()}] [${level.toUpperCase()}] ${args.map(stringifyArg).join(' ')}\n`

  try {
    ensureLogDir()
    fs.appendFileSync(CURRENT_LOG_PATH, line)
  } catch (err) {
    // Last-resort fallback if the log file itself can't be written.
    console.error('[logger] failed to write to log file:', err)
  }
}

export const logger = {
  log: (...args: unknown[]) => write('log', args),
  info: (...args: unknown[]) => write('info', args),
  warn: (...args: unknown[]) => write('warn', args),
  error: (...args: unknown[]) => write('error', args),
  debug: (...args: unknown[]) => write('debug', args),
}
