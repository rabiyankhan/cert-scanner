/**
 * Background housekeeping for logs/app.log:
 *  - rotate the active log to a timestamped backup every 24h
 *  - gzip backups once they're older than 48h
 *  - delete gzipped backups once they're older than 7 days
 *
 * Runs on an hourly tick so each condition is caught soon after it's due.
 */
import fs from 'fs'
import path from 'path'
import zlib from 'zlib'
import { CURRENT_LOG_PATH } from './logger'

const LOG_DIR = path.dirname(CURRENT_LOG_PATH)
const STATE_PATH = path.join(LOG_DIR, '.rotation-state.json')

const ROTATE_INTERVAL_MS = 24 * 60 * 60 * 1000 // rotate current log every 24h
const ZIP_AFTER_MS = 48 * 60 * 60 * 1000       // gzip backups older than 48h
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000   // delete gzipped backups older than 7 days
const CHECK_INTERVAL_MS = 60 * 60 * 1000       // housekeeping tick

interface RotationState {
  lastRotation: number
}

function readState(): RotationState {
  try {
    return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'))
  } catch {
    return { lastRotation: Date.now() }
  }
}

function writeState(state: RotationState) {
  fs.writeFileSync(STATE_PATH, JSON.stringify(state))
}

function timestampForFilename(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-')
}

// Backs up the current log file with a timestamped name and starts a fresh one.
function rotateIfDue() {
  const state = readState()
  const now = Date.now()
  if (now - state.lastRotation < ROTATE_INTERVAL_MS) return

  if (fs.existsSync(CURRENT_LOG_PATH)) {
    const backupPath = path.join(LOG_DIR, `app-${timestampForFilename(new Date())}.log`)
    fs.renameSync(CURRENT_LOG_PATH, backupPath)
  }

  writeState({ lastRotation: now })
}

// Compresses backup logs (app-*.log) older than 48h into .gz and removes the plain copy.
function zipOldBackups() {
  const now = Date.now()
  for (const file of fs.readdirSync(LOG_DIR)) {
    if (!file.endsWith('.log') || file === 'app.log') continue

    const filePath = path.join(LOG_DIR, file)
    const { mtimeMs } = fs.statSync(filePath)
    if (now - mtimeMs < ZIP_AFTER_MS) continue

    const compressed = zlib.gzipSync(fs.readFileSync(filePath))
    fs.writeFileSync(`${filePath}.gz`, compressed)
    fs.unlinkSync(filePath)
  }
}

// Deletes gzipped backups once they're older than the 7-day retention window.
function deleteExpiredZips() {
  const now = Date.now()
  for (const file of fs.readdirSync(LOG_DIR)) {
    if (!file.endsWith('.gz')) continue

    const filePath = path.join(LOG_DIR, file)
    const { mtimeMs } = fs.statSync(filePath)
    if (now - mtimeMs >= RETENTION_MS) fs.unlinkSync(filePath)
  }
}

function runHousekeeping() {
  try {
    if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true })
    rotateIfDue()
    zipOldBackups()
    deleteExpiredZips()
  } catch (err) {
    console.error('[logRotation] housekeeping failed:', err)
  }
}

let started = false

export function startLogRotation() {
  if (started) return
  started = true
  runHousekeeping()
  setInterval(runHousekeeping, CHECK_INTERVAL_MS)
}
