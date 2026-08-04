import { useState, useMemo } from 'react'
import { useQuery, useMutation } from 'urql'
import { format, parseISO, isToday, isPast, isFuture, startOfDay } from 'date-fns'
import {
  PlusIcon, Trash2Icon, CheckCircle2Icon, CircleIcon,
  CalendarIcon, ClockIcon, PencilIcon,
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
import { Skeleton } from '@/components/ui/skeleton'
import { toastManager } from '@/components/ui/toast'
import { DateTimePicker } from '@/components/ui/date-picker'
import {
  REMINDERS_QUERY,
  FAMILY_REMINDERS_QUERY,
  FAMILY_MEMBERS_QUERY,
  CREATE_REMINDER_MUTATION,
  UPDATE_REMINDER_MUTATION,
  TOGGLE_REMINDER_MUTATION,
  DELETE_REMINDER_MUTATION,
  type GqlReminder,
  type GqlReminderWithOwner,
} from '@/lib/gql'
import { useAuth } from '@/contexts/auth-context'
import { cn } from '@/lib/utils'

// ─── Reminder form dialog ─────────────────────────────────────────────────────

function ReminderDialog({
  reminder,
  onClose,
  onSaved,
}: {
  reminder?: GqlReminder
  onClose: () => void
  onSaved: (r: GqlReminder) => void
}) {
  const isEdit = Boolean(reminder)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const initDue = reminder?.dueAt
    ? format(parseISO(reminder.dueAt), "yyyy-MM-dd'T'HH:mm")
    : ''
  const [dueVal, setDueVal] = useState(initDue)

  const [, createReminder] = useMutation(CREATE_REMINDER_MUTATION)
  const [, updateReminder] = useMutation(UPDATE_REMINDER_MUTATION)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setFormError(null)
    const fd = new FormData(e.currentTarget)
    const title = String(fd.get('title') ?? '').trim()
    const notes = String(fd.get('notes') ?? '').trim() || null
    const dueAt = dueVal ? new Date(dueVal).toISOString() : null

    if (!title) { setFormError('Title is required'); return }

    setSaving(true)
    try {
      if (isEdit && reminder) {
        const result = await updateReminder({ id: reminder.id, title, notes, dueAt })
        if (result.error) throw new Error(result.error.graphQLErrors[0]?.message ?? 'Update failed')
        onSaved(result.data.updateReminder)
        toastManager.add({ title: 'Reminder updated' })
      } else {
        const result = await createReminder({ input: { title, notes, dueAt } })
        if (result.error) throw new Error(result.error.graphQLErrors[0]?.message ?? 'Create failed')
        onSaved(result.data.createReminder)
        toastManager.add({ title: 'Reminder created' })
      }
      onClose()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setSaving(false)
    }
  }

  return (
    <DialogPopup className="w-full max-w-sm">
      <Form className="contents" onSubmit={handleSubmit}>
        <div className="flex items-start justify-between gap-4 p-6 pb-2">
          <div>
            <DialogTitle>{isEdit ? 'Edit reminder' : 'New reminder'}</DialogTitle>
            <DialogDescription className="sr-only">Fill in reminder details</DialogDescription>
          </div>
          <DialogClose render={<Button type="button" variant="ghost" size="icon-sm" aria-label="Close" />} />
        </div>

        <div className="flex flex-col gap-3 px-6 py-4">
          <Field>
            <FieldLabel>Title</FieldLabel>
            <Input name="title" defaultValue={reminder?.title} autoFocus required placeholder="Reminder title" />
            {formError && <FieldError>{formError}</FieldError>}
          </Field>
          <Field>
            <FieldLabel>Due date</FieldLabel>
            <DateTimePicker
              value={dueVal}
              onChange={setDueVal}
              placeholder="No due date"
              clearable
            />
          </Field>
          <Field>
            <FieldLabel>Notes</FieldLabel>
            <Input name="notes" defaultValue={reminder?.notes ?? ''} placeholder="Optional" />
          </Field>
        </div>

        <div className="flex justify-end gap-2 border-t px-6 py-4">
          <DialogClose render={<Button type="button" variant="outline">Cancel</Button>} />
          <Button type="submit" loading={saving}>
            {isEdit ? 'Save' : 'Create'}
          </Button>
        </div>
      </Form>
    </DialogPopup>
  )
}

