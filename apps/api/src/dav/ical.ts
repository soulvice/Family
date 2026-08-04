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

function parseIcalDate(raw?: string): string | undefined {
  if (!raw) return undefined
  const clean = raw.replace(/[:-]/g, '')
  if (clean.length === 8) {
    return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}T00:00:00.000Z`
  }
  const d = clean.replace('T', '').replace('Z', '')
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${d.slice(8, 10)}:${d.slice(10, 12)}:${d.slice(12, 14)}.000Z`
}

export function parseIcalEvent(ical: string): Partial<Pick<DbCalendarEvent, 'title' | 'description' | 'location' | 'start' | 'end' | 'all_day' | 'recurrence' | 'ical_uid'>> {
  const dtstart = icalGet(ical, 'DTSTART')
  const dtend = icalGet(ical, 'DTEND')
  const uid = icalGet(ical, 'UID')

  return {
    title: icalGet(ical, 'SUMMARY') ?? 'Untitled',
    description: icalGet(ical, 'DESCRIPTION') ?? null,
    location: icalGet(ical, 'LOCATION') ?? null,
    start: parseIcalDate(dtstart) ?? new Date().toISOString(),
    end: parseIcalDate(dtend) ?? new Date().toISOString(),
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
