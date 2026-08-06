import * as React from 'react'
import { useState } from 'react'
import { addDays, format, parseISO } from 'date-fns'
import { CalendarIcon } from 'lucide-react'
import type { DateRange, DropdownProps } from '@daypicker/react'
import { Calendar } from '@/components/ui/calendar'
import { Button } from '@/components/ui/button'
import { Popover, PopoverTrigger, PopoverPopup } from '@/components/ui/popover'
import {
  Combobox,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
} from '@/components/ui/combobox'
import { cn } from '@/lib/utils'

// ─── Dropdown used inside the birthday calendar caption ───────────────────────

interface DropdownItem {
  disabled?: boolean
  label: string
  value: string
}

function CalendarDropdown(props: DropdownProps) {
  const { options, value, onChange, 'aria-label': ariaLabel } = props

  const items: DropdownItem[] =
    options?.map((option) => ({
      disabled: option.disabled,
      label: option.label,
      value: option.value.toString(),
    })) ?? []

  const selectedItem = items.find((item) => item.value === value?.toString())

  function handleValueChange(newValue: DropdownItem | null) {
    if (onChange && newValue) {
      const syntheticEvent = {
        target: { value: newValue.value },
      } as React.ChangeEvent<HTMLSelectElement>
      onChange(syntheticEvent)
    }
  }

  return (
    <Combobox
      aria-label={ariaLabel}
      autoHighlight
      items={items}
      onValueChange={handleValueChange}
      value={selectedItem}
    >
      <ComboboxInput
        className="**:[input]:w-0 **:[input]:flex-1"
        onFocus={(e) => e.currentTarget.select()}
      />
      <ComboboxPopup aria-label={ariaLabel}>
        <ComboboxEmpty>No items found.</ComboboxEmpty>
        <ComboboxList>
          {(item: DropdownItem) => (
            <ComboboxItem disabled={item.disabled} key={item.value} value={item}>
              {item.label}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  )
}

// ─── Birthday picker (dropdown month/year navigation) ────────────────────────

interface BirthdayPickerProps {
  value: string         // 'yyyy-MM-dd' or ''
  onChange: (value: string) => void
  placeholder?: string
  className?: string
}

export function BirthdayPicker({
  value,
  onChange,
  placeholder = 'Pick a date',
  className,
}: BirthdayPickerProps) {
  const date = value ? parseISO(value) : undefined
  const [open, setOpen] = useState(false)

  function select(d: Date | undefined) {
    onChange(d ? format(d, 'yyyy-MM-dd') : '')
    if (d) setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            className={cn('w-full justify-start font-normal', !date && 'text-muted-foreground', className)}
          />
        }
      >
        <CalendarIcon className="size-4 shrink-0" />
        {date ? format(date, 'd MMM yyyy') : <span>{placeholder}</span>}
      </PopoverTrigger>
      <PopoverPopup align="start" className="p-0">
        <div className="flex flex-col">
          <Calendar
            captionLayout="dropdown"
            components={{ Dropdown: CalendarDropdown }}
            defaultMonth={date}
            endMonth={new Date()}
            mode="single"
            onSelect={select}
            selected={date}
            startMonth={new Date(1900, 0)}
          />
          {date && (
            <div className="border-t px-3 py-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full justify-start text-muted-foreground"
                onClick={() => { onChange(''); setOpen(false) }}
              >
                Clear
              </Button>
            </div>
          )}
        </div>
      </PopoverPopup>
    </Popover>
  )
}

// ─── Single date picker ───────────────────────────────────────────────────────

interface DatePickerProps {
  value: string         // 'yyyy-MM-dd' or ''
  onChange: (value: string) => void
  placeholder?: string
  min?: string
  className?: string
}

export function DatePicker({
  value,
  onChange,
  placeholder = 'Pick a date',
  min,
  className,
}: DatePickerProps) {
  const date = value ? parseISO(value) : undefined
  const [month, setMonth] = useState<Date>(date ?? new Date())
  const [open, setOpen] = useState(false)
  const today = new Date()
  const minDate = min ? parseISO(min) : undefined

  function select(d: Date | undefined) {
    onChange(d ? format(d, 'yyyy-MM-dd') : '')
    if (d) { setMonth(d); setOpen(false) }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            className={cn('w-full justify-start font-normal', !date && 'text-muted-foreground', className)}
          />
        }
      >
        <CalendarIcon className="size-4 shrink-0" />
        {date ? format(date, 'd MMM yyyy') : <span>{placeholder}</span>}
      </PopoverTrigger>
      <PopoverPopup align="start" className="p-0">
        <div className="flex">
          {/* Quick shortcuts */}
          <div className="flex flex-col gap-0.5 border-r p-2">
            {[
              { label: 'Today', d: today },
              { label: 'Tomorrow', d: addDays(today, 1) },
              { label: 'In a week', d: addDays(today, 7) },
            ].map(({ label, d }) => (
              <Button key={label} type="button" variant="ghost" size="sm" className="w-full justify-start" onClick={() => select(d)}>
                {label}
              </Button>
            ))}
            {date && (
              <Button type="button" variant="ghost" size="sm" className="w-full justify-start text-muted-foreground" onClick={() => { onChange(''); setOpen(false) }}>
                Clear
              </Button>
            )}
          </div>
          <Calendar
            mode="single"
            month={month}
            onMonthChange={setMonth}
            selected={date}
            onSelect={select}
            disabled={minDate ? { before: minDate } : undefined}
          />
        </div>
      </PopoverPopup>
    </Popover>
  )
}