// ─── Reminder row ─────────────────────────────────────────────────────────────

function ReminderRow({
  reminder,
  canEdit,
  onToggle,
  onEdit,
  onDelete,
}: {
  reminder: GqlReminder
  canEdit: boolean
  onToggle: (r: GqlReminder) => void
  onEdit: (r: GqlReminder) => void
  onDelete: (r: GqlReminder) => void
}) {
  const overdue = !reminder.done && reminder.dueAt && isPast(parseISO(reminder.dueAt)) && !isToday(parseISO(reminder.dueAt))
  const dueToday = reminder.dueAt && isToday(parseISO(reminder.dueAt))

  return (
    <div
      className={cn(
        'flex items-start gap-3 rounded-lg border px-3 py-3 transition-colors',
        reminder.done ? 'bg-muted/40 opacity-60' : 'bg-card hover:bg-muted/20',
      )}
    >
      <button
        type="button"
        onClick={() => canEdit && onToggle(reminder)}
        disabled={!canEdit}
        className={cn(
          'mt-0.5 flex-shrink-0 text-muted-foreground transition-colors',
          canEdit ? 'hover:text-primary cursor-pointer' : 'cursor-default',
        )}
        aria-label={reminder.done ? 'Mark undone' : 'Mark done'}
      >
        {reminder.done
          ? <CheckCircle2Icon className="size-5 text-primary" />
          : <CircleIcon className="size-5" />
        }
      </button>

      <div className="flex-1 min-w-0">
        <p className={cn('text-sm font-medium', reminder.done ? 'line-through text-muted-foreground' : '')}>
          {reminder.title}
        </p>
        {reminder.notes && (
          <p className="mt-0.5 text-xs text-muted-foreground truncate">{reminder.notes}</p>
        )}
        {reminder.dueAt && (
          <div className={cn(
            'mt-1 flex items-center gap-1 text-xs',
            overdue ? 'text-destructive font-medium' : dueToday ? 'text-amber-500 font-medium' : 'text-muted-foreground',
          )}>
            {overdue ? <ClockIcon className="size-3" /> : <CalendarIcon className="size-3" />}
            {format(parseISO(reminder.dueAt), 'MMM d, yyyy h:mm a')}
            {overdue && ' · Overdue'}
            {dueToday && !overdue && ' · Today'}
          </div>
        )}
      </div>

      {canEdit && (
        <div className="flex items-center gap-1 flex-shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => onEdit(reminder)}
            className="size-7 text-muted-foreground"
            aria-label="Edit"
          >
            <PencilIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => onDelete(reminder)}
            className="size-7 text-muted-foreground hover:text-destructive"
            aria-label="Delete"
          >
            <Trash2Icon className="size-3.5" />
          </Button>
        </div>
      )}
    </div>
  )
}

// ─── Grouped list helpers ─────────────────────────────────────────────────────

type ReminderGroup = { label: string; reminders: GqlReminder[] }

function buildGroups(reminders: GqlReminder[]): ReminderGroup[] {
  const active = reminders.filter((r) => !r.done)
  const done = reminders.filter((r) => r.done)
  const sort = (arr: GqlReminder[]) => arr.sort((a, b) => (a.dueAt ?? '').localeCompare(b.dueAt ?? ''))

  return [
    { label: 'Overdue', reminders: sort(active.filter((r) => r.dueAt && isPast(parseISO(r.dueAt)) && !isToday(parseISO(r.dueAt)))) },
    { label: 'Today', reminders: sort(active.filter((r) => r.dueAt && isToday(parseISO(r.dueAt)))) },
    { label: 'Upcoming', reminders: sort(active.filter((r) => r.dueAt && isFuture(parseISO(r.dueAt)) && !isToday(parseISO(r.dueAt)))) },
    { label: 'No date', reminders: active.filter((r) => !r.dueAt).sort((a, b) => a.createdAt.localeCompare(b.createdAt)) },
    { label: 'Done', reminders: done.slice(0, 20) },
  ]
}

