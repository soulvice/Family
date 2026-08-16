import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { useQuery, useMutation, useSubscription } from 'urql'
import {
  addMonths, subMonths,
  addWeeks, subWeeks,
  addDays, subDays,
  startOfMonth, endOfMonth,
  startOfWeek, endOfWeek,
  eachDayOfInterval,
  format, parseISO,
  isSameMonth,
  differenceInDays,
} from 'date-fns'
import {
  ChevronLeftIcon, ChevronRightIcon, PlusIcon, Trash2Icon,
  RepeatIcon, MapPinIcon, AlignLeftIcon, XIcon, PencilIcon, CalendarDaysIcon,
  SlidersHorizontalIcon,
} from 'lucide-react'
import {
  Dialog,
  DialogTrigger,
  DialogPopup,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel, FieldError } from '@/components/ui/field'
import { Form } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toastManager } from '@/components/ui/toast'
import { Popover, PopoverPopup } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Drawer, DrawerPopup, DrawerPanel, DrawerHeader, DrawerTitle, DrawerBar,
} from '@/components/ui/drawer'
import {
  ALL_FAMILY_CALENDARS_QUERY,
  CREATE_EVENT_MUTATION,
  UPDATE_EVENT_MUTATION,
  DELETE_EVENT_MUTATION,
  DELETE_OCCURRENCE_MUTATION,
  EVENT_CHANGED_SUBSCRIPTION,
  type GqlCalendar,
  type GqlEvent,
  type GqlEventChangedPayload,
} from '@/lib/gql'
import { useAuth } from '@/contexts/auth-context'
import { DatePicker, DateRangePicker, DateTimePicker } from '@/components/ui/date-picker'
import { ColorPickerPopover } from '@/components/ui/color-picker'
import { cn } from '@/lib/utils'
import { toTzDate, formatInTz } from '@/lib/tz'
import { TZDate, tzOffset } from '@date-fns/tz'
import { useTimezone } from '@/contexts/timezone-context'
import { useIsMobile } from '@/hooks/use-media-query'

// ─── Constants ───────────────────────────────────────────────────────────────

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const HOUR_H = 56       // px per hour in week time grid
const DAY_START = 0     // first hour (midnight)
const DAY_END = 24      // exclusive
const TOTAL_GRID_H = (DAY_END - DAY_START) * HOUR_H
const TIME_COL_W = 52   // px for hour-label gutter
const HOURS = Array.from({ length: DAY_END - DAY_START }, (_, i) => DAY_START + i)
const BAR_H = 20        // height of each multi-day bar row (px)
const DATE_ZONE_H = 28  // height of date-number row in month cells (px)

type ViewMode = 'month' | 'week' | 'day'

// ─── Event date helpers ───────────────────────────────────────────────────────

// Returns { startDate, endDate } as "yyyy-MM-dd" strings in the user's timezone.
// For allDay events the dates are timezone-agnostic (UTC slice). CalDAV stores
// DTEND as an exclusive date at T00:00:00.000Z, so we subtract 1 day to get the
// inclusive end that matches what the UI stores at T23:59:59.999Z.
function getEventDates(ev: ExpandedEvent, tz: string) {
  let startDate: string, endDate: string
  if (ev.allDay) {
    startDate = ev.start.slice(0, 10)
    const rawEnd = ev.end.slice(0, 10)
    // Exclusive CalDAV DTEND is midnight UTC and strictly after start
    if (ev.end.endsWith('T00:00:00.000Z') && rawEnd > startDate) {
      const d = new Date(ev.end)
      d.setUTCDate(d.getUTCDate() - 1)
      endDate = d.toISOString().slice(0, 10)
    } else {
      endDate = rawEnd
    }
  } else {
    startDate = formatInTz(ev.start, 'yyyy-MM-dd', tz)
    endDate = formatInTz(ev.end, 'yyyy-MM-dd', tz)
  }
  return { startDate, endDate, isMultiDay: endDate > startDate }
}

// ─── Recurrence helpers ───────────────────────────────────────────────────────

interface ParsedRecurrence {
  type: 'daily' | 'weekly' | 'monthly' | 'yearly'
  interval: number
  days: number[] | null  // weekday numbers 0=Sun..6=Sat, for weekly
  endDate: string | null
}

