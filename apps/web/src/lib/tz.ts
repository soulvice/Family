import { TZDate } from '@date-fns/tz'
import { format, parseISO } from 'date-fns'

export function toTzDate(date: Date | string, timezone: string): TZDate {
  const d = typeof date === 'string' ? parseISO(date) : date
  return new TZDate(d, timezone)
}

export function formatInTz(date: Date | string, pattern: string, timezone: string): string {
  return format(toTzDate(date, timezone), pattern)
}