// ─── My reminders (all roles) ─────────────────────────────────────────────────

function MyReminders({
  onEdit,
}: {
  onEdit: (r: GqlReminder) => void
}) {
  const [{ data, fetching }, refetch] = useQuery({
    query: REMINDERS_QUERY,
    variables: {},
    requestPolicy: 'cache-and-network',
  })
  const [, toggleReminder] = useMutation(TOGGLE_REMINDER_MUTATION)
  const [, deleteReminder] = useMutation(DELETE_REMINDER_MUTATION)

  const reminders: GqlReminder[] = useMemo(() => data?.reminders ?? [], [data?.reminders])
  const groups = useMemo(() => buildGroups(reminders), [reminders])

  async function handleToggle(r: GqlReminder) {
    await toggleReminder({ id: r.id })
    refetch({ requestPolicy: 'network-only' })
  }

  async function handleDelete(r: GqlReminder) {
    await deleteReminder({ id: r.id })
    toastManager.add({ title: 'Reminder deleted' })
    refetch({ requestPolicy: 'network-only' })
  }

  if (fetching && !data) {
    return (
      <div className="flex flex-col gap-2">
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14 rounded-lg" />)}
      </div>
    )
  }

  if (reminders.length === 0) return null

  return (
    <div className="flex flex-col gap-6">
      {groups.map(({ label, reminders: items }) => {
        if (label !== 'Done' && items.length === 0) return null
        return (
          <section key={label}>
            <h2 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {label}
              {items.length > 0 && (
                <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium">{items.length}</span>
              )}
            </h2>
            {items.length === 0 ? (
              <p className="text-sm text-muted-foreground italic">All caught up!</p>
            ) : (
              <div className="flex flex-col gap-2">
                {items.map((r) => (
                  <ReminderRow key={r.id} reminder={r} canEdit onToggle={handleToggle} onEdit={onEdit} onDelete={handleDelete} />
                ))}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}

// ─── Family reminders (owner / parent) ───────────────────────────────────────

function FamilyReminders({
  familyId,
  currentUserId,
  onEdit,
}: {
  familyId: string
  currentUserId: string
  onEdit: (r: GqlReminder) => void
}) {
  const [{ data, fetching }, refetch] = useQuery({
    query: FAMILY_REMINDERS_QUERY,
    variables: { familyId },
    requestPolicy: 'cache-and-network',
  })
  const [{ data: membersData }] = useQuery({
    query: FAMILY_MEMBERS_QUERY,
    variables: { familyId },
    pause: !familyId,
  })
  const aliasMap = useMemo(() => {
    const members = (membersData?.family?.members ?? []) as Array<{ alias: string | null; user: { id: string } }>
    return new Map(members.map((m) => [m.user.id, m.alias] as const))
  }, [membersData])

  const [, toggleReminder] = useMutation(TOGGLE_REMINDER_MUTATION)
  const [, deleteReminder] = useMutation(DELETE_REMINDER_MUTATION)

  const reminders: GqlReminderWithOwner[] = useMemo(
    () => (data?.familyReminders ?? []) as GqlReminderWithOwner[],
    [data?.familyReminders],
  )

  async function handleToggle(r: GqlReminder) {
    await toggleReminder({ id: r.id })
    refetch({ requestPolicy: 'network-only' })
  }

  async function handleDelete(r: GqlReminder) {
    await deleteReminder({ id: r.id })
    toastManager.add({ title: 'Reminder deleted' })
    refetch({ requestPolicy: 'network-only' })
  }

  // Group by owner
  const byMember = useMemo(() => {
    const map = new Map<string, { owner: GqlReminderWithOwner['owner']; reminders: GqlReminder[] }>()
    for (const r of reminders) {
      const entry = map.get(r.owner.id) ?? { owner: r.owner, reminders: [] }
      entry.reminders.push(r)
      map.set(r.owner.id, entry)
    }
    // Put current user first
    const sorted = [...map.entries()].sort(([a], [b]) => {
      if (a === currentUserId) return -1
      if (b === currentUserId) return 1
      return 0
    })
    return sorted
  }, [reminders, currentUserId])

  if (fetching && !data) {
    return (
      <div className="flex flex-col gap-2">
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14 rounded-lg" />)}
      </div>
    )
  }

  if (byMember.length === 0) {
    return <p className="text-sm text-muted-foreground italic">No reminders across the family yet.</p>
  }

  return (
    <div className="flex flex-col gap-8">
      {byMember.map(([, { owner, reminders: memberReminders }]) => {
        const groups = buildGroups(memberReminders)
        const isMe = owner.id === currentUserId
        const hasItems = memberReminders.length > 0

        return (
          <section key={owner.id}>
            {/* Member header */}
            <div className="mb-3 flex items-center gap-2">
              {owner.avatarUrl ? (
                <img src={owner.avatarUrl} alt="" className="size-6 rounded-full object-cover" />
              ) : (
                <div
                  className="flex size-6 items-center justify-center rounded-full text-[10px] font-bold text-white"
                  style={{ backgroundColor: owner.accentColor }}
                >
                  {owner.displayName.charAt(0).toUpperCase()}
                </div>
              )}
              <span className="text-sm font-semibold">
                {isMe ? 'Me' : (aliasMap.get(owner.id) ?? owner.displayName)}
              </span>
              <span className="text-xs text-muted-foreground">
                {memberReminders.filter((r) => !r.done).length} active
              </span>
            </div>

            {!hasItems ? (
              <p className="text-sm text-muted-foreground italic pl-8">No reminders</p>
            ) : (
              <div className="flex flex-col gap-4 pl-8">
                {groups.map(({ label, reminders: items }) => {
                  if (items.length === 0) return null
                  return (
                    <div key={label}>
                      <h3 className="mb-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                        {label}
                      </h3>
                      <div className="flex flex-col gap-2">
                        {items.map((r) => (
                          <ReminderRow
                            key={r.id}
                            reminder={r}
                            canEdit={isMe}
                            onToggle={handleToggle}
                            onEdit={onEdit}
                            onDelete={handleDelete}
                          />
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export function RemindersPage() {
  const { user } = useAuth()
  const membership = (user as any)?.memberships?.[0]
  const familyId: string = membership?.family?.id ?? ''
  const role: string = membership?.role ?? 'CHILD'
  const isPrivileged = role === 'OWNER' || role === 'PARENT' || role === 'ADMIN'

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<GqlReminder | undefined>()

  function openEdit(r: GqlReminder) { setEditTarget(r); setDialogOpen(true) }
  function openCreate() { setEditTarget(undefined); setDialogOpen(true) }
  function closeDialog() { setDialogOpen(false); setEditTarget(undefined) }

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">Reminders</h1>
        <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open) closeDialog() }}>
          <DialogTrigger
            render={
              <Button type="button" size="sm" onClick={openCreate}>
                <PlusIcon className="size-4" />
                New reminder
              </Button>
            }
          />
          {dialogOpen && (
            <ReminderDialog
              reminder={editTarget}
              onClose={closeDialog}
              onSaved={closeDialog}
            />
          )}
        </Dialog>
      </div>

      {/* Content */}
      <div className="flex flex-col gap-6 overflow-y-auto pb-6">
        {isPrivileged && familyId ? (
          <FamilyReminders
            familyId={familyId}
            currentUserId={user?.id ?? ''}
            onEdit={openEdit}
          />
        ) : (
          <MyReminders onEdit={openEdit} />
        )}
      </div>
    </div>
  )
}
