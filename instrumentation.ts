/**
 * Next.js instrumentation hook — runs once when the server starts.
 * Initialises the Postgres schema and starts the background scheduler.
 * Only runs in the Node.js runtime (not edge), so DB and cron are safe.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { initDb }          = await import('./lib/db')
    const { startScheduler }  = await import('./lib/scheduler')
    const { startLogRotation } = await import('./lib/logRotation')
    const { logger }          = await import('./lib/logger')

    startLogRotation()

    try {
      await initDb()
      logger.log('[startup] Postgres schema ready')
    } catch (err) {
      logger.error('[startup] DB init failed:', err)
    }

    startScheduler()
  }
}
