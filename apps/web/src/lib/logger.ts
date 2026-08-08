// Client-side logger — batches entries and ships them to the API every 5s or on page unload.

type LogLevel = 'debug' | 'info' | 'warn' | 'error'

interface LogEntry {
  level: LogLevel
  message: string
  data?: unknown
  timestamp: string
  page: string
  userAgent: string
}

const FLUSH_INTERVAL = 5000
const API_URL = '/logs/client'

let queue: LogEntry[] = []
let timer: ReturnType<typeof setInterval> | null = null

function entry(level: LogLevel, message: string, data?: unknown): LogEntry {
  return {
    level,
    message,
    data,
    timestamp: new Date().toISOString(),
    page: window.location.pathname,
    userAgent: navigator.userAgent,
  }
}

async function flush() {
  if (queue.length === 0) return
  const batch = queue.splice(0)
  try {
    await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ entries: batch }),
      keepalive: true, // survives page unload
    })
  } catch {
    // silently drop — logging must never break the app
  }
}

export const logger = {
  debug(message: string, data?: unknown) { queue.push(entry('debug', message, data)) },
  info(message: string, data?: unknown) { queue.push(entry('info', message, data)) },
  warn(message: string, data?: unknown) { queue.push(entry('warn', message, data)) },
  error(message: string, data?: unknown) { queue.push(entry('error', message, data)) },
}

export function initLogger() {
  // Periodic flush
  timer = setInterval(flush, FLUSH_INTERVAL)

  // Flush before page leaves
  window.addEventListener('beforeunload', () => {
    if (timer) clearInterval(timer)
    flush()
  })
  window.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush()
  })

  // Capture unhandled JS errors
  window.addEventListener('error', (e) => {
    logger.error('Unhandled error', {
      message: e.message,
      filename: e.filename,
      lineno: e.lineno,
      colno: e.colno,
      stack: e.error?.stack,
    })
    flush()
  })

  // Capture unhandled promise rejections
  window.addEventListener('unhandledrejection', (e) => {
    const reason = e.reason instanceof Error
      ? { message: e.reason.message, stack: e.reason.stack }
      : e.reason
    logger.error('Unhandled promise rejection', { reason })
    flush()
  })
}