// ─── Date + time picker ───────────────────────────────────────────────────────

interface DateTimePickerProps {
  value: string         // 'yyyy-MM-ddTHH:mm' (local) or ''
  onChange: (value: string) => void
  placeholder?: string
  className?: string
  clearable?: boolean
}

export function DateTimePicker({
  value,
  onChange,
  placeholder = 'Pick date & time',
  className,
  clearable,
}: DateTimePickerProps) {
  const [open, setOpen] = useState(false)

  const datePart = value ? value.slice(0, 10) : ''
  const timePart = value ? (value.slice(11, 16) || '00:00') : '00:00'

  const date = datePart ? parseISO(datePart) : undefined
  const [month, setMonth] = useState<Date>(date ?? new Date())
  const today = new Date()

  function selectDate(d: Date | undefined) {
    if (!d) { onChange(''); return }
    const dateStr = format(d, 'yyyy-MM-dd')
    setMonth(d)
    onChange(`${dateStr}T${timePart}`)
    // Don't close — let user set time too
  }

  function changeTime(t: string) {
    if (!datePart) {
      const dateStr = format(today, 'yyyy-MM-dd')
      onChange(`${dateStr}T${t}`)
    } else {
      onChange(`${datePart}T${t}`)
    }
  }

  const label = date
    ? `${format(date, 'd MMM yyyy')} ${timePart}`
    : null

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            className={cn('w-full justify-start font-normal', !date && 'text-muted-foreground', className)}
          />
        }
      >
        <CalendarIcon className="size-4 shrink-0" />
        {label ?? <span>{placeholder}</span>}
      </PopoverTrigger>
      <PopoverPopup align="start" className="p-0">
        <div className="flex">
          {/* Quick shortcuts */}
          <div className="flex flex-col gap-0.5 border-r p-2">
            {[
              { label: 'Today', d: today },
              { label: 'Tomorrow', d: addDays(today, 1) },
              { label: 'In a week', d: addDays(today, 7) },
            ].map(({ label, d }) => (
              <Button key={label} type="button" variant="ghost" size="sm" className="w-full justify-start" onClick={() => {
                const dateStr = format(d, 'yyyy-MM-dd')
                setMonth(d)
                onChange(`${dateStr}T${timePart}`)
              }}>
                {label}
              </Button>
            ))}
            {clearable && date && (
              <Button type="button" variant="ghost" size="sm" className="w-full justify-start text-muted-foreground" onClick={() => { onChange(''); setOpen(false) }}>
                Clear
              </Button>
            )}
          </div>
          <div className="flex flex-col">
            <Calendar
              mode="single"
              month={month}
              onMonthChange={setMonth}
              selected={date}
              onSelect={selectDate}
            />
            {/* Time row */}
            <div className="flex items-center gap-2 border-t px-3 py-2">
              <span className="text-xs text-muted-foreground">Time</span>
              <input
                type="time"
                value={timePart}
                onChange={(e) => changeTime(e.target.value)}
                className="flex-1 rounded-md border bg-background px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
              <Button type="button" size="sm" onClick={() => setOpen(false)}>Done</Button>
            </div>
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  )
}

// ─── Date range picker ────────────────────────────────────────────────────────

interface DateRangePickerProps {
  start: string          // 'yyyy-MM-dd' or ''
  end: string
  onChange: (start: string, end: string) => void
  placeholder?: string
  className?: string
}

export function DateRangePicker({
  start,
  end,
  onChange,
  placeholder = 'Pick date range',
  className,
}: DateRangePickerProps) {
  const startDate = start ? parseISO(start) : undefined
  const endDate = end ? parseISO(end) : undefined
  const range: DateRange | undefined = startDate ? { from: startDate, to: endDate } : undefined

  const [month, setMonth] = useState<Date>(startDate ?? new Date())
  const [open, setOpen] = useState(false)

  function handleSelect(selected: DateRange | undefined) {
    const s = selected?.from ? format(selected.from, 'yyyy-MM-dd') : ''
    const e = selected?.to ? format(selected.to, 'yyyy-MM-dd') : ''
    onChange(s, e)
    if (selected?.from) setMonth(selected.from)
    if (selected?.to) setOpen(false)
  }

  const label = startDate
    ? endDate && endDate > startDate
      ? `${format(startDate, 'd MMM')} → ${format(endDate, 'd MMM yyyy')}`
      : format(startDate, 'd MMM yyyy')
    : null

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            className={cn('w-full justify-start font-normal', !startDate && 'text-muted-foreground', className)}
          />
        }
      >
        <CalendarIcon className="size-4 shrink-0" />
        {label ?? <span>{placeholder}</span>}
      </PopoverTrigger>
      <PopoverPopup align="start" className="p-0">
        <Calendar
          mode="range"
          month={month}
          onMonthChange={setMonth}
          selected={range}
          onSelect={handleSelect}
          numberOfMonths={2}
        />
      </PopoverPopup>
    </Popover>
  )
}
