import type { DbCalendarEvent, DbReminder } from '@family/db'

function formatDt(dateStr: string, allDay = false): string {
  const date = new Date(dateStr)
  if (allDay) {
    return date.toISOString().slice(0, 10).replace(/-/g, '')
  }
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
}

function escapeIcal(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')
}

export function eventToIcal(event: DbCalendarEvent): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Family//Family Calendar//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${event.ical_uid}@family`,
    `DTSTAMP:${formatDt(event.updated_at)}`,
    event.all_day ? `DTSTART;VALUE=DATE:${formatDt(event.start, true)}` : `DTSTART:${formatDt(event.start)}`,
    event.all_day ? `DTEND;VALUE=DATE:${formatDt(event.end, true)}` : `DTEND:${formatDt(event.end)}`,
    `SUMMARY:${escapeIcal(event.title)}`,
  ]
  if (event.description) lines.push(`DESCRIPTION:${escapeIcal(event.description)}`)
  if (event.location) lines.push(`LOCATION:${escapeIcal(event.location)}`)
  if (event.recurrence) lines.push(`RRULE:${event.recurrence}`)
  lines.push('END:VEVENT', 'END:VCALENDAR')
  return lines.join('\r\n')
}

export function reminderToIcal(reminder: DbReminder): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Family//Family Reminders//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VTODO',
    `UID:${reminder.ical_uid}@family`,
    `DTSTAMP:${formatDt(reminder.updated_at)}`,
    `SUMMARY:${escapeIcal(reminder.title)}`,
  ]
  if (reminder.notes) lines.push(`DESCRIPTION:${escapeIcal(reminder.notes)}`)
  if (reminder.due_at) lines.push(`DUE:${formatDt(reminder.due_at)}`)
  lines.push(`STATUS:${reminder.done ? 'COMPLETED' : 'NEEDS-ACTION'}`)
  if (reminder.done_at) lines.push(`COMPLETED:${formatDt(reminder.done_at)}`)
  lines.push('END:VTODO', 'END:VCALENDAR')
  return lines.join('\r\n')
}

function icalGet(ical: string, key: string): string | undefined {
  const match = ical.match(new RegExp(`^${key}[;:][^\r\n]*`, 'm'))
  if (!match) return undefined
  const line = match[0]
  return line.slice(line.indexOf(':') + 1).replace(/\\n/g, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';')
}

// Extract the TZID parameter from a property line like "DTSTART;TZID=Australia/Sydney:..."
function icalGetTzid(ical: string, key: string): string | undefined {
  const match = ical.match(new RegExp(`^${key}[^\r\n]*?TZID=([^;:]+)`, 'm'))
  return match?.[1]?.trim()
}

// Convert a local datetime string in a given IANA timezone to a UTC ISO string.
// Uses the Intl "reciprocal" method: treat the local time as UTC, find what the
// target timezone reads for that UTC moment, then adjust by the difference.
function localToUtcIso(localStr: string, tzid: string): string {
  // Normalize compact form "20260805T090000" → indices-based parse
  const s = localStr.replace(/[:-]/g, '')
  const tIdx = s.indexOf('T')
  const datePart = tIdx === -1 ? s : s.slice(0, tIdx)
  const timePart = tIdx === -1 ? '' : s.slice(tIdx + 1)
  const year = parseInt(datePart.slice(0, 4))
  const month = parseInt(datePart.slice(4, 6)) - 1
  const day = parseInt(datePart.slice(6, 8))
  const hour = timePart ? parseInt(timePart.slice(0, 2) || '0') : 0
  const min = timePart ? parseInt(timePart.slice(2, 4) || '0') : 0
  const sec = timePart ? parseInt(timePart.slice(4, 6) || '0') : 0

  // Initial guess: treat local time as UTC
  const guess = new Date(Date.UTC(year, month, day, hour, min, sec))

  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tzid,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  })

  function localMsAt(utcDate: Date): number {
    const parts = Object.fromEntries(fmt.formatToParts(utcDate).map((p) => [p.type, p.value]))
    const h = parts['hour'] === '24' ? 0 : parseInt(parts['hour']!)
    return Date.UTC(
      parseInt(parts['year']!), parseInt(parts['month']!) - 1, parseInt(parts['day']!),
      h, parseInt(parts['minute']!), parseInt(parts['second']!),
    )
  }

  // offset = (UTC ms of guess) - (UTC ms that represents what the tz clock reads at guess)
  const offset = guess.getTime() - localMsAt(guess)
  return new Date(guess.getTime() + offset).toISOString()
}

function parseIcalDate(raw?: string, tzid?: string): string | undefined {
  if (!raw) return undefined
  const isUtc = raw.endsWith('Z')
  const clean = raw.replace(/[:-]/g, '')
  // All-day date (8 digits, no time component): no timezone conversion
  if (clean.length === 8 || (clean.startsWith('0') === false && !clean.includes('T') && clean.length <= 8)) {
    const d = clean.slice(0, 8)
    return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T00:00:00.000Z`
  }
  // UTC timestamp (ends with Z): strip Z, re-format
  if (isUtc || !tzid) {
    const d = clean.replace('T', '').replace('Z', '')
    return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${d.slice(8, 10)}:${d.slice(10, 12)}:${d.slice(12, 14)}.000Z`
  }
  // Local time with TZID: convert to UTC
  try {
    return localToUtcIso(raw, tzid)
  } catch {
    // Unknown timezone — fall back to treating as UTC
    const d = clean.replace('T', '').replace('Z', '')
    return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${d.slice(8, 10)}:${d.slice(10, 12)}:${d.slice(12, 14)}.000Z`
  }
}

export function parseIcalEvent(ical: string): Partial<Pick<DbCalendarEvent, 'title' | 'description' | 'location' | 'start' | 'end' | 'all_day' | 'recurrence' | 'ical_uid'>> {
  const dtstart = icalGet(ical, 'DTSTART')
  const dtend = icalGet(ical, 'DTEND')
  const startTzid = icalGetTzid(ical, 'DTSTART')
  const endTzid = icalGetTzid(ical, 'DTEND')
  const uid = icalGet(ical, 'UID')

  return {
    title: icalGet(ical, 'SUMMARY') ?? 'Untitled',
    description: icalGet(ical, 'DESCRIPTION') ?? null,
    location: icalGet(ical, 'LOCATION') ?? null,
    start: parseIcalDate(dtstart, startTzid) ?? new Date().toISOString(),
    end: parseIcalDate(dtend, endTzid) ?? new Date().toISOString(),
    all_day: dtstart && !dtstart.includes('T') ? 1 : 0,
    recurrence: icalGet(ical, 'RRULE') ?? null,
    ical_uid: uid ? uid.replace('@family', '') : undefined,
  }
}

export function parseIcalTodo(ical: string): Partial<Pick<DbReminder, 'title' | 'notes' | 'due_at' | 'done' | 'done_at' | 'ical_uid'>> {
  const uid = icalGet(ical, 'UID')
  const status = icalGet(ical, 'STATUS')
  const done = status === 'COMPLETED'

  return {
    title: icalGet(ical, 'SUMMARY') ?? 'Untitled',
    notes: icalGet(ical, 'DESCRIPTION') ?? null,
    due_at: parseIcalDate(icalGet(ical, 'DUE')) ?? null,
    done: done ? 1 : 0,
    done_at: done ? (parseIcalDate(icalGet(ical, 'COMPLETED')) ?? null) : null,
    ical_uid: uid ? uid.replace('@family', '') : undefined,
  }
}