function parseRecurrence(raw: string | null | undefined): ParsedRecurrence | null {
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

function serializeRecurrence(rec: Omit<ParsedRecurrence, 'type'> & { type: string }): string | null {
  if (!rec.type || rec.type === 'none') return null
  return JSON.stringify({
    type: rec.type,
    interval: rec.interval,
    days: rec.days,
    endDate: rec.endDate,
  })
}

function nextOccurrence(dateStr: string, rec: ParsedRecurrence): string | null {
  const d = new Date(dateStr + 'T12:00:00Z')
  if (rec.type === 'daily') {
    d.setUTCDate(d.getUTCDate() + rec.interval)
  } else if (rec.type === 'weekly') {
    if (rec.days && rec.days.length > 0 && rec.interval === 1) {
      // Weekly on specific days — find the next matching day of week
      const sorted = [...rec.days].sort((a, b) => a - b)
      const curDow = d.getUTCDay()
      const next = sorted.find((dow) => dow > curDow) ?? (sorted[0]! + 7)
      d.setUTCDate(d.getUTCDate() + (next - curDow))
    } else {
      // Every N weeks (interval ≥ 1, no day-of-week cycling)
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

interface ExpandedEvent extends GqlEvent {
  calendarId: string
  calendarColor: string
  isBirthday?: boolean
}

interface BirthdayMember {
  alias: string | null
  user: { id: string; displayName: string; accentColor: string; birthday: string | null }
}

function generateBirthdayEvents(
  members: BirthdayMember[],
  viewStart: Date,
  viewEnd: Date,
): ExpandedEvent[] {
  const results: ExpandedEvent[] = []
  const startYear = viewStart.getFullYear()
  const endYear = viewEnd.getFullYear()

  for (const m of members) {
    if (!m.user.birthday) continue
    const [yrStr, moStr, dyStr] = m.user.birthday.split('-')
    const birthYear = parseInt(yrStr!, 10)
    const mo = parseInt(moStr!, 10) - 1
    const dy = parseInt(dyStr!, 10)
    const name = m.alias ?? m.user.displayName

    for (let yr = Math.max(startYear, birthYear); yr <= endYear; yr++) {
      const bday = new Date(yr, mo, dy)
      if (bday < viewStart || bday > viewEnd) continue
      const dateStr = format(bday, 'yyyy-MM-dd')
      results.push({
        id: `__birthday__${m.user.id}__${yr}`,
        calendarId: '__birthdays__',
        calendarColor: m.user.accentColor,
        title: `🎂 ${name}'s birthday`,
        description: null,
        location: null,
        start: `${dateStr}T00:00:00.000Z`,
        end: `${dateStr}T00:00:00.000Z`,
        allDay: true,
        recurrence: null,
        exceptions: null,
        color: m.user.accentColor,
        isBirthday: true,
      })
    }
  }
  return results
}

function expandEvents(
  calendars: GqlCalendar[],
  viewStart: Date,
  viewEnd: Date,
  tz: string,
): ExpandedEvent[] {
  const results: ExpandedEvent[] = []
  const rangeStart = formatInTz(viewStart, 'yyyy-MM-dd', tz)
  const rangeEnd = formatInTz(viewEnd, 'yyyy-MM-dd', tz)

  for (const cal of calendars) {
    const calendarColor = cal.owner?.accentColor ?? cal.color

    for (const ev of cal.events) {
      // Extract date in the user's timezone so events land in the correct day column
      const evStartDate = formatInTz(ev.start, 'yyyy-MM-dd', tz)
      const rec = parseRecurrence(ev.recurrence)

      if (!rec) {
        const evEndDate = formatInTz(ev.end, 'yyyy-MM-dd', tz)
        if (evStartDate <= rangeEnd && evEndDate >= rangeStart) {
          results.push({ ...ev, calendarId: cal.id, calendarColor })
        }
        continue
      }

      let cur = evStartDate
      let safety = 0
      const durationMs = new Date(ev.end).getTime() - new Date(ev.start).getTime()
      // Preserve the wall-clock time in the user's timezone for recurring instances
      const localTimeStr = formatInTz(ev.start, "HH:mm:ss.SSS", tz)
      const exceptions = new Set<string>(ev.exceptions ? JSON.parse(ev.exceptions) as string[] : [])

      while (cur <= rangeEnd && safety < 500) {
        safety++
        if (rec.endDate && cur > rec.endDate) break
        if (cur >= rangeStart && !exceptions.has(cur)) {
          // Convert "localTimeStr on cur" from user-tz to UTC.
          // Append Z so the string is parsed as UTC — without it, browsers
          // interpret it as local time and the offset below would be applied twice.
          const naiveUtc = new Date(`${cur}T${localTimeStr}Z`)
          const offsetMin = new TZDate(naiveUtc, tz).getTimezoneOffset()
          const instanceStart = new Date(naiveUtc.getTime() + offsetMin * 60_000).toISOString()
          const instanceEnd = new Date(new Date(instanceStart).getTime() + durationMs).toISOString()
          results.push({
            ...ev,
            id: `${ev.id}::${cur}`,
            start: instanceStart,
            end: instanceEnd,
            calendarId: cal.id,
            calendarColor,
          })
        }
        const next = nextOccurrence(cur, rec)
        if (!next) break
        cur = next
      }
    }
  }

  return results
}

// ─── Time grid helpers ────────────────────────────────────────────────────────

function minsToY(mins: number): number {
  return ((mins / 60) - DAY_START) * HOUR_H
}
function yToMins(y: number): number {
  return Math.max(DAY_START * 60, Math.min(DAY_END * 60 - 15, (y / HOUR_H + DAY_START) * 60))
}
function snapMins(mins: number, step = 15): number {
  return Math.round(mins / step) * step
}
function minsToTimeStr(mins: number): string {
  const h = Math.floor(mins / 60), m = mins % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

// Convert a "YYYY-MM-DDTHH:mm" string entered in the user's timezone to UTC ISO.
function localInputToUtc(val: string, tz: string): string {
  const [datePart, timePart] = val.split('T')
  const [yr, mo, dy] = datePart!.split('-').map(Number)
  const [h, m] = (timePart ?? '00:00').split(':').map(Number)
  const naiveMs = Date.UTC(yr!, mo! - 1, dy!, h, m, 0, 0)
  const offset = tzOffset(tz, new Date(naiveMs))
  return new Date(naiveMs - offset * 60_000).toISOString()
}
function fmtHour(h: number): string {
  if (h === 0) return '12am'
  if (h < 12) return `${h}am`
  if (h === 12) return '12pm'
  return `${h - 12}pm`
}

interface TimedLayout {
  ev: ExpandedEvent
  col: number
  totalCols: number
}

function layoutTimedEvents(events: ExpandedEvent[]): TimedLayout[] {
  const timed = events
    .filter((e) => !e.allDay)
    .sort((a, b) => a.start.localeCompare(b.start))
  if (!timed.length) return []

  const result: TimedLayout[] = []
  const groups: ExpandedEvent[][] = []
  let groupEndMs = -Infinity
  let cur: ExpandedEvent[] = []

  for (const ev of timed) {
    const startMs = new Date(ev.start).getTime()
    const endMs = new Date(ev.end).getTime()
    if (startMs >= groupEndMs) {
      if (cur.length) groups.push(cur)
      cur = [ev]
      groupEndMs = endMs
    } else {
      cur.push(ev)
      groupEndMs = Math.max(groupEndMs, endMs)
    }
  }
  if (cur.length) groups.push(cur)

  for (const grp of groups) {
    const lanes: number[] = []
    for (const ev of grp) {
      const startMs = new Date(ev.start).getTime()
      const endMs = new Date(ev.end).getTime()
      let col = lanes.findIndex((e) => e <= startMs)
      if (col === -1) { col = lanes.length; lanes.push(0) }
      lanes[col] = endMs
      result.push({ ev, col, totalCols: 0 })
    }
    const nCols = lanes.length
    for (let i = result.length - grp.length; i < result.length; i++) {
      result[i]!.totalCols = nCols
    }
  }
  return result
}

// ─── Time grid click/drag layer ───────────────────────────────────────────────

function TimeGridClickLayer({ onCreate }: { onCreate: (startMins: number, endMins: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [preview, setPreview] = useState<{ top: number; height: number } | null>(null)
  const dragging = useRef(false)
  const startY = useRef(0)
  const onCreateRef = useRef(onCreate)
  onCreateRef.current = onCreate

  function handleMouseDown(e: React.MouseEvent) {
    if (e.button !== 0) return
    e.preventDefault()
    const rect = ref.current!.getBoundingClientRect()
    const y = e.clientY - rect.top
    startY.current = y
    setPreview({ top: y, height: 0 })
    dragging.current = true
  }

  useEffect(() => {
    function clamp(e: MouseEvent): number {
      const rect = ref.current!.getBoundingClientRect()
      return Math.max(0, Math.min(rect.height, e.clientY - rect.top))
    }
    function onMove(e: MouseEvent) {
      if (!dragging.current) return
      const y = clamp(e)
      const y0 = Math.min(startY.current, y)
      const y1 = Math.max(startY.current, y)
      setPreview({ top: y0, height: y1 - y0 })
    }
    function onUp(e: MouseEvent) {
      if (!dragging.current) return
      dragging.current = false
      const y = clamp(e)
      const y0 = Math.min(startY.current, y)
      const y1 = Math.max(startY.current, y)
      setPreview(null)
      const startMins = snapMins(yToMins(y0))
      let endMins = y1 - y0 > 6 ? snapMins(yToMins(y1)) : startMins + 60
      if (endMins - startMins < 15) endMins = startMins + 15
      onCreateRef.current(startMins, endMins)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [])

  return (
    <div
      ref={ref}
      onMouseDown={handleMouseDown}
      className="absolute inset-0 cursor-crosshair"
      style={{ zIndex: 0 }}
    >
      {preview && (
        <div
          className="pointer-events-none absolute left-0.5 right-0.5 rounded border border-primary bg-primary/20"
          style={{ top: preview.top, height: Math.max(preview.height, 2), zIndex: 5 }}
        />
      )}
    </div>
  )
}

// ─── EventDialog ─────────────────────────────────────────────────────────────

interface EventDialogProps {
  calendars: GqlCalendar[]
  calOwnerAliasMap: Map<string, string | null>
  tz: string
  editEvent?: ExpandedEvent
  defaultDate?: Date
  defaultStartMins?: number
  defaultEndMins?: number
  onClose: () => void
  onCreated: (calendarId: string, event: GqlEvent) => void
  onUpdated: (event: GqlEvent) => void
  onDeleted: (id: string) => void
  onOccurrenceDeleted: (event: GqlEvent) => void
}

const RECURRENCE_TYPES = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
]

const WEEKDAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']

function EventDialog({
  calendars,
  calOwnerAliasMap,
  tz,
  editEvent,
  defaultDate,
  defaultStartMins,
  defaultEndMins,
  onClose,
  onCreated,
  onUpdated,
  onDeleted,
  onOccurrenceDeleted,
}: EventDialogProps) {
  const isEdit = Boolean(editEvent)
  const isRecurringInstance = isEdit && editEvent?.id.includes('::')

  const existingRec = parseRecurrence(editEvent?.recurrence)

  const [calendarId, setCalendarId] = useState(editEvent?.calendarId ?? calendars[0]?.id ?? '')
  const [allDay, setAllDay] = useState(editEvent?.allDay ?? false)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<'occurrence' | 'series' | null>(null)

  // Date/time state — always in the user's profile timezone, never the machine's
  const initStart = (() => {
    if (editEvent) return editEvent.allDay ? editEvent.start.slice(0, 10) : formatInTz(editEvent.start, "yyyy-MM-dd'T'HH:mm", tz)
    if (defaultDate && defaultStartMins !== undefined) return `${formatInTz(defaultDate, 'yyyy-MM-dd', tz)}T${minsToTimeStr(defaultStartMins)}`
    if (defaultDate) return `${formatInTz(defaultDate, 'yyyy-MM-dd', tz)}T09:00`
    return `${formatInTz(new Date(), 'yyyy-MM-dd', tz)}T09:00`
  })()
  const initEnd = (() => {
    if (editEvent) return editEvent.allDay ? editEvent.end.slice(0, 10) : formatInTz(editEvent.end, "yyyy-MM-dd'T'HH:mm", tz)
    if (defaultDate && defaultEndMins !== undefined) return `${formatInTz(defaultDate, 'yyyy-MM-dd', tz)}T${minsToTimeStr(defaultEndMins)}`
    if (defaultDate) return `${formatInTz(defaultDate, 'yyyy-MM-dd', tz)}T10:00`
    return `${formatInTz(new Date(), 'yyyy-MM-dd', tz)}T10:00`
  })()

  const [startVal, setStartVal] = useState(initStart)
  const [endVal, setEndVal] = useState(initEnd)

  // Recurrence state
  const [recType, setRecType] = useState(existingRec?.type ?? 'none')
  const recIntervalDefault = existingRec?.interval ?? 1
  const [recDays, setRecDays] = useState<number[]>(existingRec?.days ?? [])
  const [recEndDate, setRecEndDate] = useState(existingRec?.endDate ?? '')
  const [eventColor, setEventColor] = useState<string | null>(editEvent?.color ?? null)

  const [, createEvent] = useMutation(CREATE_EVENT_MUTATION)
  const [, updateEvent] = useMutation(UPDATE_EVENT_MUTATION)
  const [, deleteEvent] = useMutation(DELETE_EVENT_MUTATION)
  const [, deleteOccurrence] = useMutation(DELETE_OCCURRENCE_MUTATION)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setFormError(null)
    const fd = new FormData(e.currentTarget)
    const title = String(fd.get('title') ?? '').trim()
    const description = String(fd.get('description') ?? '').trim() || null
    const location = String(fd.get('location') ?? '').trim() || null

    if (!title) { setFormError('Title is required'); return }
    if (!startVal) { setFormError('Start date is required'); return }

    const start = allDay ? `${startVal.slice(0, 10)}T00:00:00.000Z` : localInputToUtc(startVal, tz)
    const endRaw = endVal || startVal
    const end = allDay ? `${endRaw.slice(0, 10)}T23:59:59.999Z` : localInputToUtc(endRaw, tz)

    const recInterval = Math.max(1, Math.round(Number(fd.get('recInterval') ?? 1) || 1))
    const recurrence = recType !== 'none'
      ? serializeRecurrence({
          type: recType,
          interval: recInterval,
          days: recType === 'weekly' && recDays.length > 0 ? recDays : null,
          endDate: recEndDate || null,
        })
      : null

    setSaving(true)
    try {
      // For recurring instances (id contains '::'), edit the base event id
      const baseId = isRecurringInstance ? editEvent!.id.split('::')[0]! : editEvent?.id
      if (isEdit && baseId) {
        const result = await updateEvent({ id: baseId, input: { calendarId, title, description, location, start, end, allDay, recurrence, color: eventColor } })
        if (result.error) throw new Error(result.error.graphQLErrors[0]?.message ?? 'Update failed')
        onUpdated(result.data.updateEvent)
        toastManager.add({ title: 'Event updated', type: 'success' })
      } else {
        const result = await createEvent({ input: { calendarId, title, description, location, start, end, allDay, recurrence, color: eventColor } })
        if (result.error) throw new Error(result.error.graphQLErrors[0]?.message ?? 'Create failed')
        onCreated(calendarId, result.data.createEvent)
        toastManager.add({ title: 'Event created', type: 'success' })
      }
      onClose()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setSaving(false)
    }
  }

  async function handleDeleteSeries() {
    if (!editEvent) return
    setDeleting(true)
    try {
      const baseId = isRecurringInstance ? editEvent.id.split('::')[0]! : editEvent.id
      const result = await deleteEvent({ id: baseId })
      if (result.error) throw new Error(result.error.graphQLErrors[0]?.message ?? 'Delete failed')
      onDeleted(baseId)
      toastManager.add({ title: isRecurringInstance ? 'Series deleted' : 'Event deleted', type: 'success' })
      onClose()
    } catch (err) {
      toastManager.add({ title: 'Failed to delete', description: err instanceof Error ? err.message : '', type: 'error' })
    } finally {
      setDeleting(false)
    }
  }

  async function handleDeleteOccurrence() {
    if (!editEvent || !isRecurringInstance) return
    setDeleting(true)
    try {
      const baseId = editEvent.id.split('::')[0]!
      const occurrenceDate = formatInTz(editEvent.start, 'yyyy-MM-dd', tz)
      const result = await deleteOccurrence({ id: baseId, date: occurrenceDate })
      if (result.error) throw new Error(result.error.graphQLErrors[0]?.message ?? 'Delete failed')
      onOccurrenceDeleted(result.data.deleteOccurrence)
      toastManager.add({ title: 'Occurrence removed', type: 'success' })
      onClose()
    } catch (err) {
      toastManager.add({ title: 'Failed to delete', description: err instanceof Error ? err.message : '', type: 'error' })
    } finally {
      setDeleting(false)
    }
  }

  const intervalLabel = recType === 'daily' ? 'day(s)' : recType === 'weekly' ? 'week(s)' : recType === 'monthly' ? 'month(s)' : 'year(s)'

  return (
    <DialogPopup className="w-full max-w-md">
      <Form className="contents" onSubmit={handleSubmit}>
        <div className="flex items-start justify-between gap-4 p-6 pb-2">
          <div>
            <DialogTitle>{isEdit ? 'Edit event' : 'New event'}</DialogTitle>
            <DialogDescription className="sr-only">Fill in the event details</DialogDescription>
          </div>
          <DialogClose render={<Button type="button" variant="ghost" size="icon-sm" aria-label="Close" />} />
        </div>

        <div className="flex flex-col gap-3 overflow-y-auto max-h-[60vh] px-6 py-4">
          <Field>
            <FieldLabel>Title</FieldLabel>
            <Input name="title" defaultValue={editEvent?.title} autoFocus required placeholder="Event title" />
            {formError && <FieldError>{formError}</FieldError>}
          </Field>

          <Field>
            <FieldLabel>Calendar</FieldLabel>
            <Select
              value={calendarId}
              onValueChange={(v) => { if (v) setCalendarId(v) }}
              items={calendars.map((c) => ({ label: (c.owner?.id ? calOwnerAliasMap.get(c.owner.id) ?? c.owner.displayName : null) ?? c.name, value: c.id }))}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                {calendars.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    <span className="mr-2 inline-block size-2.5 rounded-full" style={{ backgroundColor: c.owner?.accentColor ?? c.color }} />
                    {(c.owner?.id ? calOwnerAliasMap.get(c.owner.id) ?? c.owner.displayName : null) ?? c.name}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </Field>

          <div className="flex items-center gap-2">
            <Checkbox id="allDay" checked={allDay} onCheckedChange={(v) => {
              const next = Boolean(v)
              setAllDay(next)
              // Convert between datetime and date-only representations
              if (next) {
                setStartVal(startVal.slice(0, 10))
                setEndVal(endVal.slice(0, 10))
              } else {
                if (!startVal.includes('T')) setStartVal(startVal + 'T09:00')
                if (!endVal.includes('T')) setEndVal(endVal + 'T10:00')
              }
            }} />
            <label htmlFor="allDay" className="select-none cursor-pointer text-sm">All day</label>
          </div>

          {allDay ? (
            <Field>
              <FieldLabel>Date range</FieldLabel>
              <DateRangePicker
                start={startVal}
                end={endVal}
                onChange={(s, e) => { setStartVal(s); setEndVal(e) }}
                placeholder="Pick start & end date"
              />
            </Field>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel>Start</FieldLabel>
                <DateTimePicker
                  value={startVal}
                  onChange={setStartVal}
                  placeholder="Start date & time"
                />
              </Field>
              <Field>
                <FieldLabel>End</FieldLabel>
                <DateTimePicker
                  value={endVal}
                  onChange={setEndVal}
                  placeholder="End date & time"
                />
              </Field>
            </div>
          )}

          <Field>
            <FieldLabel>Location</FieldLabel>
            <Input name="location" defaultValue={editEvent?.location ?? ''} placeholder="Optional" />
          </Field>

          <Field>
            <FieldLabel>Notes</FieldLabel>
            <Input name="description" defaultValue={editEvent?.description ?? ''} placeholder="Optional" />
          </Field>

          <div>
            <p className="text-sm font-medium mb-2">Event color</p>
            <ColorPickerPopover value={eventColor} onChange={setEventColor} nullable nullLabel="Calendar default" />
          </div>

          {/* Recurrence */}
          <div className="rounded-lg border p-3 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <RepeatIcon className="size-3.5 text-muted-foreground" />
              <span className="text-sm font-medium">Repeat</span>
            </div>
            <Field>
              <Select
                value={recType}
                onValueChange={(v) => { if (v) setRecType(v as typeof recType) }}
                items={RECURRENCE_TYPES.map((r) => ({ label: r.label, value: r.value }))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup>
                  {RECURRENCE_TYPES.map((r) => (
                    <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </Field>

            {recType !== 'none' && (
              <>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-muted-foreground">Every</span>
                  <Input
                    type="number"
                    name="recInterval"
                    min={1}
                    max={99}
                    className="w-16 text-center"
                    defaultValue={recIntervalDefault}
                    nativeInput
                  />
                  <span className="text-sm text-muted-foreground">{intervalLabel}</span>
                </div>

                {recType === 'weekly' && (
                  <div className="flex gap-1">
                    {WEEKDAY_LABELS.map((label, dow) => (
                      <button
                        key={dow}
                        type="button"
                        onClick={() => setRecDays((prev) =>
                          prev.includes(dow) ? prev.filter((d) => d !== dow) : [...prev, dow]
                        )}
                        className={cn(
                          'flex size-8 items-center justify-center rounded-full text-xs font-medium transition-colors',
                          recDays.includes(dow)
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-muted text-muted-foreground hover:bg-muted/80',
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                <Field>
                  <FieldLabel>End date (optional)</FieldLabel>
                  <DatePicker
                    value={recEndDate}
                    onChange={setRecEndDate}
                    placeholder="Never (no end)"
                  />
                </Field>
              </>
            )}
          </div>
        </div>

        {confirmDelete ? (
          <div className="flex flex-col gap-3 border-t px-6 py-4">
            <p className="text-sm font-medium text-destructive">
              {confirmDelete === 'occurrence'
                ? 'Remove just this occurrence from the series?'
                : isRecurringInstance
                  ? 'Delete the entire recurring series?'
                  : 'Delete this event?'}
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setConfirmDelete(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                loading={deleting}
                onClick={confirmDelete === 'occurrence' ? handleDeleteOccurrence : handleDeleteSeries}
              >
                {confirmDelete === 'occurrence' ? 'Remove occurrence' : 'Delete'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 border-t px-6 py-4">
            {isEdit ? (
              isRecurringInstance ? (
                <div className="flex gap-1">
                  <Button type="button" variant="ghost" size="sm"
                    onClick={() => setConfirmDelete('occurrence')}
                    className="text-destructive hover:text-destructive">
                    <Trash2Icon className="size-4" />
                    This event
                  </Button>
                  <Button type="button" variant="ghost" size="sm"
                    onClick={() => setConfirmDelete('series')}
                    className="text-destructive hover:text-destructive">
                    All events
                  </Button>
                </div>
              ) : (
                <Button type="button" variant="ghost" size="sm"
                  onClick={() => setConfirmDelete('series')}
                  className="text-destructive hover:text-destructive">
                  <Trash2Icon className="size-4" />
                  Delete
                </Button>
              )
            ) : <span />}
            <div className="flex gap-2">
              <DialogClose render={<Button type="button" variant="outline">Cancel</Button>} />
              <Button type="submit" loading={saving}>
                {isEdit ? 'Save changes' : 'Create event'}
              </Button>
            </div>
          </div>
        )}
      </Form>
    </DialogPopup>
  )
}

// ─── Event preview popover ────────────────────────────────────────────────────

function EventPreview({
  event,
  tz,
  calendarLabel,
  onEdit,
  onClose,
}: {
  event: ExpandedEvent
  tz: string
  calendarLabel: string
  onEdit: () => void
  onClose: () => void
}) {
  const color = event.color ?? event.calendarColor
  const rec = parseRecurrence(event.recurrence)
  const startDate = toTzDate(event.start, tz)
  const endDate = toTzDate(event.end, tz)

  const dateStr = event.allDay
    ? format(startDate, 'EEEE, MMMM d')
    : `${format(startDate, 'EEEE, MMMM d')} · ${format(startDate, 'h:mm a')}–${format(endDate, 'h:mm a')}`

  return (
    <div className="flex flex-col gap-3 min-w-[220px] max-w-[300px]">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 flex-1 min-w-0">
          <div className="mt-1 size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
          <p className="font-semibold text-sm leading-snug break-words">{event.title}</p>
        </div>
        <button type="button" onClick={onClose} className="shrink-0 text-muted-foreground hover:text-foreground transition-colors -mr-1">
          <XIcon className="size-4" />
        </button>
      </div>

      <div className="flex flex-col gap-1.5 text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <CalendarDaysIcon className="size-3.5 shrink-0" />
          <span>{dateStr}</span>
        </div>
        {rec && (
          <div className="flex items-center gap-2">
            <RepeatIcon className="size-3.5 shrink-0" />
            <span className="capitalize">{rec.type}</span>
          </div>
        )}
        {event.location && (
          <div className="flex items-center gap-2">
            <MapPinIcon className="size-3.5 shrink-0" />
            <span className="truncate">{event.location}</span>
          </div>
        )}
        {event.description && (
          <div className="flex items-start gap-2">
            <AlignLeftIcon className="size-3.5 shrink-0 mt-px" />
            <span className="line-clamp-4 break-words">{event.description}</span>
          </div>
        )}
        {calendarLabel && (
          <div className="flex items-center gap-2">
            <div className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
            <span>{calendarLabel}</span>
          </div>
        )}
      </div>

      {!event.isBirthday && (
        <div className="flex justify-end pt-1 border-t">
          <Button type="button" size="sm" variant="outline" onClick={onEdit}>
            <PencilIcon className="size-3.5" />
            Edit
          </Button>
        </div>
      )}
    </div>
  )
}

// ─── Month grid ───────────────────────────────────────────────────────────────

interface MBar {
  startCol: number
  endCol: number
  row: number
  label: string
  color: string
  ev: ExpandedEvent
  clippedLeft: boolean
  clippedRight: boolean
}

function MonthGrid({
  month,
  expanded,
  tz,
  onDayClick,
  onEventClick,
  isMobile = false,
  selectedDay,
}: {
  month: Date
  expanded: ExpandedEvent[]
  tz: string
  onDayClick: (date: Date) => void
  onEventClick: (ev: ExpandedEvent, anchor: HTMLElement) => void
  isMobile?: boolean
  selectedDay?: string
}) {
  const start = startOfWeek(startOfMonth(month))
  const end = endOfWeek(endOfMonth(month))
  const days = eachDayOfInterval({ start, end })
  const weeks: Date[][] = []
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7))

  // Build per-day event lists (single-day only; multi-day handled as bars)
  const singleByDay = useMemo(() => {
    const m = new Map<string, ExpandedEvent[]>()
    for (const ev of expanded) {
      const { startDate, isMultiDay } = getEventDates(ev, tz)
      if (isMultiDay) continue
      const arr = m.get(startDate) ?? []
      arr.push(ev)
      m.set(startDate, arr)
    }
    return m
  }, [expanded, tz])

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Day headers */}
      <div className="grid grid-cols-7 border-b">
        {DAY_LABELS.map((d) => (
          <div key={d} className="py-2 text-center text-xs font-medium text-muted-foreground">
            {d}
          </div>
        ))}
      </div>

      {/* Week rows */}
      <div className="flex flex-col flex-1 min-h-0">
        {weeks.map((week, wi) => {
          const wkDates = week.map((d) => formatInTz(d, 'yyyy-MM-dd', tz))
          const wkFirst = wkDates[0]!
          const wkLast = wkDates[6]!

          // Multi-day bars for this week (allDay and timed events that span dates)
          const mdEvs = expanded.filter((ev) => {
            const { startDate: s, endDate: e } = getEventDates(ev, tz)
            return e > s && s <= wkLast && e >= wkFirst
          }).sort((a, b) => {
            const { startDate: as } = getEventDates(a, tz)
            const { startDate: bs } = getEventDates(b, tz)
            const sA = as < wkFirst ? wkFirst : as
            const sB = bs < wkFirst ? wkFirst : bs
            return sA.localeCompare(sB)
          })

          const rowsByCol = new Array(7).fill(0) as number[]
          const mBars: MBar[] = []
          for (const ev of mdEvs) {
            const { startDate: evStart, endDate: evEnd } = getEventDates(ev, tz)
            const sDate = evStart < wkFirst ? wkFirst : evStart
            const eDate = evEnd > wkLast ? wkLast : evEnd
            const sc = wkDates.indexOf(sDate)
            const ec = wkDates.indexOf(eDate)
            if (sc === -1 || ec === -1 || sc > ec) continue
            let row = 0
            for (let c = sc; c <= ec; c++) row = Math.max(row, rowsByCol[c] ?? 0)
            for (let c = sc; c <= ec; c++) rowsByCol[c] = row + 1
            mBars.push({
              startCol: sc, endCol: ec, row,
              label: ev.title, color: ev.color ?? ev.calendarColor, ev,
              clippedLeft: evStart < wkFirst,
              clippedRight: evEnd > wkLast,
            })
          }

          return (
            <div
              key={wi}
              className="relative grid grid-cols-7 flex-1 border-b last:border-b-0"
              style={{ minHeight: isMobile ? 56 : 90 }}
            >
              {/* Multi-day bars (desktop only) */}
              {!isMobile && mBars.map((bar, bi) => {
                const bl = bar.clippedLeft, br = bar.clippedRight
                const c = bar.color
                return (
                  <button
                    key={bi}
                    type="button"
                    title={bar.label}
                    onClick={(e) => { e.stopPropagation(); onEventClick(bar.ev, e.currentTarget as HTMLElement) }}
                    className="absolute flex items-center truncate text-[11px] font-semibold cursor-pointer transition-opacity hover:opacity-80"
                    style={{
                      top: DATE_ZONE_H + bar.row * BAR_H + 2,
                      left: `calc(${(bar.startCol / 7) * 100}% + ${bl ? 0 : 2}px)`,
                      width: `calc(${((bar.endCol - bar.startCol + 1) / 7) * 100}% - ${bl ? 0 : 2}px - ${br ? 0 : 2}px)`,
                      height: BAR_H - 4,
                      background: `color-mix(in srgb, ${c} 22%, transparent)`,
                      border: `1px solid color-mix(in srgb, ${c} 35%, transparent)`,
                      borderLeft: bl ? 'none' : undefined,
                      borderRight: br ? 'none' : undefined,
                      borderRadius: `${bl ? 0 : 3}px ${br ? 0 : 3}px ${br ? 0 : 3}px ${bl ? 0 : 3}px`,
                      color: c,
                      paddingLeft: '0.3rem',
                      zIndex: 8,
                    }}
                  >
                    {!bl && bar.label}
                  </button>
                )
              })}

              {/* Day cells */}
              {week.map((day, ci) => {
                const key = formatInTz(day, 'yyyy-MM-dd', tz)
                const inMonth = isSameMonth(day, month)
                const todayDay = formatInTz(day, 'yyyy-MM-dd', tz) === formatInTz(new Date(), 'yyyy-MM-dd', tz)
                const isSelected = isMobile && selectedDay === key
                const dayEvents = (singleByDay.get(key) ?? []).slice(0, 4)
                const totalDayEvs = singleByDay.get(key)?.length ?? 0
                const allDayEvs = [...(singleByDay.get(key) ?? [])]
                const barOffset = (rowsByCol[ci] ?? 0) * BAR_H
                const barEventsOnDay = mBars.filter(b => b.startCol <= ci && ci <= b.endCol).map(b => b.ev)

                // On mobile: colored dots for events — include multi-day bars
                const dotColors = isMobile
                  ? [...barEventsOnDay, ...allDayEvs].slice(0, 3).map((ev) => ev.color ?? ev.calendarColor)
                  : []

                return (
                  <div
                    key={key}
                    className={cn(
                      'border-r last:border-r-0 cursor-pointer select-none',
                      inMonth ? '' : 'bg-muted/30',
                      isMobile && isSelected ? 'bg-primary/5' : '',
                    )}
                    onClick={() => onDayClick(day)}
                  >
                    {/* Date number */}
                    <div
                      className={cn('flex items-center px-1.5', isMobile ? 'justify-center' : 'justify-end')}
                      style={{ height: DATE_ZONE_H }}
                    >
                      <span
                        className={cn(
                          'flex size-6 items-center justify-center rounded-full text-xs font-medium',
                          todayDay && !isSelected ? 'bg-primary text-primary-foreground' : '',
                          isSelected ? 'bg-primary text-primary-foreground ring-2 ring-primary/30' : '',
                          !inMonth ? 'text-muted-foreground' : '',
                        )}
                      >
                        {formatInTz(day, 'd', tz)}
                      </span>
                    </div>

                    {isMobile ? (
                      /* Mobile: colored dots for events */
                      <div className="flex items-center justify-center gap-0.5 pb-1.5">
                        {dotColors.map((color, di) => (
                          <span
                            key={di}
                            className="size-1.5 rounded-full flex-shrink-0"
                            style={{ backgroundColor: color }}
                          />
                        ))}
                        {totalDayEvs > 3 && (
                          <span className="size-1.5 rounded-full bg-muted-foreground/40 flex-shrink-0" />
                        )}
                      </div>
                    ) : (
                      <>
                        {/* Spacer for multi-day bars */}
                        {barOffset > 0 && <div style={{ height: barOffset }} />}

                        {/* Single-day event chips */}
                        <div className="flex flex-col gap-px px-1 pb-1">
                          {dayEvents.map((ev) => (
                            <button
                              key={ev.id}
                              type="button"
                              onClick={(e) => { e.stopPropagation(); onEventClick(ev, e.currentTarget as HTMLElement) }}
                              className="truncate rounded px-1 py-px text-left text-[11px] font-medium text-white hover:opacity-80"
                              style={{ backgroundColor: ev.color ?? ev.calendarColor }}
                              title={ev.title}
                            >
                              {!ev.allDay && (
                                <span className="mr-1 opacity-80">
                                  {formatInTz(ev.start, 'h:mm', tz)}
                                </span>
                              )}
                              {ev.title}
                            </button>
                          ))}
                          {totalDayEvs > 4 && (
                            <span className="px-1 text-[11px] text-muted-foreground">
                              +{totalDayEvs - 4} more
                            </span>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── Mobile day agenda ────────────────────────────────────────────────────────

function MobileDayAgenda({
  date,
  expanded,
  tz,
  onEventClick,
  onCreateEvent,
}: {
  date: Date
  expanded: ExpandedEvent[]
  tz: string
  onEventClick: (ev: ExpandedEvent, anchor: HTMLElement) => void
  onCreateEvent: () => void
}) {
  const dateStr = formatInTz(date, 'yyyy-MM-dd', tz)
  const dayEvents = expanded
    .filter((ev) => {
      const start = formatInTz(ev.start, 'yyyy-MM-dd', tz)
      const end = formatInTz(ev.end, 'yyyy-MM-dd', tz)
      return start === dateStr || (start <= dateStr && end >= dateStr)
    })
    .sort((a, b) => {
      if (a.allDay && !b.allDay) return -1
      if (!a.allDay && b.allDay) return 1
      return a.start.localeCompare(b.start)
    })

  const headingDate = format(toTzDate(date, tz), 'EEEE, MMMM d')

  return (
    <div className="flex flex-col border-t">
      <div className="flex items-center justify-between px-4 py-3">
        <span className="text-sm font-semibold">{headingDate}</span>
        <button
          type="button"
          onClick={onCreateEvent}
          className="text-xs text-primary font-medium"
        >
          + Add event
        </button>
      </div>

      {dayEvents.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-muted-foreground">No events</p>
      ) : (
        <div className="flex flex-col divide-y">
          {dayEvents.map((ev) => {
            const color = ev.color ?? ev.calendarColor
            const startDate = toTzDate(ev.start, tz)
            const endDate = toTzDate(ev.end, tz)
            const timeStr = ev.allDay
              ? 'All day'
              : `${format(startDate, 'h:mm a')} – ${format(endDate, 'h:mm a')}`
            return (
              <button
                key={ev.id}
                type="button"
                onClick={(e) => onEventClick(ev, e.currentTarget as HTMLElement)}
                className="flex items-start gap-3 px-4 py-3 text-left hover:bg-accent/50 active:bg-accent transition-colors"
              >
                <div className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                <div className="flex flex-col min-w-0">
                  <span className="text-sm font-medium leading-tight truncate">{ev.title}</span>
                  <span className="text-xs text-muted-foreground mt-0.5">{timeStr}</span>
                  {ev.location && (
                    <span className="text-xs text-muted-foreground truncate">{ev.location}</span>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ─── Time grid (week + day view) ─────────────────────────────────────────────

function TimeGrid({
  days,
  expanded,
  tz,
  onDayClick,
  onEventClick,
  onTimedCreate,
}: {
  days: Date[]
  expanded: ExpandedEvent[]
  tz: string
  onDayClick: (date: Date) => void
  onEventClick: (ev: ExpandedEvent, anchor: HTMLElement) => void
  onTimedCreate: (date: Date, startMins: number, endMins: number) => void
}) {
  const numDays = days.length
  const gridRef = useRef<HTMLDivElement>(null)

  // Live current-time indicator — updates every minute, uses user's timezone
  const getNowMins = () => {
    const n = new TZDate(new Date(), tz)
    return n.getHours() * 60 + n.getMinutes()
  }
  const [nowMins, setNowMins] = useState(getNowMins)
  useEffect(() => {
    const id = setInterval(() => setNowMins(getNowMins()), 60_000)
    return () => clearInterval(id)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tz])

  // Scroll to 7am on mount
  useEffect(() => {
    if (gridRef.current) gridRef.current.scrollTop = 7 * HOUR_H - 20
  }, [])

  // All-day band bars — use user's timezone to get the correct calendar date
  const wkDates = days.map((d) => formatInTz(d, 'yyyy-MM-dd', tz))
  const wkFirst = wkDates[0]!
  const wkLast = wkDates[numDays - 1]!

  const allDayMultiDay = expanded.filter((ev) => {
    const { startDate: s, endDate: e } = getEventDates(ev, tz)
    return e > s && s <= wkLast && e >= wkFirst
  })

  const wkRowsByCol = new Array(numDays).fill(0) as number[]
  const wkBars: MBar[] = []
  for (const ev of allDayMultiDay) {
    const { startDate: evStart, endDate: evEnd } = getEventDates(ev, tz)
    const sDate = evStart < wkFirst ? wkFirst : evStart
    const eDate = evEnd > wkLast ? wkLast : evEnd
    const sc = wkDates.indexOf(sDate)
    const ec = wkDates.indexOf(eDate)
    if (sc === -1 || ec === -1 || sc > ec) continue
    let row = 0
    for (let c = sc; c <= ec; c++) row = Math.max(row, wkRowsByCol[c] ?? 0)
    for (let c = sc; c <= ec; c++) wkRowsByCol[c] = row + 1
    wkBars.push({
      startCol: sc, endCol: ec, row,
      label: ev.title, color: ev.color ?? ev.calendarColor, ev,
      clippedLeft: evStart < wkFirst,
      clippedRight: evEnd > wkLast,
    })
  }
  const allDayBandH = Math.max(32, (Math.max(0, ...wkRowsByCol) + 1) * BAR_H + 8)

  // Per-day timed events — key is the date in the user's timezone
  // Multi-day timed events are excluded here; they appear as bars in the all-day band
  const timedByDay = useMemo(() => {
    const m = new Map<string, ExpandedEvent[]>()
    for (const ev of expanded) {
      if (ev.allDay) continue
      const { startDate, isMultiDay } = getEventDates(ev, tz)
      if (isMultiDay) continue
      const arr = m.get(startDate) ?? []
      arr.push(ev)
      m.set(startDate, arr)
    }
    return m
  }, [expanded, tz])

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden rounded-lg border">
      {/*
        Single vertically-scrollable container. Putting header, all-day band,
        and time grid in the SAME overflow container means the scrollbar width
        applies equally to all sections — columns stay perfectly aligned.
      */}
      <div ref={gridRef} className="flex flex-col flex-1 overflow-y-auto">

        {/* ── Sticky combined header (day names + all-day band) ── */}
        <div className="sticky top-0 z-20 bg-background flex-shrink-0">

          {/* Day name / number row */}
          <div className="flex border-b bg-muted/30">
            {/* Time gutter spacer */}
            <div className="border-r bg-muted/30 flex-shrink-0" style={{ width: TIME_COL_W }} />
            {days.map((d, i) => {
              const todayDay = formatInTz(d, 'yyyy-MM-dd', tz) === formatInTz(new Date(), 'yyyy-MM-dd', tz)
              return (
                <div
                  key={i}
                  className="flex flex-1 flex-col items-center py-2 cursor-pointer hover:bg-accent/50 border-r last:border-r-0"
                  onClick={() => onDayClick(d)}
                >
                  <span className="text-xs font-medium text-muted-foreground">{DAY_LABELS[toTzDate(d, tz).getDay()]}</span>
                  <span className={cn(
                    'flex size-7 items-center justify-center rounded-full text-sm font-semibold mt-0.5',
                    todayDay ? 'bg-primary text-primary-foreground' : '',
                  )}>
                    {formatInTz(d, 'd', tz)}
                  </span>
                </div>
              )
            })}
          </div>

          {/* All-day band */}
          <div className="relative flex border-b" style={{ minHeight: allDayBandH }}>
            <div
              className="flex items-start justify-end border-r bg-muted/30 pt-1 pr-2 flex-shrink-0"
              style={{ width: TIME_COL_W }}
            >
              <span className="text-[10px] text-muted-foreground">all‑day</span>
            </div>
            <div className="relative flex-1">
              {/* Single-day all-day chips */}
              <div className="grid h-full" style={{ gridTemplateColumns: `repeat(${numDays}, 1fr)` }}>
                {days.map((d, i) => {
                  const key = formatInTz(d, 'yyyy-MM-dd', tz)
                  const singleAllDay = expanded.filter((ev) => {
                    if (!ev.allDay) return false
                    const { startDate, isMultiDay } = getEventDates(ev, tz)
                    return !isMultiDay && startDate === key
                  })
                  return (
                    <div
                      key={i}
                      className="border-r last:border-r-0 px-0.5"
                      style={{ paddingTop: (wkRowsByCol[i] ?? 0) * BAR_H + 4 }}
                    >
                      {singleAllDay.map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={(e) => onEventClick(ev, e.currentTarget as HTMLElement)}
                          className="mb-0.5 w-full truncate rounded px-1 py-px text-left text-[11px] font-medium text-white hover:opacity-80"
                          style={{ backgroundColor: ev.color ?? ev.calendarColor }}
                        >
                          {ev.title}
                        </button>
                      ))}
                    </div>
                  )
                })}
              </div>
              {/* Multi-day bars overlaid */}
              {wkBars.map((bar, bi) => {
                const bl = bar.clippedLeft, br = bar.clippedRight
                const c = bar.color
                return (
                  <button
                    key={bi}
                    type="button"
                    title={bar.label}
                    onClick={(e) => onEventClick(bar.ev, e.currentTarget as HTMLElement)}
                    className="absolute flex items-center truncate text-[11px] font-semibold hover:opacity-80"
                    style={{
                      top: bar.row * BAR_H + 2,
                      left: `calc(${(bar.startCol / numDays) * 100}% + ${bl ? 0 : 2}px)`,
                      width: `calc(${((bar.endCol - bar.startCol + 1) / numDays) * 100}% - ${bl ? 0 : 2}px - ${br ? 0 : 2}px)`,
                      height: BAR_H - 4,
                      background: `color-mix(in srgb, ${c} 22%, transparent)`,
                      border: `1px solid color-mix(in srgb, ${c} 35%, transparent)`,
                      borderLeft: bl ? 'none' : undefined,
                      borderRight: br ? 'none' : undefined,
                      borderRadius: `${bl ? 0 : 3}px ${br ? 0 : 3}px ${br ? 0 : 3}px ${bl ? 0 : 3}px`,
                      color: c,
                      paddingLeft: '0.3rem',
                      zIndex: 8,
                    }}
                  >
                    {!bl && bar.label}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* ── Time grid (scrolls under sticky header) ── */}
        <div className="flex flex-shrink-0" style={{ height: TOTAL_GRID_H }}>
          {/* Hour labels */}
          <div className="relative flex-shrink-0 border-r bg-muted/30" style={{ width: TIME_COL_W }}>
            {HOURS.map((h) => (
              <div
                key={h}
                className="absolute right-0 flex w-full items-start justify-end pr-2"
                style={{ top: (h - DAY_START) * HOUR_H - 9, height: HOUR_H }}
              >
                {h > 0 && (
                  <span className="text-[10px] text-muted-foreground">{fmtHour(h)}</span>
                )}
              </div>
            ))}
          </div>

          {/* Day columns */}
          <div className="flex flex-1">
            {days.map((d, i) => {
              const key = formatInTz(d, 'yyyy-MM-dd', tz)
              const colEvents = timedByDay.get(key) ?? []
              const layouts = layoutTimedEvents(colEvents)
              const nowY = minsToY(nowMins)
              const showNow = formatInTz(d, 'yyyy-MM-dd', tz) === formatInTz(new Date(), 'yyyy-MM-dd', tz) && nowY >= 0 && nowY <= TOTAL_GRID_H

              return (
                <div
                  key={i}
                  className="relative flex-1 border-r last:border-r-0"
                  style={{ height: TOTAL_GRID_H }}
                >
                  {/* Hour lines */}
                  {HOURS.map((h) => (
                    <div
                      key={h}
                      className="absolute left-0 right-0 border-t border-border/40"
                      style={{ top: (h - DAY_START) * HOUR_H }}
                    />
                  ))}

                  {/* Current time indicator — red, updates every minute */}
                  {showNow && (
                    <div
                      className="pointer-events-none absolute left-0 right-0 border-t-2 border-red-500"
                      style={{ top: nowY, zIndex: 10 }}
                    >
                      <div className="absolute -left-1 -top-[5px] size-2.5 rounded-full bg-red-500" />
                    </div>
                  )}

                  {/* Click-drag layer */}
                  <TimeGridClickLayer
                    onCreate={(startMins, endMins) => onTimedCreate(d, startMins, endMins)}
                  />

                  {/* Timed events */}
                  {layouts.map(({ ev, col, totalCols }) => {
                    const evStart = toTzDate(ev.start, tz)
                    const evEnd = toTzDate(ev.end, tz)
                    const startMins = evStart.getHours() * 60 + evStart.getMinutes()
                    const endMins = evEnd.getHours() * 60 + evEnd.getMinutes()
                    const top = minsToY(startMins)
                    const height = Math.max(minsToY(endMins) - top, HOUR_H / 2)
                    const widthPct = 100 / totalCols
                    const leftPct = col * widthPct
                    const rec = parseRecurrence(ev.recurrence)
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onEventClick(ev, e.currentTarget as HTMLElement) }}
                        className="absolute flex flex-col overflow-hidden rounded px-1 py-0.5 text-left text-[11px] text-white hover:opacity-80 transition-opacity"
                        style={{
                          top,
                          height,
                          left: `calc(${leftPct}% + 1px)`,
                          width: `calc(${widthPct}% - 2px)`,
                          backgroundColor: ev.color ?? ev.calendarColor,
                          zIndex: 5,
                        }}
                        title={ev.title}
                      >
                        <span className="font-semibold truncate">{ev.title}</span>
                        <span className="opacity-80 truncate">
                          {format(evStart, 'h:mm')}–{format(evEnd, 'h:mm a')}
                          {rec && ' ↺'}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>

      </div>
    </div>
  )
}

// ─── Calendars state ──────────────────────────────────────────────────────────

type CalendarState = Map<string, GqlCalendar>

function useCalendarsState(
  initialCalendars: GqlCalendar[] | undefined,
): [CalendarState, {
  apply: (payload: { action: string; event: GqlEvent }, calendarId?: string) => void
  add: (calendarId: string, event: GqlEvent) => void
}] {
  const [calendars, setCalendars] = useState<CalendarState>(() => {
    const m = new Map<string, GqlCalendar>()
    initialCalendars?.forEach((c) => m.set(c.id, c))
    return m
  })

  useEffect(() => {
    if (initialCalendars === undefined) return
    setCalendars(() => {
      const m = new Map<string, GqlCalendar>()
      initialCalendars.forEach((c) => m.set(c.id, c))
      return m
    })
  }, [initialCalendars])

  const apply = useCallback((payload: { action: string; event: GqlEvent }, calendarId?: string) => {
    setCalendars((prev) => {
      const next = new Map(prev)

      if (payload.action === 'DELETED') {
        next.forEach((cal, id) => {
          next.set(id, { ...cal, events: cal.events.filter((e) => e.id !== payload.event.id) })
        })
        return next
      }

      if (payload.action === 'UPDATED') {
        const newCalId = payload.event.calendarId
        // Find which calendar currently holds this event
        let foundInCalId: string | undefined
        next.forEach((_, id) => {
          if (next.get(id)!.events.some((e) => e.id === payload.event.id)) foundInCalId = id
        })

        if (foundInCalId && newCalId && newCalId !== foundInCalId) {
          // Event moved to a different calendar — remove from old, add to new
          const oldCal = next.get(foundInCalId)!
          next.set(foundInCalId, { ...oldCal, events: oldCal.events.filter((e) => e.id !== payload.event.id) })
          const newCal = next.get(newCalId)
          if (newCal) next.set(newCalId, { ...newCal, events: [...newCal.events, payload.event] })
        } else {
          const targetId = foundInCalId ?? calendarId
          if (!targetId) return prev
          const cal = next.get(targetId)
          if (!cal) return prev
          next.set(targetId, { ...cal, events: cal.events.map((e) => e.id === payload.event.id ? payload.event : e) })
        }
        return next
      }

      // CREATED
      const targetId = calendarId ?? payload.event.calendarId
      if (!targetId) return prev
      const cal = next.get(targetId)
      if (!cal) return prev
      // Skip if already present (mutation callback + subscription both fire for the same event)
      if (cal.events.some((e) => e.id === payload.event.id)) return prev
      next.set(targetId, { ...cal, events: [...cal.events, payload.event] })
      return next
    })
  }, [])

  const add = useCallback((calendarId: string, event: GqlEvent) => {
    apply({ action: 'CREATED', event }, calendarId)
  }, [apply])

  return [calendars, { apply, add }]
}

function CalendarSubscriber({
  calendarId,
  onPayload,
}: {
  calendarId: string
  onPayload: (payload: GqlEventChangedPayload, calendarId: string) => void
}) {
  const [{ data }] = useSubscription<{ eventChanged: GqlEventChangedPayload }>({
    query: EVENT_CHANGED_SUBSCRIPTION,
    variables: { calendarId },
  })

  useEffect(() => {
    if (data?.eventChanged) onPayload(data.eventChanged, calendarId)
  }, [data, calendarId, onPayload])

  return null
}

// ─── CalendarPage ─────────────────────────────────────────────────────────────

export function CalendarPage() {
  const { user } = useAuth()
  const familyId = (user as any)?.memberships?.[0]?.family?.id ?? ''
  const tz = useTimezone()
  const isMobile = useIsMobile()

  const [view, setView] = useState<ViewMode>('month')
  const [cursor, setCursor] = useState<Date>(() => new TZDate(new Date(), tz))

  // Mobile month view: which day's agenda to show
  const [mobileDaySelected, setMobileDaySelected] = useState<Date>(() => new TZDate(new Date(), tz))
  // Mobile: calendar filter drawer open state
  const [filterOpen, setFilterOpen] = useState(false)

  const [{ data, fetching }] = useQuery({
    query: ALL_FAMILY_CALENDARS_QUERY,
    variables: { familyId },
    pause: !familyId,
  })

  const rawCalendars = useMemo<GqlCalendar[]>(
    () => data?.family?.calendars ?? [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data?.family?.calendars],
  )
  const [calendarsMap, { apply, add }] = useCalendarsState(rawCalendars)
  const calendars = useMemo(() => [...calendarsMap.values()], [calendarsMap])

  const familyMembers = useMemo(
    () => (data?.family?.members ?? []) as BirthdayMember[],
    [data?.family?.members],
  )

  const calOwnerAliasMap = useMemo(() => {
    return new Map(familyMembers.map((m) => [m.user.id, m.alias] as const))
  }, [familyMembers])

  const [hiddenCalendars, setHiddenCalendars] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem('hidden-calendars') ?? '[]') as string[])
    } catch {
      return new Set()
    }
  })

  function toggleCalendarVisibility(calId: string) {
    setHiddenCalendars((prev) => {
      const next = new Set(prev)
      if (next.has(calId)) next.delete(calId)
      else next.add(calId)
      localStorage.setItem('hidden-calendars', JSON.stringify([...next]))
      return next
    })
  }

  const [dialogOpen, setDialogOpen] = useState(false)
  const [selectedDate, setSelectedDate] = useState<Date | undefined>()
  const [defaultStartMins, setDefaultStartMins] = useState<number | undefined>()
  const [defaultEndMins, setDefaultEndMins] = useState<number | undefined>()
  const [editTarget, setEditTarget] = useState<ExpandedEvent | undefined>()

  const [previewEvent, setPreviewEvent] = useState<ExpandedEvent | null>(null)
  const [previewAnchor, setPreviewAnchor] = useState<HTMLElement | null>(null)
  const [previewCalLabel, setPreviewCalLabel] = useState('')

  function openCreate(date: Date, startMins?: number, endMins?: number) {
    setEditTarget(undefined)
    setSelectedDate(date)
    setDefaultStartMins(startMins)
    setDefaultEndMins(endMins)
    setDialogOpen(true)
  }

  function openPreview(ev: ExpandedEvent, anchor: HTMLElement) {
    const cal = calendarsMap.get(ev.calendarId)
    const label = ev.isBirthday
      ? 'Birthdays'
      : cal
        ? ((cal.owner?.id ? calOwnerAliasMap.get(cal.owner.id) ?? cal.owner.displayName : null) ?? cal.name)
        : ''
    setPreviewCalLabel(label)
    setPreviewEvent(ev)
    setPreviewAnchor(anchor)
  }

  function closePreview() {
    setPreviewEvent(null)
    setPreviewAnchor(null)
  }

  function openEditFromPreview() {
    if (!previewEvent || previewEvent.isBirthday) return
    setEditTarget(previewEvent)
    setSelectedDate(undefined)
    setDefaultStartMins(undefined)
    setDefaultEndMins(undefined)
    closePreview()
    setDialogOpen(true)
  }

  function closeDialog() {
    setDialogOpen(false)
    setEditTarget(undefined)
    setSelectedDate(undefined)
    setDefaultStartMins(undefined)
    setDefaultEndMins(undefined)
  }

  const handleSubPayload = useCallback(
    (payload: GqlEventChangedPayload, calendarId: string) => apply(payload, calendarId),
    [apply],
  )

  // Compute view window for expansion
  const { viewStart, viewEnd } = useMemo(() => {
    if (view === 'month') {
      return {
        viewStart: startOfWeek(startOfMonth(cursor)),
        viewEnd: endOfWeek(endOfMonth(cursor)),
      }
    }
    if (view === 'day') {
      return { viewStart: cursor, viewEnd: cursor }
    }
    return {
      viewStart: startOfWeek(cursor),
      viewEnd: endOfWeek(cursor),
    }
  }, [view, cursor])

  const expanded = useMemo(() => {
    const calEvents = expandEvents(calendars, viewStart, viewEnd, tz)
      .filter((ev) => !hiddenCalendars.has(ev.calendarId))
    const bdayEvents = generateBirthdayEvents(familyMembers, viewStart, viewEnd)
    return [...calEvents, ...bdayEvents]
  }, [calendars, viewStart, viewEnd, hiddenCalendars, tz, familyMembers])

  function prev() {
    if (view === 'month') {
      setCursor((c) => {
        const next = subMonths(c, 1)
        setMobileDaySelected(startOfMonth(next))
        return next
      })
    } else if (view === 'week') setCursor((c) => subWeeks(c, 1))
    else setCursor((c) => subDays(c, 1))
  }
  function next() {
    if (view === 'month') {
      setCursor((c) => {
        const next = addMonths(c, 1)
        setMobileDaySelected(startOfMonth(next))
        return next
      })
    } else if (view === 'week') setCursor((c) => addWeeks(c, 1))
    else setCursor((c) => addDays(c, 1))
  }

  const weekStart = startOfWeek(cursor)

  // Days array for week / day view
  const timeDays = useMemo(() => {
    if (view === 'day') return [cursor]
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(weekStart)
      d.setDate(d.getDate() + i)
      return d
    })
  }, [view, cursor, weekStart])

  const title = useMemo(() => {
    if (view === 'month') return formatInTz(cursor, isMobile ? 'MMM yyyy' : 'MMMM yyyy', tz)
    if (view === 'day') return formatInTz(cursor, isMobile ? 'EEE, MMM d' : 'EEEE, MMMM d, yyyy', tz)
    const s = weekStart
    const e = new Date(s); e.setDate(e.getDate() + 6)
    if (s.getMonth() === e.getMonth()) return `${format(s, 'MMM d')}–${format(e, 'd, yyyy')}`
    return `${format(s, 'MMM d')} – ${format(e, 'MMM d, yyyy')}`
  }, [view, cursor, weekStart, tz, isMobile])

  const mobileDaySelectedStr = formatInTz(mobileDaySelected, 'yyyy-MM-dd', tz)

  // Shared event dialog
  const eventDialog = (
    <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open) closeDialog() }}>
      {!isMobile && (
        <DialogTrigger
          render={
            <Button
              type="button"
              size="sm"
              onClick={() => openCreate(new Date())}
              disabled={calendars.length === 0}
            >
              <PlusIcon className="size-4" />
              New event
            </Button>
          }
        />
      )}
      {dialogOpen && calendars.length > 0 && (
        <EventDialog
          calendars={calendars}
          calOwnerAliasMap={calOwnerAliasMap}
          tz={tz}
          editEvent={editTarget}
          defaultDate={selectedDate}
          defaultStartMins={defaultStartMins}
          defaultEndMins={defaultEndMins}
          onClose={closeDialog}
          onCreated={(calId, event) => add(calId, event)}
          onUpdated={(event) => apply({ action: 'UPDATED', event })}
          onOccurrenceDeleted={(event) => apply({ action: 'UPDATED', event })}
          onDeleted={(id) => {
            apply({ action: 'DELETED', event: { id } as GqlEvent })
          }}
        />
      )}
    </Dialog>
  )

  return (
    <div className="flex h-full flex-col gap-3">
      {calendars.map((cal) => (
        <CalendarSubscriber key={cal.id} calendarId={cal.id} onPayload={handleSubPayload} />
      ))}

      {isMobile ? (
        /* ── Mobile header ── */
        <div className="flex flex-col gap-2">
          {/* Nav row */}
          <div className="flex items-center gap-1">
            <Button type="button" variant="ghost" size="icon-sm" onClick={prev} aria-label="Previous">
              <ChevronLeftIcon className="size-4" />
            </Button>
            <span className="flex-1 text-center font-semibold text-sm">{title}</span>
            <Button type="button" variant="ghost" size="icon-sm" onClick={next} aria-label="Next">
              <ChevronRightIcon className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="text-xs px-2 py-1 h-7"
              onClick={() => {
                const today = new TZDate(new Date(), tz)
                setCursor(today)
                setMobileDaySelected(today)
              }}
            >
              Today
            </Button>
            {calendars.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setFilterOpen(true)}
                aria-label="Filter calendars"
              >
                <SlidersHorizontalIcon className="size-4" />
              </Button>
            )}
          </div>

          {/* View toggle row */}
          <div className="flex overflow-hidden rounded-md border text-sm self-start">
            {(['month', 'day'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => {
                  setView(v)
                  if (v === 'day') setCursor(mobileDaySelected)
                }}
                className={cn(
                  'px-4 py-1.5 capitalize transition-colors',
                  view === v
                    ? 'bg-primary text-primary-foreground font-medium'
                    : 'text-muted-foreground hover:bg-accent',
                )}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
      ) : (
        /* ── Desktop header ── */
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            {/* View toggle */}
            <div className="flex overflow-hidden rounded-md border text-sm">
              {(['month', 'week', 'day'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setView(v)}
                  className={cn(
                    'px-3 py-1.5 capitalize transition-colors',
                    view === v
                      ? 'bg-primary text-primary-foreground font-medium'
                      : 'text-muted-foreground hover:bg-accent',
                  )}
                >
                  {v}
                </button>
              ))}
            </div>

            <Button type="button" variant="ghost" size="icon-sm" onClick={prev} aria-label="Previous">
              <ChevronLeftIcon className="size-4" />
            </Button>
            <span className="min-w-[180px] text-center font-semibold">{title}</span>
            <Button type="button" variant="ghost" size="icon-sm" onClick={next} aria-label="Next">
              <ChevronRightIcon className="size-4" />
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setCursor(new TZDate(new Date(), tz))}>
              Today
            </Button>
          </div>

          <div className="flex items-center gap-3">
            {/* Calendar visibility toggles */}
            <div className="hidden items-center gap-2 sm:flex flex-wrap">
              {calendars.map((cal) => {
                const hidden = hiddenCalendars.has(cal.id)
                const label = (cal.owner?.id ? calOwnerAliasMap.get(cal.owner.id) ?? cal.owner.displayName : null) ?? cal.name
                const chipColor = cal.owner?.accentColor ?? cal.color
                return (
                  <button
                    key={cal.id}
                    type="button"
                    title={hidden ? `Show ${label}` : `Hide ${label}`}
                    onClick={() => toggleCalendarVisibility(cal.id)}
                    className={cn(
                      'flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs transition-all',
                      hidden
                        ? 'opacity-40 hover:opacity-70 border-border'
                        : 'border-border hover:bg-accent',
                    )}
                  >
                    <div
                      className="size-2 rounded-full flex-shrink-0"
                      style={{ backgroundColor: hidden ? 'var(--color-muted-foreground)' : chipColor }}
                    />
                    <span className={cn('text-xs', hidden ? 'text-muted-foreground line-through' : 'text-foreground')}>
                      {label}
                    </span>
                  </button>
                )
              })}
            </div>

            {eventDialog}
          </div>
        </div>
      )}

      {/* Grid */}
      {fetching && !data ? (
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: isMobile ? 28 : 35 }).map((_, i) => (
            <Skeleton key={i} className={cn('rounded-md', isMobile ? 'h-14' : 'h-24')} />
          ))}
        </div>
      ) : view === 'month' ? (
        <div className={cn('flex flex-col', isMobile ? 'gap-0' : 'flex-1 min-h-0')}>
          <MonthGrid
            month={cursor}
            expanded={expanded}
            tz={tz}
            isMobile={isMobile}
            selectedDay={isMobile ? mobileDaySelectedStr : undefined}
            onDayClick={(date) => {
              if (isMobile) {
                setMobileDaySelected(date)
              } else {
                setCursor(date)
                setView('day')
              }
            }}
            onEventClick={openPreview}
          />
          {isMobile && (
            <MobileDayAgenda
              date={mobileDaySelected}
              expanded={expanded}
              tz={tz}
              onEventClick={openPreview}
              onCreateEvent={() => openCreate(mobileDaySelected)}
            />
          )}
        </div>
      ) : (
        <TimeGrid
          days={timeDays}
          expanded={expanded}
          tz={tz}
          onDayClick={(date) => {
            if (view === 'week') { setCursor(date); setView('day') }
            else openCreate(date)
          }}
          onEventClick={openPreview}
          onTimedCreate={(date, startMins, endMins) => openCreate(date, startMins, endMins)}
        />
      )}

      {/* Mobile FAB */}
      {isMobile && (
        <>
          {eventDialog}
          <button
            type="button"
            onClick={() => openCreate(view === 'month' ? mobileDaySelected : cursor)}
            disabled={calendars.length === 0}
            aria-label="New event"
            className="fixed right-4 z-40 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg active:scale-95 transition-transform disabled:opacity-50"
            style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 76px)' }}
          >
            <PlusIcon className="size-6" />
          </button>
        </>
      )}

      {/* Event preview — bottom drawer on mobile, popover on desktop */}
      {isMobile ? (
        <Drawer open={!!previewEvent} onOpenChange={(open) => { if (!open) closePreview() }} position="bottom">
          <DrawerPopup showBar>
            <DrawerPanel scrollable={false}>
              {previewEvent && (
                <EventPreview
                  event={previewEvent}
                  tz={tz}
                  calendarLabel={previewCalLabel}
                  onEdit={openEditFromPreview}
                  onClose={closePreview}
                />
              )}
            </DrawerPanel>
          </DrawerPopup>
        </Drawer>
      ) : (
        <Popover open={!!previewEvent} onOpenChange={(open) => { if (!open) closePreview() }}>
          <PopoverPopup anchor={previewAnchor} side="bottom" align="start" sideOffset={8}>
            {previewEvent && (
              <EventPreview
                event={previewEvent}
                tz={tz}
                calendarLabel={previewCalLabel}
                onEdit={openEditFromPreview}
                onClose={closePreview}
              />
            )}
          </PopoverPopup>
        </Popover>
      )}

      {/* Mobile calendar filter drawer */}
      {isMobile && (
        <Drawer open={filterOpen} onOpenChange={setFilterOpen} position="bottom">
          <DrawerPopup showBar>
            <DrawerHeader>
              <DrawerTitle>Calendars</DrawerTitle>
            </DrawerHeader>
            <DrawerPanel>
              <div className="flex flex-col gap-1">
                {calendars.map((cal) => {
                  const hidden = hiddenCalendars.has(cal.id)
                  const label = (cal.owner?.id ? calOwnerAliasMap.get(cal.owner.id) ?? cal.owner.displayName : null) ?? cal.name
                  const chipColor = cal.owner?.accentColor ?? cal.color
                  return (
                    <button
                      key={cal.id}
                      type="button"
                      onClick={() => toggleCalendarVisibility(cal.id)}
                      className="flex items-center gap-3 rounded-lg px-3 py-3 text-left hover:bg-accent active:bg-accent transition-colors"
                    >
                      <div
                        className={cn('size-3.5 rounded-full flex-shrink-0 transition-opacity', hidden ? 'opacity-30' : '')}
                        style={{ backgroundColor: chipColor }}
                      />
                      <span className={cn('text-sm flex-1', hidden ? 'text-muted-foreground line-through' : 'text-foreground')}>
                        {label}
                      </span>
                      <span className="text-xs text-muted-foreground">{hidden ? 'Hidden' : 'Visible'}</span>
                    </button>
                  )
                })}
              </div>
            </DrawerPanel>
          </DrawerPopup>
        </Drawer>
      )}
    </div>
  )
}
