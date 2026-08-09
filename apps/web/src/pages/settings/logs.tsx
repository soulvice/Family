import { useState, useEffect, useCallback, useRef } from 'react'
import { useAuth } from '@/contexts/auth-context'
import { Navigate } from 'react-router'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { RefreshCwIcon, DownloadIcon } from 'lucide-react'

type LogLevel = 'debug' | 'info' | 'warn' | 'error'
type Source = 'server' | 'client'

interface LogLine {
  level?: LogLevel | number
  msg?: string
  message?: string
  time?: number | string
  timestamp?: string
  page?: string
  userId?: string
  err?: { message?: string; stack?: string }
  data?: unknown
  raw?: string
  [key: string]: unknown
}

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 }

function resolveLevel(raw: unknown): LogLevel | undefined {
  if (typeof raw === 'string') {
    if (raw === 'debug' || raw === 'info' || raw === 'warn' || raw === 'error') return raw
    return undefined
  }
  if (typeof raw === 'number') {
    if (raw <= 20) return 'debug'
    if (raw <= 30) return 'info'
    if (raw <= 40) return 'warn'
    return 'error'
  }
  return undefined
}

function levelColor(level: LogLevel | undefined): string {
  switch (level) {
    case 'debug': return 'text-muted-foreground'
    case 'info': return 'text-blue-500 dark:text-blue-400'
    case 'warn': return 'text-yellow-500 dark:text-yellow-400'
    case 'error': return 'text-red-500 dark:text-red-400'
    default: return 'text-muted-foreground'
  }
}

function levelBg(level: LogLevel | undefined): string {
  switch (level) {
    case 'debug': return 'bg-muted/50 text-muted-foreground'
    case 'info': return 'bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
    case 'warn': return 'bg-yellow-50 text-yellow-700 dark:bg-yellow-950 dark:text-yellow-300'
    case 'error': return 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300'
    default: return 'bg-muted/50 text-muted-foreground'
  }
}

