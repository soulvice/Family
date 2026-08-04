import { useState, useMemo } from 'react'
import { useQuery, useMutation } from 'urql'
import { format, parseISO, formatDistanceToNow } from 'date-fns'
import {
  PlusIcon, CheckIcon, ClockIcon, XIcon, StarIcon,
  PencilIcon, Trash2Icon, UserPlusIcon, ChevronDownIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Skeleton } from '@/components/ui/skeleton'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { toastManager } from '@/components/ui/toast'
import { Dialog, DialogClose, DialogPopup, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Field, FieldLabel, FieldError } from '@/components/ui/field'
import { Form } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTab, TabsPanel } from '@/components/ui/tabs'
import {
  Select, SelectTrigger, SelectValue, SelectPopup, SelectItem,
} from '@/components/ui/select'
import { DateTimePicker } from '@/components/ui/date-picker'
import {
  FAMILY_CHORES_QUERY, CREATE_CHORE_MUTATION, UPDATE_CHORE_MUTATION, DELETE_CHORE_MUTATION,
  ASSIGN_CHORE_MUTATION, COMPLETE_CHORE_MUTATION, APPROVE_CHORE_MUTATION, REJECT_CHORE_MUTATION,
  type GqlChoreDetail, type GqlChoreAssignmentDetail, type GqlFamilyForChores,
} from '@/lib/gql'
import { useAuth } from '@/contexts/auth-context'
import { cn } from '@/lib/utils'

// ─── Color palette cycling for kid chore cards ───────────────────────────────

const PALETTES = [
  { header: '#8b5cf6', bg: 'bg-violet-50 dark:bg-violet-950/30' },
  { header: '#ec4899', bg: 'bg-pink-50 dark:bg-pink-950/30' },
  { header: '#f97316', bg: 'bg-orange-50 dark:bg-orange-950/30' },
  { header: '#14b8a6', bg: 'bg-teal-50 dark:bg-teal-950/30' },
  { header: '#3b82f6', bg: 'bg-blue-50 dark:bg-blue-950/30' },
  { header: '#22c55e', bg: 'bg-green-50 dark:bg-green-950/30' },
]

// ─── Create / Edit chore dialog ───────────────────────────────────────────────

function ChoreFormDialog({
  familyId,
  chore,
  open,
  onClose,
  onSaved,
}: {
  familyId: string
  chore?: GqlChoreDetail
  open: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const isEdit = Boolean(chore)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [, createChore] = useMutation(CREATE_CHORE_MUTATION)
  const [, updateChore] = useMutation(UPDATE_CHORE_MUTATION)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    const fd = new FormData(e.currentTarget)
    const title = String(fd.get('title') ?? '').trim()
    const description = String(fd.get('description') ?? '').trim() || null
    const pointValue = parseInt(String(fd.get('pointValue') ?? '10'), 10) || 10

    if (!title) { setError('Title is required'); return }

    setSaving(true)
    try {
      if (isEdit && chore) {
        const res = await updateChore({ id: chore.id, title, description, pointValue })
        if (res.error) throw new Error(res.error.graphQLErrors[0]?.message ?? 'Update failed')
        toastManager.add({ title: 'Chore updated' })
      } else {
        const res = await createChore({ familyId, title, description, pointValue })
        if (res.error) throw new Error(res.error.graphQLErrors[0]?.message ?? 'Create failed')
        toastManager.add({ title: 'Chore created' })
      }
      onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setSaving(false)
    }
  }

  if (!open) return null

  return (
    <DialogPopup className="w-full max-w-sm">
      <Form className="contents" onSubmit={handleSubmit}>
        <div className="flex items-start justify-between gap-4 p-6 pb-2">
          <div>
            <DialogTitle>{isEdit ? 'Edit chore' : 'New chore'}</DialogTitle>
            <DialogDescription className="sr-only">Fill in chore details</DialogDescription>
          </div>
          <DialogClose render={<Button type="button" variant="ghost" size="icon-sm" aria-label="Close" />} />
        </div>
        <div className="flex flex-col gap-3 px-6 py-4">
          <Field>
            <FieldLabel>Title</FieldLabel>
            <Input name="title" defaultValue={chore?.title} autoFocus required placeholder="e.g. Clean your room" />
          </Field>
          <Field>
            <FieldLabel>Description</FieldLabel>
            <Input name="description" defaultValue={chore?.description ?? ''} placeholder="Optional details" />
          </Field>
          <Field>
            <FieldLabel>Points</FieldLabel>
            <Input name="pointValue" type="number" min={1} max={1000} defaultValue={chore?.pointValue ?? 10} />
            {error && <FieldError>{error}</FieldError>}
          </Field>
        </div>
        <div className="flex justify-end gap-2 border-t px-6 py-4">
          <DialogClose render={<Button type="button" variant="outline">Cancel</Button>} />
          <Button type="submit" loading={saving}>{isEdit ? 'Save' : 'Create'}</Button>
        </div>
      </Form>
    </DialogPopup>
  )
}

