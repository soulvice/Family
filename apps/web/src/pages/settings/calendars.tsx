import { useState } from 'react'
import { useQuery, useMutation } from 'urql'
import { PlusIcon, PencilIcon, Trash2Icon, EraserIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from '@/components/ui/card'
import { Dialog, DialogClose, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldLabel } from '@/components/ui/field'
import { Form } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { ColorPickerPopover } from '@/components/ui/color-picker'
import { useAuth } from '@/contexts/auth-context'
import {
  FAMILY_CALENDARS_SETTINGS_QUERY,
  CREATE_CALENDAR_MUTATION,
  UPDATE_CALENDAR_MUTATION,
  DELETE_CALENDAR_MUTATION,
  CLEAR_CALENDAR_MUTATION,
  type GqlCalendarInfo,
} from '@/lib/gql'

// ─── Add calendar dialog ──────────────────────────────────────────────────────

function AddCalendarDialog({
  familyId,
  open,
  onClose,
  onAdded,
}: {
  familyId: string
  open: boolean
  onClose: () => void
  onAdded: () => void
}) {
  const [, createCalendar] = useMutation(CREATE_CALENDAR_MUTATION)
  const [color, setColor] = useState('#3B82F6')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    const data = new FormData(e.currentTarget)
    const name = String(data.get('name') ?? '').trim()
    if (!name) { setError('Name is required'); return }

    setLoading(true)
    const result = await createCalendar({ familyId, name, color })
    setLoading(false)

    if (result.error) {
      setError(result.error.graphQLErrors[0]?.message ?? 'Failed to create calendar')
    } else {
      onAdded()
      onClose()
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPopup bottomStickOnMobile={false}>
        <DialogHeader>
          <DialogTitle>Add calendar</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <Form className="flex flex-col gap-4" onSubmit={handleSubmit}>
            <Field>
              <FieldLabel>Name</FieldLabel>
              <Input name="name" placeholder="Billing, Events, School…" required autoFocus />
            </Field>
            <Field>
              <FieldLabel>Color</FieldLabel>
              <ColorPickerPopover value={color} onChange={(c) => setColor(c ?? '#3B82F6')} />
            </Field>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex gap-2 justify-end">
              <DialogClose render={<Button variant="ghost" type="button" />}>Cancel</DialogClose>
              <Button type="submit" loading={loading}>Create</Button>
            </div>
          </Form>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  )
}

// ─── Edit calendar dialog ─────────────────────────────────────────────────────

function EditCalendarDialog({
  calendar,
  open,
  onClose,
  onSaved,
}: {
  calendar: GqlCalendarInfo
  open: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const [, updateCalendar] = useMutation(UPDATE_CALENDAR_MUTATION)
  const [color, setColor] = useState(calendar.color)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    const data = new FormData(e.currentTarget)
    const name = String(data.get('name') ?? '').trim()
    if (!name) { setError('Name is required'); return }

    setLoading(true)
    const result = await updateCalendar({ id: calendar.id, name, color })
    setLoading(false)

    if (result.error) {
      setError(result.error.graphQLErrors[0]?.message ?? 'Failed to update calendar')
    } else {
      onSaved()
      onClose()
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPopup bottomStickOnMobile={false}>
        <DialogHeader>
          <DialogTitle>Edit calendar</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <Form className="flex flex-col gap-4" onSubmit={handleSubmit}>
            <Field>
              <FieldLabel>Name</FieldLabel>
              <Input name="name" defaultValue={calendar.name} required />
            </Field>
            <Field>
              <FieldLabel>Color</FieldLabel>
              <ColorPickerPopover value={color} onChange={(c) => setColor(c ?? calendar.color)} />
            </Field>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex gap-2 justify-end">
              <DialogClose render={<Button variant="ghost" type="button" />}>Cancel</DialogClose>
              <Button type="submit" loading={loading}>Save changes</Button>
            </div>
          </Form>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  )
}

// ─── Calendar row ─────────────────────────────────────────────────────────────

function CalendarRow({
  calendar,
  onEdit,
  onDelete,
  onClear,
}: {
  calendar: GqlCalendarInfo
  onEdit: (cal: GqlCalendarInfo) => void
  onDelete: (cal: GqlCalendarInfo) => void
  onClear: (cal: GqlCalendarInfo) => void
}) {
  const isMemberCalendar = calendar.owner != null
  const displayColor = calendar.owner?.accentColor ?? calendar.color

  return (
    <div className="flex items-center gap-3 rounded-xl border p-3">
      <div
        className="size-3 flex-shrink-0 rounded-full"
        style={{ backgroundColor: displayColor }}
      />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium truncate">{calendar.name}</p>
        <p className="text-xs text-muted-foreground">
          {calendar.owner ? `${calendar.owner.displayName}'s calendar` : 'Family calendar'}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          title="Edit calendar"
          onClick={() => onEdit(calendar)}
          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          <PencilIcon className="size-4" />
        </button>
        {isMemberCalendar ? (
          <button
            type="button"
            title="Clear all events"
            onClick={() => onClear(calendar)}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-destructive transition-colors"
          >
            <EraserIcon className="size-4" />
          </button>
        ) : (
          <button
            type="button"
            title="Delete calendar"
            onClick={() => onDelete(calendar)}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-destructive transition-colors"
          >
            <Trash2Icon className="size-4" />
          </button>
        )}
      </div>
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export function CalendarsSettingsPage() {
  const { user } = useAuth()
  const familyId = user?.memberships?.[0]?.family?.id ?? ''

  const [{ data, fetching }, refetch] = useQuery({
    query: FAMILY_CALENDARS_SETTINGS_QUERY,
    variables: { familyId },
    pause: !familyId,
  })

  const [, deleteCalendar] = useMutation(DELETE_CALENDAR_MUTATION)
  const [, clearCalendar] = useMutation(CLEAR_CALENDAR_MUTATION)

  const [showAdd, setShowAdd] = useState(false)
  const [editTarget, setEditTarget] = useState<GqlCalendarInfo | null>(null)

  const calendars: GqlCalendarInfo[] = data?.family?.calendars ?? []

  function handleRefetch() {
    refetch({ requestPolicy: 'network-only' })
  }

  async function handleDelete(calendar: GqlCalendarInfo) {
    if (!confirm(`Delete "${calendar.name}"? All events in this calendar will also be deleted.`)) return
    await deleteCalendar({ id: calendar.id })
    handleRefetch()
  }

  async function handleClear(calendar: GqlCalendarInfo) {
    if (!confirm(`Clear all events from "${calendar.name}"? This cannot be undone.`)) return
    await clearCalendar({ id: calendar.id })
    handleRefetch()
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <div>
              <CardTitle>Calendars</CardTitle>
              <CardDescription>
                {calendars.length} {calendars.length === 1 ? 'calendar' : 'calendars'}
              </CardDescription>
            </div>
            <Button size="sm" onClick={() => setShowAdd(true)}>
              <PlusIcon className="size-4" />
              Add calendar
            </Button>
          </div>
        </CardHeader>
        <CardPanel className="flex flex-col gap-2">
          {fetching && !data ? (
            <div className="flex justify-center py-6">
              <div className="size-5 animate-spin rounded-full border-2 border-muted-foreground border-t-foreground" />
            </div>
          ) : calendars.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">No calendars yet</p>
          ) : (
            calendars.map((cal) => (
              <CalendarRow
                key={cal.id}
                calendar={cal}
                onEdit={setEditTarget}
                onDelete={handleDelete}
                onClear={handleClear}
              />
            ))
          )}
        </CardPanel>
      </Card>

      <AddCalendarDialog
        familyId={familyId}
        open={showAdd}
        onClose={() => setShowAdd(false)}
        onAdded={handleRefetch}
      />

      {editTarget && (
        <EditCalendarDialog
          calendar={editTarget}
          open={true}
          onClose={() => setEditTarget(null)}
          onSaved={handleRefetch}
        />
      )}
    </div>
  )
}