function formatTime(line: LogLine): string {
  const raw = line.time ?? line.timestamp
  if (!raw) return ''
  const d = typeof raw === 'number' ? new Date(raw) : new Date(raw)
  return d.toLocaleTimeString(undefined, { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function lineMessage(line: LogLine): string {
  return line.msg ?? line.message ?? line.raw ?? '(no message)'
}

function lineExtra(line: LogLine): string | null {
  const skip = new Set(['level', 'msg', 'message', 'time', 'timestamp', 'page', 'userId', '_source', 'v', 'pid', 'hostname', 'userAgent'])
  const rest = Object.entries(line).filter(([k]) => !skip.has(k))
  if (rest.length === 0) return null
  try { return JSON.stringify(Object.fromEntries(rest), null, 2) } catch { return null }
}

function LogRow({ line }: { line: LogLine }) {
  const [expanded, setExpanded] = useState(false)
  const extra = lineExtra(line)
  const level = resolveLevel(line.level)

  return (
    <div
      className={cn('border-b last:border-0 px-3 py-1.5 cursor-default', extra && 'cursor-pointer hover:bg-muted/40')}
      onClick={() => extra && setExpanded((v) => !v)}
    >
      <div className="flex items-start gap-2 min-w-0">
        <span className="shrink-0 font-mono text-[11px] text-muted-foreground w-16 pt-px">{formatTime(line)}</span>
        <span className={cn('shrink-0 font-mono text-[10px] uppercase font-bold w-10 pt-px', levelColor(level))}>
          {level ?? '?'}
        </span>
        <span className="font-mono text-xs break-all flex-1">{lineMessage(line)}</span>
        {line.page && <span className="shrink-0 text-[10px] text-muted-foreground hidden sm:block truncate max-w-28">{line.page}</span>}
        {extra && <span className="shrink-0 text-[10px] text-muted-foreground">{expanded ? '▲' : '▼'}</span>}
      </div>
      {expanded && extra && (
        <pre className="mt-2 ml-28 text-[11px] font-mono bg-muted/60 rounded p-2 overflow-x-auto whitespace-pre-wrap break-all">
          {extra}
        </pre>
      )}
    </div>
  )
}

async function fetchLines(source: Source, date: string): Promise<LogLine[]> {
  const res = await fetch(`/logs/${source}?date=${date}`, { credentials: 'include' })
  if (!res.ok) return []
  const json = await res.json() as { lines: LogLine[] }
  return json.lines ?? []
}

async function fetchDates(): Promise<string[]> {
  const res = await fetch('/logs/dates', { credentials: 'include' })
  if (!res.ok) return []
  const json = await res.json() as { dates: string[] }
  return json.dates ?? []
}

export function LogsSettingsPage() {
  const { user } = useAuth()
  const isOwner = user?.memberships?.some((m) => m.role === 'OWNER') ?? false

  const [source, setSource] = useState<Source>('server')
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [dates, setDates] = useState<string[]>([])
  const [lines, setLines] = useState<LogLine[]>([])
  const [loading, setLoading] = useState(false)
  const [minLevel, setMinLevel] = useState<LogLevel>('debug')
  const [autoRefresh, setAutoRefresh] = useState(false)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  if (!isOwner) return <Navigate to="/settings" replace />

  const load = useCallback(async () => {
    setLoading(true)
    const [ls, ds] = await Promise.all([fetchLines(source, date), fetchDates()])
    setLines(ls)
    setDates(ds)
    setLoading(false)
  }, [source, date])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (autoRefresh) {
      intervalRef.current = setInterval(load, 5000)
    } else {
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
    return () => { if (intervalRef.current) clearInterval(intervalRef.current) }
  }, [autoRefresh, load])

  const filtered = lines.filter((l) => {
    const lvl = resolveLevel(l.level) ?? 'debug'
    return LEVEL_ORDER[lvl] >= LEVEL_ORDER[minLevel]
  })

  function downloadLogs() {
    const blob = new Blob([lines.map((l) => JSON.stringify(l)).join('\n')], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${date}-${source}.jsonl`
    a.click()
    URL.revokeObjectURL(url)
  }

  const LEVELS: LogLevel[] = ['debug', 'info', 'warn', 'error']

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-semibold">Application Logs</h2>
        <p className="text-sm text-muted-foreground">Server and client logs, rolled daily. Only visible to owners.</p>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Source tabs */}
        <div className="flex rounded-lg border overflow-hidden text-sm">
          {(['server', 'client'] as Source[]).map((s) => (
            <button
              key={s}
              className={cn('px-3 py-1.5 font-medium capitalize transition-colors', source === s ? 'bg-primary text-primary-foreground' : 'bg-background hover:bg-muted')}
              onClick={() => setSource(s)}
            >
              {s}
            </button>
          ))}
        </div>

        {/* Date picker */}
        <select
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="rounded-md border bg-background px-2 py-1.5 text-sm focus:outline-none"
        >
          {dates.includes(date) ? null : <option value={date}>{date}</option>}
          {dates.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>

        {/* Level filter */}
        <div className="flex rounded-lg border overflow-hidden text-xs">
          {LEVELS.map((l) => (
            <button
              key={l}
              className={cn('px-2.5 py-1.5 uppercase font-bold transition-colors', minLevel === l ? levelBg(l) : 'bg-background hover:bg-muted text-muted-foreground')}
              onClick={() => setMinLevel(l)}
            >
              {l}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 ml-auto">
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCwIcon className={cn('size-3.5', loading && 'animate-spin')} />
            Refresh
          </Button>
          <Button
            variant={autoRefresh ? 'default' : 'outline'}
            size="sm"
            onClick={() => setAutoRefresh((v) => !v)}
          >
            Auto
          </Button>
          <Button variant="outline" size="sm" onClick={downloadLogs} disabled={lines.length === 0}>
            <DownloadIcon className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span>{filtered.length} / {lines.length} entries</span>
        {(['error', 'warn', 'info'] as LogLevel[]).map((lvl) => {
          const count = lines.filter((l) => resolveLevel(l.level) === lvl).length
          if (!count) return null
          return <Badge key={lvl} variant="secondary" className={cn('text-[10px] py-0', levelColor(lvl))}>{count} {lvl}</Badge>
        })}
      </div>

      {/* Log table */}
      <div className="rounded-lg border bg-card overflow-auto max-h-[60vh] font-mono">
        {loading && lines.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">Loading…</div>
        ) : filtered.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">No log entries for this date and level.</div>
        ) : (
          <>
            {filtered.map((line, i) => <LogRow key={i} line={line} />)}
            <div ref={bottomRef} />
          </>
        )}
      </div>
    </div>
  )
}