// ─── Assign chore dialog ──────────────────────────────────────────────────────

type Member = GqlFamilyForChores['members'][number]

function AssignChoreDialog({
  chore,
  members,
  open,
  onClose,
  onAssigned,
}: {
  chore: GqlChoreDetail
  members: Member[]
  open: boolean
  onClose: () => void
  onAssigned: () => void
}) {
  const [assigneeId, setAssigneeId] = useState<string>('')
  const [dueAt, setDueAt] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [, assignChore] = useMutation(ASSIGN_CHORE_MUTATION)

  const activeAssigneeIds = new Set(
    chore.assignments
      .filter((a) => a.status === 'PENDING' || a.status === 'COMPLETED')
      .map((a) => a.assignee.id),
  )
  const availableMembers = members.filter((m) => !activeAssigneeIds.has(m.user.id))
  const memberName = (m: Member) => m.alias ?? m.user.displayName

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    if (!assigneeId) { setError('Please select a family member'); return }

    setSaving(true)
    try {
      const res = await assignChore({
        choreId: chore.id,
        assigneeId,
        dueAt: dueAt ? new Date(dueAt).toISOString() : null,
      })
      if (res.error) throw new Error(res.error.graphQLErrors[0]?.message ?? 'Assign failed')
      toastManager.add({ title: 'Chore assigned' })
      onAssigned()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setSaving(false)
    }
  }

  if (!open) return null

  return (
    <DialogPopup className="w-full max-w-sm">
      <Form className="contents" onSubmit={handleSubmit}>
        <div className="flex items-start justify-between gap-4 p-6 pb-2">
          <div>
            <DialogTitle>Assign "{chore.title}"</DialogTitle>
            <DialogDescription className="sr-only">Choose who gets this chore</DialogDescription>
          </div>
          <DialogClose render={<Button type="button" variant="ghost" size="icon-sm" aria-label="Close" />} />
        </div>
        <div className="flex flex-col gap-3 px-6 py-4">
          <Field>
            <FieldLabel>Assign to</FieldLabel>
            {availableMembers.length === 0 ? (
              <p className="text-sm text-muted-foreground">Everyone already has this chore assigned.</p>
            ) : (
              <Select
                value={assigneeId}
                onValueChange={(v) => setAssigneeId(v ?? '')}
                items={availableMembers.map((m) => ({ label: memberName(m), value: m.user.id }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select a family member" />
                </SelectTrigger>
                <SelectPopup>
                  {availableMembers.map((m) => (
                    <SelectItem key={m.user.id} value={m.user.id}>
                      {memberName(m)}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            )}
          </Field>
          <Field>
            <FieldLabel>Due date (optional)</FieldLabel>
            <DateTimePicker value={dueAt} onChange={setDueAt} placeholder="No due date" clearable />
            {error && <FieldError>{error}</FieldError>}
          </Field>
        </div>
        <div className="flex justify-end gap-2 border-t px-6 py-4">
          <DialogClose render={<Button type="button" variant="outline">Cancel</Button>} />
          <Button type="submit" loading={saving}>Assign</Button>
        </div>
      </Form>
    </DialogPopup>
  )
}

// ─── Kid's chore card ─────────────────────────────────────────────────────────

function ChoreCard({
  assignment,
  chore,
  paletteIndex,
  onComplete,
}: {
  assignment: GqlChoreAssignmentDetail
  chore: GqlChoreDetail
  paletteIndex: number
  onComplete: (id: string) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const palette = PALETTES[paletteIndex % PALETTES.length]

  async function handleDone() {
    setBusy(true)
    try {
      await onComplete(assignment.id)
    } finally {
      setBusy(false)
    }
  }

  const isPending = assignment.status === 'PENDING'
  const isWaiting = assignment.status === 'COMPLETED'
  const isApproved = assignment.status === 'APPROVED'
  const isRejected = assignment.status === 'REJECTED'

  return (
    <div
      className={cn(
        'flex flex-col overflow-hidden rounded-2xl border transition-all duration-300',
        isPending && 'shadow-md hover:shadow-lg',
        isWaiting && 'opacity-75',
        isApproved && 'border-green-300 dark:border-green-700',
        isRejected && 'border-destructive/40',
      )}
    >
      {/* Colored header strip */}
      <div
        className="px-4 py-3 flex items-center justify-between"
        style={{ backgroundColor: isApproved ? '#22c55e' : isRejected ? '#ef4444' : isWaiting ? '#94a3b8' : palette.header }}
      >
        <span className="font-semibold text-white text-base truncate">{chore.title}</span>
        <span className="flex items-center gap-1 shrink-0 ml-2 rounded-full bg-white/20 px-2 py-0.5 text-sm font-bold text-white">
          <StarIcon className="size-3.5 fill-white" />
          {chore.pointValue}
        </span>
      </div>

      {/* Card body */}
      <div className={cn('flex flex-col gap-3 p-4', palette.bg)}>
        {chore.description && (
          <p className="text-sm text-muted-foreground">{chore.description}</p>
        )}

        {assignment.dueAt && isPending && (
          <p className="text-xs text-muted-foreground flex items-center gap-1">
            <ClockIcon className="size-3" />
            Due {format(parseISO(assignment.dueAt), 'MMM d')}
          </p>
        )}

        {/* Status area */}
        {isWaiting && (
          <div className="flex items-center gap-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-3 py-2">
            <ClockIcon className="size-4 text-amber-500 shrink-0 animate-pulse" />
            <span className="text-sm text-amber-700 dark:text-amber-300 font-medium">Waiting for approval...</span>
          </div>
        )}

        {isApproved && (
          <div className="flex items-center gap-2 rounded-lg bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-700 px-3 py-2">
            <CheckIcon className="size-4 text-green-600 shrink-0" />
            <span className="text-sm text-green-700 dark:text-green-300 font-medium">
              Approved! +{assignment.pointsAwarded} pts earned
            </span>
          </div>
        )}

        {isRejected && (
          <div className="flex items-center gap-2 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-700 px-3 py-2">
            <XIcon className="size-4 text-destructive shrink-0" />
            <span className="text-sm text-destructive font-medium">Not quite — give it another try!</span>
          </div>
        )}

        {/* Action button */}
        {(isPending || isRejected) && (
          <Button
            type="button"
            className="w-full mt-1 text-base font-bold py-5"
            onClick={handleDone}
            loading={busy}
            style={{ backgroundColor: palette.header, borderColor: palette.header }}
          >
            <CheckIcon className="size-5" />
            {isRejected ? 'Try again!' : "I'm done!"}
          </Button>
        )}
      </div>
    </div>
  )
}

// ─── Child's view ─────────────────────────────────────────────────────────────

function ChildView({
  family,
  currentUserId,
  refetch,
}: {
  family: GqlFamilyForChores
  currentUserId: string
  refetch: (opts?: object) => void
}) {
  const [, completeChore] = useMutation(COMPLETE_CHORE_MUTATION)

  const myMember = family.members.find((m) => m.user.id === currentUserId)
  const myPoints = myMember?.points ?? 0
  const memberName = (m: typeof family.members[number]) => m.alias ?? m.user.displayName

  // Collect all my assignments with their chore info
  const myAssignments: Array<{ assignment: GqlChoreAssignmentDetail; chore: GqlChoreDetail; idx: number }> = []
  let colorIdx = 0
  for (const chore of family.chores) {
    for (const a of chore.assignments) {
      if (a.assignee.id === currentUserId) {
        myAssignments.push({ assignment: a, chore, idx: colorIdx++ })
      }
    }
  }

  // Sort: PENDING/REJECTED first, then COMPLETED (waiting), then APPROVED
  const sortOrder = { PENDING: 0, REJECTED: 1, COMPLETED: 2, APPROVED: 3 }
  myAssignments.sort((a, b) => sortOrder[a.assignment.status] - sortOrder[b.assignment.status])

  const pending = myAssignments.filter((x) => x.assignment.status === 'PENDING' || x.assignment.status === 'REJECTED')
  const waiting = myAssignments.filter((x) => x.assignment.status === 'COMPLETED')
  const approved = myAssignments.filter((x) => x.assignment.status === 'APPROVED')

  async function handleComplete(assignmentId: string) {
    const res = await completeChore({ assignmentId })
    if (res.error) {
      toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Something went wrong' })
      return
    }
    toastManager.add({ title: 'Great job! Waiting for approval ⭐' })
    refetch({ requestPolicy: 'network-only' })
  }

  const firstName = (myMember ? memberName(myMember) : null)?.split(' ')[0] ?? 'there'

  return (
    <div className="flex flex-col gap-6">
      {/* Points banner */}
      <div className="flex items-center justify-between rounded-2xl bg-gradient-to-r from-violet-500 to-pink-500 px-5 py-4 text-white">
        <div>
          <p className="text-sm font-medium opacity-80">Your points</p>
          <p className="text-3xl font-bold">{myPoints}</p>
        </div>
        <StarIcon className="size-12 opacity-20 fill-white" />
      </div>

      {myAssignments.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <span className="text-5xl">🎉</span>
          <p className="text-lg font-semibold">All done, {firstName}!</p>
          <p className="text-sm text-muted-foreground">No chores assigned to you right now.</p>
        </div>
      ) : (
        <>
          {pending.length > 0 && (
            <section>
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Your chores ({pending.length})
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {pending.map(({ assignment, chore, idx }) => (
                  <ChoreCard
                    key={assignment.id}
                    assignment={assignment}
                    chore={chore}
                    paletteIndex={idx}
                    onComplete={handleComplete}
                  />
                ))}
              </div>
            </section>
          )}

          {waiting.length > 0 && (
            <section>
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Waiting for approval ({waiting.length})
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {waiting.map(({ assignment, chore, idx }) => (
                  <ChoreCard
                    key={assignment.id}
                    assignment={assignment}
                    chore={chore}
                    paletteIndex={idx}
                    onComplete={handleComplete}
                  />
                ))}
              </div>
            </section>
          )}

          {approved.length > 0 && (
            <section>
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Completed ({approved.length})
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {approved.slice(0, 6).map(({ assignment, chore, idx }) => (
                  <ChoreCard
                    key={assignment.id}
                    assignment={assignment}
                    chore={chore}
                    paletteIndex={idx}
                    onComplete={handleComplete}
                  />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}

// ─── Approval card (parent) ───────────────────────────────────────────────────

function ApprovalCard({
  assignment,
  chore,
  aliasMap,
  onApprove,
  onReject,
}: {
  assignment: GqlChoreAssignmentDetail
  chore: GqlChoreDetail
  aliasMap: Map<string, string>
  onApprove: (id: string) => Promise<void>
  onReject: (id: string) => Promise<void>
}) {
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null)
  const assigneeName = aliasMap.get(assignment.assignee.id) ?? assignment.assignee.displayName
  const initials = assigneeName.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)

  async function handleApprove() {
    setBusy('approve')
    await onApprove(assignment.id)
    setBusy(null)
  }

  async function handleReject() {
    setBusy('reject')
    await onReject(assignment.id)
    setBusy(null)
  }

  return (
    <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3">
      <Avatar className="size-9 shrink-0">
        {assignment.assignee.avatarUrl && (
          <AvatarImage src={assignment.assignee.avatarUrl} alt={assignment.assignee.displayName} />
        )}
        <AvatarFallback
          className="text-xs text-white font-bold"
          style={{ backgroundColor: assignment.assignee.accentColor }}
        >
          {initials}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{chore.title}</p>
        <p className="text-xs text-muted-foreground">
          {assigneeName}
          {assignment.completedAt && ` · ${formatDistanceToNow(parseISO(assignment.completedAt), { addSuffix: true })}`}
        </p>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <Badge variant="secondary" className="shrink-0 text-xs">+{chore.pointValue} pts</Badge>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="text-green-600 hover:text-green-700 hover:bg-green-50 dark:hover:bg-green-950/30"
          onClick={handleApprove}
          loading={busy === 'approve'}
          aria-label="Approve"
        >
          <CheckIcon className="size-4" />
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="text-destructive hover:text-destructive hover:bg-destructive/10"
          onClick={handleReject}
          loading={busy === 'reject'}
          aria-label="Reject"
        >
          <XIcon className="size-4" />
        </Button>
      </div>
    </div>
  )
}

// ─── Parent's chore list item ─────────────────────────────────────────────────

function ChoreListItem({
  chore,
  members,
  aliasMap,
  onAssign,
  onEdit,
  onDelete,
}: {
  chore: GqlChoreDetail
  members: Member[]
  aliasMap: Map<string, string>
  onAssign: (c: GqlChoreDetail) => void
  onEdit: (c: GqlChoreDetail) => void
  onDelete: (c: GqlChoreDetail) => void
}) {
  const pendingAssignees = chore.assignments.filter((a) => a.status === 'PENDING' || a.status === 'COMPLETED')
  const [deleting, setDeleting] = useState(false)
  const [, deleteChore] = useMutation(DELETE_CHORE_MUTATION)

  async function handleDelete() {
    setDeleting(true)
    const res = await deleteChore({ id: chore.id })
    if (res.error) {
      toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Delete failed' })
    } else {
      toastManager.add({ title: 'Chore deleted' })
      onDelete(chore)
    }
    setDeleting(false)
  }

  return (
    <div className="rounded-xl border bg-card px-4 py-3 flex flex-col gap-2">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <p className="text-sm font-medium truncate">{chore.title}</p>
            <Badge variant="secondary" className="shrink-0 text-xs">
              <StarIcon className="size-2.5 mr-0.5 fill-current" />
              {chore.pointValue}
            </Badge>
          </div>
          {chore.description && (
            <p className="mt-0.5 text-xs text-muted-foreground truncate">{chore.description}</p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            onClick={() => onEdit(chore)}
            aria-label="Edit"
            className="text-muted-foreground"
          >
            <PencilIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            onClick={handleDelete}
            loading={deleting}
            aria-label="Delete"
            className="text-muted-foreground hover:text-destructive"
          >
            <Trash2Icon className="size-3.5" />
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {pendingAssignees.length > 0 ? (
          <div className="flex items-center gap-1 flex-1">
            {pendingAssignees.slice(0, 5).map((a) => {
              const name = aliasMap.get(a.assignee.id) ?? a.assignee.displayName
              const initials = name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
              return (
                <Avatar key={a.id} className="size-6 ring-2 ring-background">
                  {a.assignee.avatarUrl && <AvatarImage src={a.assignee.avatarUrl} />}
                  <AvatarFallback
                    className="text-[10px] text-white font-bold"
                    style={{ backgroundColor: a.assignee.accentColor }}
                  >
                    {initials}
                  </AvatarFallback>
                </Avatar>
              )
            })}
            {pendingAssignees.length > 5 && (
              <span className="text-xs text-muted-foreground ml-1">+{pendingAssignees.length - 5} more</span>
            )}
          </div>
        ) : (
          <span className="flex-1 text-xs text-muted-foreground italic">Not assigned</span>
        )}

        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onAssign(chore)}
          className="shrink-0"
        >
          <UserPlusIcon className="size-3.5" />
          Assign
        </Button>
      </div>
    </div>
  )
}

// ─── Parent's view ────────────────────────────────────────────────────────────

function ParentView({
  family,
  refetch,
}: {
  family: GqlFamilyForChores
  refetch: (opts?: object) => void
}) {
  const aliasMap = useMemo(
    () => new Map(family.members.map((m) => [m.user.id, m.alias ?? m.user.displayName] as const)),
    [family.members],
  )
  const [, approveChore] = useMutation(APPROVE_CHORE_MUTATION)
  const [, rejectChore] = useMutation(REJECT_CHORE_MUTATION)
  const [choreDialogOpen, setChoreDialogOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<GqlChoreDetail | undefined>()
  const [assignTarget, setAssignTarget] = useState<GqlChoreDetail | null>(null)

  // All assignments needing approval
  const pendingApproval: Array<{ assignment: GqlChoreAssignmentDetail; chore: GqlChoreDetail }> = []
  for (const chore of family.chores) {
    for (const a of chore.assignments) {
      if (a.status === 'COMPLETED') {
        pendingApproval.push({ assignment: a, chore })
      }
    }
  }

  async function handleApprove(assignmentId: string) {
    const res = await approveChore({ assignmentId })
    if (res.error) {
      toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Approve failed' })
    } else {
      toastManager.add({ title: 'Chore approved! Points awarded.' })
      refetch({ requestPolicy: 'network-only' })
    }
  }

  async function handleReject(assignmentId: string) {
    const res = await rejectChore({ assignmentId })
    if (res.error) {
      toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Reject failed' })
    } else {
      toastManager.add({ title: 'Chore sent back for a redo.' })
      refetch({ requestPolicy: 'network-only' })
    }
  }

  function openCreate() { setEditTarget(undefined); setChoreDialogOpen(true) }
  function openEdit(c: GqlChoreDetail) { setEditTarget(c); setChoreDialogOpen(true) }
  function closeChoreDialog() { setChoreDialogOpen(false); setEditTarget(undefined) }

  return (
    <div className="flex flex-col gap-4">
      <Tabs defaultValue="approval">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <TabsList>
            <TabsTab value="approval">
              Needs approval
              {pendingApproval.length > 0 && (
                <span className="ml-1.5 rounded-full bg-primary text-primary-foreground px-1.5 py-0.5 text-[10px] font-bold leading-none">
                  {pendingApproval.length}
                </span>
              )}
            </TabsTab>
            <TabsTab value="manage">Chores</TabsTab>
          </TabsList>

          <Button type="button" size="sm" onClick={openCreate}>
            <PlusIcon className="size-4" />
            New chore
          </Button>
        </div>

        <TabsPanel value="approval" className="mt-3">
          {pendingApproval.length === 0 ? (
            <Empty className="py-12">
              <EmptyDescription>Nothing needs approval right now.</EmptyDescription>
            </Empty>
          ) : (
            <div className="flex flex-col gap-2">
              {pendingApproval.map(({ assignment, chore }) => (
                <ApprovalCard
                  key={assignment.id}
                  assignment={assignment}
                  chore={chore}
                  aliasMap={aliasMap}
                  onApprove={handleApprove}
                  onReject={handleReject}
                />
              ))}
            </div>
          )}
        </TabsPanel>

        <TabsPanel value="manage" className="mt-3">
          {family.chores.length === 0 ? (
            <Empty className="py-12">
              <EmptyDescription>No chores yet. Create one to get started.</EmptyDescription>
            </Empty>
          ) : (
            <div className="flex flex-col gap-2">
              {family.chores.map((chore) => (
                <ChoreListItem
                  key={chore.id}
                  chore={chore}
                  members={family.members}
                  aliasMap={aliasMap}
                  onAssign={(c) => setAssignTarget(c)}
                  onEdit={openEdit}
                  onDelete={() => refetch({ requestPolicy: 'network-only' })}
                />
              ))}
            </div>
          )}
        </TabsPanel>
      </Tabs>

      {/* Create / Edit dialog */}
      <Dialog open={choreDialogOpen} onOpenChange={(open) => { if (!open) closeChoreDialog() }}>
        <ChoreFormDialog
          familyId={family.id}
          chore={editTarget}
          open={choreDialogOpen}
          onClose={closeChoreDialog}
          onSaved={() => refetch({ requestPolicy: 'network-only' })}
        />
      </Dialog>

      {/* Assign dialog */}
      {assignTarget && (
        <Dialog open onOpenChange={(open) => { if (!open) setAssignTarget(null) }}>
          <AssignChoreDialog
            key={assignTarget.id}
            chore={assignTarget}
            members={family.members}
            open
            onClose={() => setAssignTarget(null)}
            onAssigned={() => refetch({ requestPolicy: 'network-only' })}
          />
        </Dialog>
      )}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export function ChoresPage() {
  const { user } = useAuth()
  const membership = (user as any)?.memberships?.[0]
  const familyId: string = membership?.family?.id ?? ''
  const role: string = membership?.role ?? 'CHILD'
  const isPrivileged = role === 'OWNER' || role === 'PARENT' || role === 'GUARDIAN'

  const [{ data, fetching, error }, refetch] = useQuery({
    query: FAMILY_CHORES_QUERY,
    variables: { familyId },
    pause: !familyId,
    requestPolicy: 'cache-and-network',
  })

  const family: GqlFamilyForChores | null = data?.family ?? null

  if (!familyId) {
    return (
      <div className="flex h-full items-center justify-center">
        <Empty className="py-12"><EmptyDescription>You're not in a family yet.</EmptyDescription></Empty>
      </div>
    )
  }

  if (fetching && !data) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-8 w-48" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-40 rounded-2xl" />)}
        </div>
      </div>
    )
  }

  if (error || !family) {
    return (
      <div className="flex h-full items-center justify-center">
        <Empty className="py-12"><EmptyDescription>Could not load chores. Please try refreshing.</EmptyDescription></Empty>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">Chores</h1>
      </div>

      {isPrivileged ? (
        <ParentView family={family} refetch={refetch} />
      ) : (
        <ChildView family={family} currentUserId={user?.id ?? ''} refetch={refetch} />
      )}
    </div>
  )
}
