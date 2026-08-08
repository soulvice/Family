import fs from 'node:fs'
import path from 'node:path'

export const LOG_DIR = process.env.LOG_DIR ?? path.join(process.cwd(), 'logs')
fs.mkdirSync(LOG_DIR, { recursive: true })

function todayStr(): string {
  return new Date().toISOString().slice(0, 10)
}

// Returns the absolute path for today's server log file.
// Fastify uses this as the pino/file transport destination.
export function serverLogFile(date = todayStr()): string {
  return path.join(LOG_DIR, `${date}-server.jsonl`)
}

function clientLogFile(date = todayStr()): string {
  return path.join(LOG_DIR, `${date}-client.jsonl`)
}

export function appendClientLogs(entries: unknown[]): void {
  const lines = entries
    .map((e) => {
      const obj = typeof e === 'object' && e !== null ? e : { raw: e }
      return JSON.stringify({ ...obj, _source: 'client' })
    })
    .join('\n')
  fs.appendFileSync(clientLogFile(), lines + '\n')
}

export function readLogLines(source: 'server' | 'client', date: string): unknown[] {
  const filePath = source === 'server' ? serverLogFile(date) : clientLogFile(date)
  if (!fs.existsSync(filePath)) return []
  return fs
    .readFileSync(filePath, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      try { return JSON.parse(line) } catch { return { raw: line } }
    })
}

export function listLogDates(): string[] {
  const files = fs.readdirSync(LOG_DIR).filter((f) => f.endsWith('.jsonl'))
  const dates = new Set(files.map((f) => f.slice(0, 10)))
  return [...dates].sort().reverse()
}
