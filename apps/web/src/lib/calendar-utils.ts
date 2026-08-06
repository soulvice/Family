import { format, parseISO, addDays } from 'date-fns'

export interface ParsedRecurrence {
  type: 'daily' | 'weekly' | 'monthly' | 'yearly'
  interval: number
  days: number[] | null
  endDate: string | null
}

export function parseRecurrence(raw: string | null | undefined): ParsedRecurrence | null {
  if (!raw) return null
  try {
    const obj = JSON.parse(raw)
    if (!obj?.type || obj.type === 'none') return null
    return {
      type: obj.type,
      interval: typeof obj.interval === 'number' ? obj.interval : 1,
      days: Array.isArray(obj.days) ? obj.days : null,
      endDate: typeof obj.endDate === 'string' ? obj.endDate : null,
    }
  } catch {
    return null
  }
}

export function nextOccurrence(dateStr: string, rec: ParsedRecurrence): string | null {
  const d = new Date(dateStr + 'T12:00:00Z')
  if (rec.type === 'daily') {
    d.setUTCDate(d.getUTCDate() + rec.interval)
  } else if (rec.type === 'weekly') {
    if (rec.days && rec.days.length > 0 && rec.interval === 1) {
      const sorted = [...rec.days].sort((a, b) => a - b)
      const curDow = d.getUTCDay()
      const next = sorted.find((dow) => dow > curDow) ?? (sorted[0]! + 7)
      d.setUTCDate(d.getUTCDate() + (next - curDow))
    } else {
      d.setUTCDate(d.getUTCDate() + rec.interval * 7)
    }
  } else if (rec.type === 'monthly') {
    d.setUTCMonth(d.getUTCMonth() + rec.interval)
  } else if (rec.type === 'yearly') {
    d.setUTCFullYear(d.getUTCFullYear() + rec.interval)
  } else {
    return null
  }
  const next = d.toISOString().slice(0, 10)
  return next > dateStr ? next : null
}

export interface DashboardEvent {
  id: string
  title: string
  start: string
  end: string
  allDay: boolean
  color: string | null
  calendarLabel: string
  calendarColor: string
}

interface RawEvent {
  id: string
  title: string
  start: string
  end: string
  allDay: boolean
  recurrence: string | null
  exceptions: string | null
  color: string | null
}

interface RawCalendar {
  id: string
  name: string
  color: string
  owner: { id: string; displayName: string } | null
  events: RawEvent[]
}

/**
 * Expand all calendars' events (including recurring series) into a flat list
 * of occurrences within [from, from+days]. Suitable for the dashboard.
 */
export function expandDashboardEvents(calendars: RawCalendar[], days = 14): DashboardEvent[] {
  const now = new Date()
  const fromDate = format(now, 'yyyy-MM-dd')
  const toDate = format(addDays(now, days), 'yyyy-MM-dd')

  const results: DashboardEvent[] = []

  for (const cal of calendars) {
    const label = cal.owner?.displayName ?? cal.name

    for (const ev of cal.events) {
      const evStartDate = ev.start.slice(0, 10)
      const timeStr = ev.start.slice(10) // 'T09:00:00.000Z' or similar
      const durationMs = new Date(ev.end).getTime() - new Date(ev.start).getTime()
      const exceptions = new Set<string>(ev.exceptions ? JSON.parse(ev.exceptions) as string[] : [])
      const rec = parseRecurrence(ev.recurrence)

      if (!rec) {
        if (evStartDate >= fromDate && evStartDate <= toDate) {
          results.push({
            id: ev.id,
            title: ev.title,
            start: ev.start,
            end: ev.end,
            allDay: ev.allDay,
            color: ev.color,
            calendarLabel: label,
            calendarColor: cal.color,
          })
        }
        continue
      }

      // Walk the recurrence series from its base date looking for occurrences in range
      let cur = evStartDate
      let safety = 0
      while (cur <= toDate && safety < 730) {
        safety++
        if (rec.endDate && cur > rec.endDate) break
        if (cur >= fromDate && !exceptions.has(cur)) {
          const instanceStart = cur + timeStr
          const instanceEnd = new Date(new Date(instanceStart).getTime() + durationMs).toISOString()
          results.push({
            id: `${ev.id}::${cur}`,
            title: ev.title,
            start: instanceStart,
            end: instanceEnd,
            allDay: ev.allDay,
            color: ev.color,
            calendarLabel: label,
            calendarColor: cal.color,
          })
        }
        const next = nextOccurrence(cur, rec)
        if (!next) break
        cur = next
      }
    }
  }

  return results.sort((a, b) => a.start.localeCompare(b.start))
}
