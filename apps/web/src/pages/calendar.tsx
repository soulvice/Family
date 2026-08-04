import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { useQuery, useMutation, useSubscription } from 'urql'
import {
  addMonths, subMonths,
  addWeeks, subWeeks,
  startOfMonth, endOfMonth,
  startOfWeek, endOfWeek,
  eachDayOfInterval,
  format, parseISO,
  isSameMonth, isSameDay, isToday,
  differenceInDays,
} from 'date-fns'
import {
  ChevronLeftIcon, ChevronRightIcon, PlusIcon, Trash2Icon,
  RepeatIcon,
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
import { Skeleton } from '@/components/ui/skeleton'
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
import { ColorPicker } from '@/components/ui/color-picker'
import { cn } from '@/lib/utils'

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

type ViewMode = 'month' | 'week'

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
}

function expandEvents(
  calendars: GqlCalendar[],
  viewStart: Date,
  viewEnd: Date,
): ExpandedEvent[] {
  const results: ExpandedEvent[] = []
  const rangeStart = format(viewStart, 'yyyy-MM-dd')
  const rangeEnd = format(viewEnd, 'yyyy-MM-dd')

  for (const cal of calendars) {
    // Personal calendars use the owner's accent colour; shared/family calendars use cal.color
    const calendarColor = cal.owner?.accentColor ?? cal.color

    for (const ev of cal.events) {
      // Use local-date representation so UTC-stored times don't shift the date for UTC± users
      const evStartDate = format(parseISO(ev.start), 'yyyy-MM-dd')
      const rec = parseRecurrence(ev.recurrence)

      if (!rec) {
        const evEndDate = format(parseISO(ev.end), 'yyyy-MM-dd')
        if (evStartDate <= rangeEnd && evEndDate >= rangeStart) {
          results.push({ ...ev, calendarId: cal.id, calendarColor })
        }
        continue
      }

      let cur = evStartDate
      let safety = 0
      const durationMs = new Date(ev.end).getTime() - new Date(ev.start).getTime()
      // Preserve the local time-of-day for recurring instances
      const localTimeStr = format(parseISO(ev.start), "HH:mm:ss.SSS")
      const exceptions = new Set<string>(ev.exceptions ? JSON.parse(ev.exceptions) as string[] : [])

      while (cur <= rangeEnd && safety < 500) {
        safety++
        if (rec.endDate && cur > rec.endDate) break
        if (cur >= rangeStart && !exceptions.has(cur)) {
          const instanceStart = new Date(`${cur}T${localTimeStr}`).toISOString()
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

  // Date/time state (local strings)
  const initStart = (() => {
    if (editEvent) return editEvent.allDay ? editEvent.start.slice(0, 10) : format(parseISO(editEvent.start), "yyyy-MM-dd'T'HH:mm")
    if (defaultDate && defaultStartMins !== undefined) return `${format(defaultDate, 'yyyy-MM-dd')}T${minsToTimeStr(defaultStartMins)}`
    if (defaultDate) return format(defaultDate, "yyyy-MM-dd'T'09:00")
    return format(new Date(), "yyyy-MM-dd'T'09:00")
  })()
  const initEnd = (() => {
    if (editEvent) return editEvent.allDay ? editEvent.end.slice(0, 10) : format(parseISO(editEvent.end), "yyyy-MM-dd'T'HH:mm")
    if (defaultDate && defaultEndMins !== undefined) return `${format(defaultDate, 'yyyy-MM-dd')}T${minsToTimeStr(defaultEndMins)}`
    if (defaultDate) return format(defaultDate, "yyyy-MM-dd'T'10:00")
    return format(new Date(), "yyyy-MM-dd'T'10:00")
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

    const start = allDay ? `${startVal.slice(0, 10)}T00:00:00.000Z` : new Date(startVal).toISOString()
    const endRaw = endVal || startVal
    const end = allDay ? `${endRaw.slice(0, 10)}T23:59:59.999Z` : new Date(endRaw).toISOString()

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
      const occurrenceDate = format(parseISO(editEvent.start), 'yyyy-MM-dd')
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

          <ColorPicker value={eventColor} onChange={setEventColor} label="Event color" />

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
  onDayClick,
  onEventClick,
}: {
  month: Date
  expanded: ExpandedEvent[]
  onDayClick: (date: Date) => void
  onEventClick: (ev: ExpandedEvent) => void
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
      const startDate = ev.start.slice(0, 10)
      const endDate = ev.end.slice(0, 10)
      const isMultiDay = ev.allDay && endDate > startDate
      if (isMultiDay) continue
      const key = startDate
      const arr = m.get(key) ?? []
      arr.push(ev)
      m.set(key, arr)
    }
    return m
  }, [expanded])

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
          const wkDates = week.map((d) => format(d, 'yyyy-MM-dd'))
          const wkFirst = wkDates[0]!
          const wkLast = wkDates[6]!

          // Multi-day bars for this week
          const mdEvs = expanded.filter((ev) => {
            if (!ev.allDay) return false
            const s = ev.start.slice(0, 10)
            const e = ev.end.slice(0, 10)
            return e > s && s <= wkLast && e >= wkFirst
          }).sort((a, b) => {
            const as = a.start.slice(0, 10) < wkFirst ? wkFirst : a.start.slice(0, 10)
            const bs = b.start.slice(0, 10) < wkFirst ? wkFirst : b.start.slice(0, 10)
            return as.localeCompare(bs)
          })

          const rowsByCol = new Array(7).fill(0) as number[]
          const mBars: MBar[] = []
          for (const ev of mdEvs) {
            const sDate = ev.start.slice(0, 10) < wkFirst ? wkFirst : ev.start.slice(0, 10)
            const eDate = ev.end.slice(0, 10) > wkLast ? wkLast : ev.end.slice(0, 10)
            const sc = wkDates.indexOf(sDate)
            const ec = wkDates.indexOf(eDate)
            if (sc === -1 || ec === -1 || sc > ec) continue
            let row = 0
            for (let c = sc; c <= ec; c++) row = Math.max(row, rowsByCol[c] ?? 0)
            for (let c = sc; c <= ec; c++) rowsByCol[c] = row + 1
            mBars.push({
              startCol: sc, endCol: ec, row,
              label: ev.title, color: ev.color ?? ev.calendarColor, ev,
              clippedLeft: ev.start.slice(0, 10) < wkFirst,
              clippedRight: ev.end.slice(0, 10) > wkLast,
            })
          }

          return (
            <div
              key={wi}
              className="relative grid grid-cols-7 flex-1 border-b last:border-b-0"
              style={{ minHeight: 90 }}
            >
              {/* Multi-day bars */}
              {mBars.map((bar, bi) => {
                const bl = bar.clippedLeft, br = bar.clippedRight
                const c = bar.color
                return (
                  <button
                    key={bi}
                    type="button"
                    title={bar.label}
                    onClick={(e) => { e.stopPropagation(); onEventClick(bar.ev) }}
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
                const key = format(day, 'yyyy-MM-dd')
                const inMonth = isSameMonth(day, month)
                const todayDay = isToday(day)
                const dayEvents = (singleByDay.get(key) ?? []).slice(0, 4)
                const totalDayEvs = singleByDay.get(key)?.length ?? 0
                const barOffset = (rowsByCol[ci] ?? 0) * BAR_H

                return (
                  <div
                    key={key}
                    className={cn(
                      'border-r last:border-r-0 cursor-pointer select-none',
                      inMonth ? '' : 'bg-muted/30',
                    )}
                    onClick={() => onDayClick(day)}
                  >
                    {/* Date number */}
                    <div
                      className="flex items-center justify-end px-1.5"
                      style={{ height: DATE_ZONE_H }}
                    >
                      <span
                        className={cn(
                          'flex size-6 items-center justify-center rounded-full text-xs font-medium',
                          todayDay ? 'bg-primary text-primary-foreground' : '',
                          !inMonth ? 'text-muted-foreground' : '',
                        )}
                      >
                        {format(day, 'd')}
                      </span>
                    </div>

                    {/* Spacer for multi-day bars */}
                    {barOffset > 0 && <div style={{ height: barOffset }} />}

                    {/* Single-day event chips */}
                    <div className="flex flex-col gap-px px-1 pb-1">
                      {dayEvents.map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={(e) => { e.stopPropagation(); onEventClick(ev) }}
                          className="truncate rounded px-1 py-px text-left text-[11px] font-medium text-white hover:opacity-80"
                          style={{ backgroundColor: ev.color ?? ev.calendarColor }}
                          title={ev.title}
                        >
                          {!ev.allDay && (
                            <span className="mr-1 opacity-80">
                              {format(parseISO(ev.start), 'h:mm')}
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

// ─── Week grid ────────────────────────────────────────────────────────────────

function WeekGrid({
  weekStart,
  expanded,
  onDayClick,
  onEventClick,
  onTimedCreate,
}: {
  weekStart: Date
  expanded: ExpandedEvent[]
  onDayClick: (date: Date) => void
  onEventClick: (ev: ExpandedEvent) => void
  onTimedCreate: (date: Date, startMins: number, endMins: number) => void
}) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart)
    d.setDate(d.getDate() + i)
    return d
  })

  const gridRef = useRef<HTMLDivElement>(null)

  // Scroll to 7am on mount
  useEffect(() => {
    if (gridRef.current) {
      gridRef.current.scrollTop = 7 * HOUR_H
    }
  }, [])

  // All-day band multi-day bars
  const wkDates = days.map((d) => format(d, 'yyyy-MM-dd'))
  const wkFirst = wkDates[0]!
  const wkLast = wkDates[6]!

  const allDayMultiDay = expanded.filter((ev) => {
    if (!ev.allDay) return false
    const s = ev.start.slice(0, 10)
    const e = ev.end.slice(0, 10)
    return e > s && s <= wkLast && e >= wkFirst
  })

  const wkRowsByCol = new Array(7).fill(0) as number[]
  const wkBars: MBar[] = []
  for (const ev of allDayMultiDay) {
    const sDate = ev.start.slice(0, 10) < wkFirst ? wkFirst : ev.start.slice(0, 10)
    const eDate = ev.end.slice(0, 10) > wkLast ? wkLast : ev.end.slice(0, 10)
    const sc = wkDates.indexOf(sDate)
    const ec = wkDates.indexOf(eDate)
    if (sc === -1 || ec === -1 || sc > ec) continue
    let row = 0
    for (let c = sc; c <= ec; c++) row = Math.max(row, wkRowsByCol[c] ?? 0)
    for (let c = sc; c <= ec; c++) wkRowsByCol[c] = row + 1
    wkBars.push({
      startCol: sc, endCol: ec, row,
      label: ev.title, color: ev.color ?? ev.calendarColor, ev,
      clippedLeft: ev.start.slice(0, 10) < wkFirst,
      clippedRight: ev.end.slice(0, 10) > wkLast,
    })
  }
  const allDayBandH = Math.max(32, (Math.max(0, ...wkRowsByCol) + 1) * BAR_H + 8)

  // Per-day timed events layout
  const timedByDay = useMemo(() => {
    const m = new Map<string, ExpandedEvent[]>()
    for (const ev of expanded) {
      if (ev.allDay) continue
      const key = ev.start.slice(0, 10)
      const arr = m.get(key) ?? []
      arr.push(ev)
      m.set(key, arr)
    }
    return m
  }, [expanded])

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden rounded-lg border">
      {/* Column headers */}
      <div className="flex border-b bg-muted/30 flex-shrink-0" style={{ paddingLeft: TIME_COL_W }}>
        {days.map((d, i) => {
          const todayDay = isToday(d)
          return (
            <div
              key={i}
              className="flex flex-1 flex-col items-center py-2 cursor-pointer hover:bg-accent/50"
              onClick={() => onDayClick(d)}
            >
              <span className="text-xs font-medium text-muted-foreground">{DAY_LABELS[d.getDay()]}</span>
              <span className={cn(
                'flex size-7 items-center justify-center rounded-full text-sm font-semibold mt-0.5',
                todayDay ? 'bg-primary text-primary-foreground' : '',
              )}>
                {format(d, 'd')}
              </span>
            </div>
          )
        })}
      </div>

      {/* All-day band */}
      <div className="relative flex flex-shrink-0 border-b" style={{ height: allDayBandH }}>
        {/* Time label */}
        <div
          className="flex items-start justify-end border-r bg-muted/30 pt-1 pr-2"
          style={{ width: TIME_COL_W, flexShrink: 0 }}
        >
          <span className="text-[10px] text-muted-foreground">all‑day</span>
        </div>
        {/* Day cells */}
        <div className="relative flex flex-1">
          <div className="grid flex-1" style={{ gridTemplateColumns: `repeat(7, 1fr)` }}>
            {days.map((d, i) => {
              const key = format(d, 'yyyy-MM-dd')
              const singleAllDay = expanded.filter(
                (ev) => ev.allDay && ev.start.slice(0, 10) === key && ev.end.slice(0, 10) === key
              )
              return (
                <div
                  key={i}
                  className="border-r last:border-r-0 px-0.5 pt-1"
                  style={{ paddingTop: (wkRowsByCol[i] ?? 0) * BAR_H + 4 }}
                >
                  {singleAllDay.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => onEventClick(ev)}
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
                onClick={() => onEventClick(bar.ev)}
                className="absolute flex items-center truncate text-[11px] font-semibold hover:opacity-80"
                style={{
                  top: bar.row * BAR_H + 2,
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
        </div>
      </div>

      {/* Time grid */}
      <div ref={gridRef} className="flex flex-1 overflow-y-auto">
        {/* Hour labels */}
        <div className="relative flex-shrink-0 border-r bg-muted/30" style={{ width: TIME_COL_W, height: TOTAL_GRID_H }}>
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
        <div className="flex flex-1" style={{ height: TOTAL_GRID_H }}>
          {days.map((d, i) => {
            const key = format(d, 'yyyy-MM-dd')
            const colEvents = timedByDay.get(key) ?? []
            const layouts = layoutTimedEvents(colEvents)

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

                {/* Current time line */}
                {isToday(d) && (() => {
                  const now = new Date()
                  const mins = now.getHours() * 60 + now.getMinutes()
                  const y = minsToY(mins)
                  if (y < 0 || y > TOTAL_GRID_H) return null
                  return (
                    <div
                      className="absolute left-0 right-0 border-t-2 border-primary"
                      style={{ top: y, zIndex: 10 }}
                    >
                      <div className="absolute -left-1 -top-1.5 size-2.5 rounded-full bg-primary" />
                    </div>
                  )
                })()}

                {/* Click-drag layer */}
                <TimeGridClickLayer
                  onCreate={(startMins, endMins) => onTimedCreate(d, startMins, endMins)}
                />

                {/* Timed events */}
                {layouts.map(({ ev, col, totalCols }) => {
                  const startMins = new Date(ev.start).getHours() * 60 + new Date(ev.start).getMinutes()
                  const endMins = new Date(ev.end).getHours() * 60 + new Date(ev.end).getMinutes()
                  const top = minsToY(startMins)
                  const height = Math.max(minsToY(endMins) - top, HOUR_H / 2)
                  const widthPct = 100 / totalCols
                  const leftPct = col * widthPct
                  const rec = parseRecurrence(ev.recurrence)
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={(e) => { e.stopPropagation(); onEventClick(ev) }}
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
                        {format(parseISO(ev.start), 'h:mm')}–{format(parseISO(ev.end), 'h:mm a')}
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

  const [view, setView] = useState<ViewMode>('month')
  const [cursor, setCursor] = useState(new Date())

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

  const calOwnerAliasMap = useMemo(() => {
    const members = (data?.family?.members ?? []) as Array<{ alias: string | null; user: { id: string } }>
    return new Map(members.map((m) => [m.user.id, m.alias] as const))
  }, [data?.family?.members])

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

  function openCreate(date: Date, startMins?: number, endMins?: number) {
    setEditTarget(undefined)
    setSelectedDate(date)
    setDefaultStartMins(startMins)
    setDefaultEndMins(endMins)
    setDialogOpen(true)
  }

  function openEdit(ev: ExpandedEvent) {
    setEditTarget(ev)
    setSelectedDate(undefined)
    setDefaultStartMins(undefined)
    setDefaultEndMins(undefined)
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
    return {
      viewStart: startOfWeek(cursor),
      viewEnd: endOfWeek(cursor),
    }
  }, [view, cursor])

  const expanded = useMemo(
    () => expandEvents(calendars, viewStart, viewEnd).filter((ev) => !hiddenCalendars.has(ev.calendarId)),
    [calendars, viewStart, viewEnd, hiddenCalendars],
  )

  function prev() {
    setCursor((c) => view === 'month' ? subMonths(c, 1) : subWeeks(c, 1))
  }
  function next() {
    setCursor((c) => view === 'month' ? addMonths(c, 1) : addWeeks(c, 1))
  }

  const weekStart = startOfWeek(cursor)

  const title = view === 'month'
    ? format(cursor, 'MMMM yyyy')
    : (() => {
        const s = weekStart
        const e = new Date(s); e.setDate(e.getDate() + 6)
        if (s.getMonth() === e.getMonth()) return `${format(s, 'MMM d')}–${format(e, 'd, yyyy')}`
        return `${format(s, 'MMM d')} – ${format(e, 'MMM d, yyyy')}`
      })()

  return (
    <div className="flex h-full flex-col gap-3">
      {calendars.map((cal) => (
        <CalendarSubscriber key={cal.id} calendarId={cal.id} onPayload={handleSubPayload} />
      ))}

      {/* Header */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          {/* View toggle */}
          <div className="flex overflow-hidden rounded-md border text-sm">
            {(['month', 'week'] as const).map((v) => (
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
          <Button type="button" variant="outline" size="sm" onClick={() => setCursor(new Date())}>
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

          <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open) closeDialog() }}>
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
            {dialogOpen && calendars.length > 0 && (
              <EventDialog
                calendars={calendars}
                calOwnerAliasMap={calOwnerAliasMap}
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
        </div>
      </div>

      {/* Grid */}
      {fetching && !data ? (
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: 35 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-md" />
          ))}
        </div>
      ) : view === 'month' ? (
        <MonthGrid
          month={cursor}
          expanded={expanded}
          onDayClick={(date) => openCreate(date)}
          onEventClick={openEdit}
        />
      ) : (
        <WeekGrid
          weekStart={weekStart}
          expanded={expanded}
          onDayClick={(date) => openCreate(date)}
          onEventClick={openEdit}
          onTimedCreate={(date, startMins, endMins) => openCreate(date, startMins, endMins)}
        />
      )}
    </div>
  )
}
