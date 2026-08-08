import { useState, useMemo, useRef, useCallback, memo } from 'react'
import { useQuery, useMutation } from 'urql'
import { format, parseISO } from 'date-fns'
import {
  DndContext, DragOverlay, PointerSensor, useSensor, useSensors,
  useDroppable, useDraggable,
} from '@dnd-kit/core'
import type { DragEndEvent, DragStartEvent } from '@dnd-kit/core'
import {
  PlusIcon, CheckIcon, ClockIcon, XIcon, StarIcon,
  PencilIcon, Trash2Icon, Crown, Eraser, Undo2, UserPlusIcon, ChevronsUpIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Skeleton } from '@/components/ui/skeleton'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { toastManager } from '@/components/ui/toast'
import { Dialog, DialogClose, DialogPopup, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Drawer, DrawerPopup } from '@/components/ui/drawer'
import { Field, FieldLabel, FieldError } from '@/components/ui/field'
import { Form } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import {
  FAMILY_CHORES_QUERY, CREATE_CHORE_MUTATION, UPDATE_CHORE_MUTATION, DELETE_CHORE_MUTATION,
  ASSIGN_CHORE_MUTATION, REASSIGN_CHORE_MUTATION, UNASSIGN_CHORE_MUTATION,
  COMPLETE_CHORE_MUTATION, APPROVE_CHORE_MUTATION, REJECT_CHORE_MUTATION, RETRY_CHORE_MUTATION,
  CLEAR_COMPLETED_ASSIGNMENTS_MUTATION, REVOKE_CHORE_APPROVAL_MUTATION,
  type GqlChoreDetail, type GqlChoreAssignmentDetail, type GqlFamilyForChores,
} from '@/lib/gql'
import { useAuth } from '@/contexts/auth-context'
import { cn } from '@/lib/utils'

// ─── Types ────────────────────────────────────────────────────────────────────

type Member = GqlFamilyForChores['members'][number]

// ─── Chore form dialog ────────────────────────────────────────────────────────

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
  const [isCore, setIsCore] = useState(chore?.isCore ?? false)
  const [isMulti, setIsMulti] = useState(chore?.isMulti ?? false)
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
        const res = await updateChore({ id: chore.id, title, description, pointValue, isCore, isMulti })
        if (res.error) throw new Error(res.error.graphQLErrors[0]?.message ?? 'Update failed')
        toastManager.add({ title: 'Chore updated' })
      } else {
        const res = await createChore({ familyId, title, description, pointValue, isCore, isMulti })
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
          </Field>
          <div className="flex items-center justify-between rounded-lg border px-3 py-2.5">
            <div className="flex items-center gap-2">
              <Crown className="size-4 text-amber-500" />
              <div>
                <p className="text-sm font-medium">Core chore</p>
                <p className="text-xs text-muted-foreground">Pinned, recurring chore</p>
              </div>
            </div>
            <Switch checked={isCore} onCheckedChange={setIsCore} />
          </div>
          <div className="flex items-center justify-between rounded-lg border px-3 py-2.5">
            <div className="flex items-center gap-2">
              <StarIcon className="size-4 text-indigo-500" />
              <div>
                <p className="text-sm font-medium">Multi-assign</p>
                <p className="text-xs text-muted-foreground">Assign to multiple members at once</p>
              </div>
            </div>
            <Switch checked={isMulti} onCheckedChange={setIsMulti} />
          </div>
          {error && <FieldError>{error}</FieldError>}
        </div>
        <div className="flex justify-end gap-2 border-t px-6 py-4">
          <DialogClose render={<Button type="button" variant="outline">Cancel</Button>} />
          <Button type="submit" loading={saving}>{isEdit ? 'Save' : 'Create'}</Button>
        </div>
      </Form>
    </DialogPopup>
  )
}

// ─── Droppable zone — isolated so parent component doesn't subscribe to DnD ──

function DroppableZone({
  id,
  children,
  className,
}: {
  id: string
  children: React.ReactNode
  className?: string
}) {
  const { setNodeRef, isOver } = useDroppable({ id })
  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex flex-col gap-2 rounded-xl border-2 border-dashed p-2 min-h-[120px] flex-1 transition-colors',
        isOver ? 'border-primary/50 bg-primary/5' : 'border-border/50 bg-muted/30',
        className,
      )}
    >
      {children}
    </div>
  )
}

// ─── Card content (pure, no DnD) ──────────────────────────────────────────────

const CardContent = memo(function CardContent({
  chore,
  assignment,
  isOwn,
  isPrivileged,
  onComplete,
  onRetry,
  onApprove,
  onReject,
  onRevoke,
}: {
  chore: GqlChoreDetail
  assignment?: GqlChoreAssignmentDetail
  isOwn: boolean
  isPrivileged: boolean
  onComplete?: (id: string) => Promise<void>
  onRetry?: (id: string) => Promise<void>
  onApprove?: (id: string) => Promise<void>
  onReject?: (id: string) => Promise<void>
  onRevoke?: (id: string) => Promise<void>
}) {
  const [busy, setBusy] = useState<'done' | 'approve' | 'reject' | 'revoke' | null>(null)

  const status = assignment?.status
  const isPending = status === 'PENDING'
  const isWaiting = status === 'COMPLETED'
  const isApproved = status === 'APPROVED'
  const isRejected = status === 'REJECTED'

  const headerColor = isApproved ? '#22c55e'
    : isWaiting ? '#94a3b8'
    : isRejected ? '#ef4444'
    : chore.isCore ? '#f59e0b'
    : '#6366f1'

  async function doComplete() {
    if (!assignment) return
    setBusy('done')
    try {
      if (isRejected) {
        if (onRetry) await onRetry(assignment.id)
      } else {
        if (onComplete) await onComplete(assignment.id)
      }
    } finally { setBusy(null) }
  }
  async function doApprove() {
    if (!assignment || !onApprove) return
    setBusy('approve')
    try { await onApprove(assignment.id) } finally { setBusy(null) }
  }
  async function doReject() {
    if (!assignment || !onReject) return
    setBusy('reject')
    try { await onReject(assignment.id) } finally { setBusy(null) }
  }
  async function doRevoke() {
    if (!assignment || !onRevoke) return
    setBusy('revoke')
    try { await onRevoke(assignment.id) } finally { setBusy(null) }
  }

  return (
    <div
      className={cn(
        'rounded-xl border overflow-hidden',
        isApproved && 'border-green-300 dark:border-green-700',
        isRejected && 'border-destructive/40',
      )}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2" style={{ backgroundColor: headerColor }}>
        <div className="flex items-center gap-1.5 min-w-0">
          {chore.isCore && !assignment && <Crown className="size-3 text-white/80 shrink-0" />}
          {chore.isMulti && !assignment && <StarIcon className="size-3 text-white/60 shrink-0 fill-white/60" />}
          <span className="text-sm font-semibold text-white truncate">{chore.title}</span>
        </div>
        <span className="shrink-0 flex items-center gap-0.5 rounded-full bg-white/20 px-1.5 py-0.5 text-xs font-bold text-white">
          <StarIcon className="size-2.5 fill-white" />
          {chore.pointValue}
        </span>
      </div>

      <div className="px-3 py-2 flex flex-col gap-2 bg-card">
        {chore.description && (
          <p className="text-xs text-muted-foreground line-clamp-2">{chore.description}</p>
        )}

        {assignment?.dueAt && isPending && (
          <p className="text-xs text-muted-foreground flex items-center gap-1">
            <ClockIcon className="size-3" />
            Due {format(parseISO(assignment.dueAt), 'MMM d')}
          </p>
        )}

        {isWaiting && (
          <div className="flex items-center gap-1.5 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-2 py-1.5">
            <ClockIcon className="size-3 text-amber-500 shrink-0 animate-pulse" />
            <span className="text-xs text-amber-700 dark:text-amber-300 font-medium">Waiting for approval</span>
          </div>
        )}

        {isApproved && (
          <div className="flex items-center gap-1.5 rounded-md bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-700 px-2 py-1.5">
            <CheckIcon className="size-3 text-green-600 shrink-0" />
            <span className="text-xs text-green-700 dark:text-green-300 font-medium flex-1">+{assignment?.pointsAwarded} pts earned</span>
            {isPrivileged && onRevoke && (
              <Button
                type="button" size="icon-sm" variant="ghost"
                className="size-4 text-muted-foreground hover:text-destructive shrink-0"
                onClick={doRevoke} loading={busy === 'revoke'}
                aria-label="Revoke approval"
              >
                <Undo2 className="size-3" />
              </Button>
            )}
          </div>
        )}

        {isRejected && (
          <div className="flex items-center gap-1.5 rounded-md bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-700 px-2 py-1.5">
            <XIcon className="size-3 text-destructive shrink-0" />
            <span className="text-xs text-destructive font-medium">Give it another try!</span>
          </div>
        )}

        {(isOwn || isPrivileged) && ((isPending && onComplete) || (isRejected && onRetry)) && (
          <Button
            type="button"
            size="sm"
            className="w-full text-xs font-bold"
            style={{ backgroundColor: headerColor, borderColor: headerColor }}
            onClick={doComplete}
            loading={busy === 'done'}
          >
            <CheckIcon className="size-3.5" />
            {isRejected
              ? (isOwn ? 'Try again!' : 'Mark retry')
              : (isOwn ? "I'm done!" : 'Mark done')}
          </Button>
        )}

        {isPrivileged && isWaiting && onApprove && onReject && (
          <div className="flex gap-1.5">
            <Button
              type="button" size="sm" variant="outline"
              className="flex-1 text-xs text-green-600 hover:text-green-700 hover:bg-green-50 dark:hover:bg-green-950/30 border-green-200 dark:border-green-800"
              onClick={doApprove} loading={busy === 'approve'}
            >
              <CheckIcon className="size-3" /> Approve
            </Button>
            <Button
              type="button" size="sm" variant="outline"
              className="flex-1 text-xs text-destructive hover:text-destructive hover:bg-destructive/10 border-destructive/30"
              onClick={doReject} loading={busy === 'reject'}
            >
              <XIcon className="size-3" /> Reject
            </Button>
          </div>
        )}
      </div>
    </div>
  )
})

// ─── Draggable chore card (pool) ──────────────────────────────────────────────

function DraggableChoreCard({
  chore,
  canDrag,
  onComplete,
  onApprove,
  onReject,
}: {
  chore: GqlChoreDetail
  canDrag: boolean
  onComplete?: (id: string) => Promise<void>
  onApprove?: (id: string) => Promise<void>
  onReject?: (id: string) => Promise<void>
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `chore-${chore.id}`,
    data: { type: 'chore', choreId: chore.id },
    disabled: !canDrag,
  })

  return (
    <div
      ref={setNodeRef}
      {...(canDrag ? { ...listeners, ...attributes } : {})}
      className={cn(
        'touch-none',
        canDrag && 'cursor-grab active:cursor-grabbing',
        isDragging && 'opacity-40',
      )}
    >
      <CardContent
        chore={chore}
        isOwn={false}
        isPrivileged={false}
        onComplete={onComplete}
        onApprove={onApprove}
        onReject={onReject}
      />
    </div>
  )
}

// ─── Draggable assignment card ────────────────────────────────────────────────

function DraggableAssignmentCard({
  chore,
  assignment,
  currentUserId,
  isPrivileged,
  canDrag,
  onComplete,
  onRetry,
  onApprove,
  onReject,
  onRevoke,
}: {
  chore: GqlChoreDetail
  assignment: GqlChoreAssignmentDetail
  currentUserId: string
  isPrivileged: boolean
  canDrag: boolean
  onComplete: (id: string) => Promise<void>
  onRetry: (id: string) => Promise<void>
  onApprove: (id: string) => Promise<void>
  onReject: (id: string) => Promise<void>
  onRevoke: (id: string) => Promise<void>
}) {
  const isDraggable = canDrag && assignment.status === 'PENDING'
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `assignment-${assignment.id}`,
    data: { type: 'assignment', assignmentId: assignment.id, choreId: chore.id, assigneeId: assignment.assignee.id },
    disabled: !isDraggable,
  })

  return (
    <div
      ref={setNodeRef}
      {...(isDraggable ? { ...listeners, ...attributes } : {})}
      className={cn(
        'touch-none',
        isDraggable && 'cursor-grab active:cursor-grabbing',
        isDragging && 'opacity-40',
      )}
    >
      <CardContent
        chore={chore}
        assignment={assignment}
        isOwn={assignment.assignee.id === currentUserId}
        isPrivileged={isPrivileged}
        onComplete={onComplete}
        onRetry={onRetry}
        onApprove={onApprove}
        onReject={onReject}
        onRevoke={onRevoke}
      />
    </div>
  )
}

// ─── Pool column ──────────────────────────────────────────────────────────────

const PoolColumn = memo(function PoolColumn({
  chores,
  isPrivileged,
  onEdit,
  onDelete,
}: {
  chores: GqlChoreDetail[]
  isPrivileged: boolean
  onEdit: (c: GqlChoreDetail) => void
  onDelete: (c: GqlChoreDetail) => void
}) {
  const [, deleteChore] = useMutation(DELETE_CHORE_MUTATION)

  const coreChores = chores.filter((c) => c.isCore)
  const customChores = chores.filter((c) => !c.isCore)

  async function handleDelete(chore: GqlChoreDetail) {
    const res = await deleteChore({ id: chore.id })
    if (res.error) {
      toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Delete failed' })
    } else {
      toastManager.add({ title: 'Chore deleted' })
      onDelete(chore)
    }
  }

  return (
    <div className="flex flex-col gap-2 min-w-0">
      <div className="flex items-center gap-2 px-1">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex-1">Pool</span>
        <Badge variant="secondary" className="text-[10px]">{chores.length}</Badge>
      </div>

      <DroppableZone id="pool">
        {chores.length === 0 && (
          <div className="flex items-center justify-center h-16 text-xs text-muted-foreground">
            All chores assigned
          </div>
        )}

        {coreChores.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400 px-1">
              Core
            </span>
            {coreChores.map((chore) => (
              <div key={chore.id} className="group relative">
                <DraggableChoreCard chore={chore} canDrag={isPrivileged} />
                {isPrivileged && (
                  <div className="absolute top-1.5 right-1.5 hidden group-hover:flex items-center gap-0.5 bg-background/90 rounded-md border p-0.5">
                    <Button
                      type="button" size="icon-sm" variant="ghost"
                      onClick={() => onEdit(chore)}
                      className="size-5 text-muted-foreground"
                      aria-label="Edit"
                    >
                      <PencilIcon className="size-2.5" />
                    </Button>
                    <Button
                      type="button" size="icon-sm" variant="ghost"
                      onClick={() => handleDelete(chore)}
                      className="size-5 text-muted-foreground hover:text-destructive"
                      aria-label="Delete"
                    >
                      <Trash2Icon className="size-2.5" />
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {customChores.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {coreChores.length > 0 && (
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground px-1">
                Custom
              </span>
            )}
            {customChores.map((chore) => (
              <div key={chore.id} className="group relative">
                <DraggableChoreCard chore={chore} canDrag={isPrivileged} />
                {isPrivileged && (
                  <div className="absolute top-1.5 right-1.5 hidden group-hover:flex items-center gap-0.5 bg-background/90 rounded-md border p-0.5">
                    <Button
                      type="button" size="icon-sm" variant="ghost"
                      onClick={() => onEdit(chore)}
                      className="size-5 text-muted-foreground"
                      aria-label="Edit"
                    >
                      <PencilIcon className="size-2.5" />
                    </Button>
                    <Button
                      type="button" size="icon-sm" variant="ghost"
                      onClick={() => handleDelete(chore)}
                      className="size-5 text-muted-foreground hover:text-destructive"
                      aria-label="Delete"
                    >
                      <Trash2Icon className="size-2.5" />
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </DroppableZone>
    </div>
  )
})

// ─── Member column ────────────────────────────────────────────────────────────

const MemberColumn = memo(function MemberColumn({
  member,
  chores,
  currentUserId,
  isPrivileged,
  onComplete,
  onRetry,
  onApprove,
  onReject,
  onRevoke,
}: {
  member: Member
  chores: GqlChoreDetail[]
  currentUserId: string
  isPrivileged: boolean
  onComplete: (id: string) => Promise<void>
  onRetry: (id: string) => Promise<void>
  onApprove: (id: string) => Promise<void>
  onReject: (id: string) => Promise<void>
  onRevoke: (id: string) => Promise<void>
}) {
  const name = member.alias ?? member.user.displayName
  const initials = name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
  const isMe = member.user.id === currentUserId

  const myAssignments = useMemo(() => {
    const active: Array<{ chore: GqlChoreDetail; assignment: GqlChoreAssignmentDetail }> = []
    for (const chore of chores) {
      for (const a of chore.assignments) {
        if (a.assignee.id === member.user.id && (a.status === 'PENDING' || a.status === 'COMPLETED' || a.status === 'REJECTED')) {
          active.push({ chore, assignment: a })
        }
      }
    }
    const sortOrder = { PENDING: 0, REJECTED: 1, COMPLETED: 2, APPROVED: 3 }
    active.sort((a, b) => sortOrder[a.assignment.status] - sortOrder[b.assignment.status])
    return active
  }, [chores, member.user.id])

  const recentApproved = useMemo(() => {
    const approved: Array<{ chore: GqlChoreDetail; assignment: GqlChoreAssignmentDetail }> = []
    for (const chore of chores) {
      for (const a of chore.assignments) {
        if (a.assignee.id === member.user.id && a.status === 'APPROVED') {
          approved.push({ chore, assignment: a })
        }
      }
    }
    approved.sort((a, b) =>
      new Date(b.assignment.approvedAt ?? '').getTime() - new Date(a.assignment.approvedAt ?? '').getTime(),
    )
    return approved.slice(0, 3)
  }, [chores, member.user.id])

  return (
    <div className="flex flex-col gap-2 min-w-0">
      {/* Header is outside DroppableZone so it never re-renders during drag */}
      <div className="flex items-center gap-2 px-1">
        <Avatar className="size-6 shrink-0">
          {member.user.avatarUrl && <AvatarImage src={member.user.avatarUrl} alt={name} />}
          <AvatarFallback
            className="text-[10px] text-white font-bold"
            style={{ backgroundColor: member.user.accentColor }}
          >
            {initials}
          </AvatarFallback>
        </Avatar>
        <span className="text-xs font-semibold truncate flex-1">{name}{isMe && ' (you)'}</span>
        <Badge variant="secondary" className="text-[10px] shrink-0">{member.points} pts</Badge>
      </div>

      <DroppableZone id={`member-${member.user.id}`}>
        {myAssignments.length === 0 && recentApproved.length === 0 && (
          <div className="flex items-center justify-center h-16 text-xs text-muted-foreground">
            {isPrivileged ? 'Drag a chore here' : 'No chores'}
          </div>
        )}

        {myAssignments.map(({ chore, assignment }) => (
          <DraggableAssignmentCard
            key={assignment.id}
            chore={chore}
            assignment={assignment}
            currentUserId={currentUserId}
            isPrivileged={isPrivileged}
            canDrag={isPrivileged}
            onComplete={onComplete}
            onRetry={onRetry}
            onApprove={onApprove}
            onReject={onReject}
            onRevoke={onRevoke}
          />
        ))}

        {recentApproved.length > 0 && (
          <div className="mt-1 flex flex-col gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground px-1">
              Done
            </span>
            {recentApproved.map(({ chore, assignment }) => (
              <DraggableAssignmentCard
                key={assignment.id}
                chore={chore}
                assignment={assignment}
                currentUserId={currentUserId}
                isPrivileged={isPrivileged}
                canDrag={false}
                onComplete={onComplete}
                onRetry={onRetry}
                onApprove={onApprove}
                onReject={onReject}
                onRevoke={onRevoke}
              />
            ))}
          </div>
        )}
      </DroppableZone>
    </div>
  )
})

// ─── Mobile assign drawer ─────────────────────────────────────────────────────

function AssignDrawer({
  chore,
  members,
  open,
  onClose,
  onAssign,
}: {
  chore: GqlChoreDetail | null
  members: Member[]
  open: boolean
  onClose: () => void
  onAssign: (choreId: string, memberId: string) => Promise<void>
}) {
  const [busy, setBusy] = useState<string | null>(null)

  async function assign(memberId: string) {
    if (!chore) return
    setBusy(memberId)
    try { await onAssign(chore.id, memberId); onClose() }
    finally { setBusy(null) }
  }

  return (
    <Drawer open={open} onOpenChange={(o) => { if (!o) onClose() }} position="bottom">
      <DrawerPopup showBar showCloseButton={false}>
        <div className="px-5 pb-2 pt-1">
          <p className="text-sm font-semibold text-foreground truncate">Assign "{chore?.title}"</p>
        </div>
        <div className="flex flex-col px-3 pb-4">
          {members.map((member) => {
            const name = member.alias ?? member.user.displayName
            const initials = name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
            return (
              <button
                key={member.user.id}
                type="button"
                onClick={() => assign(member.user.id)}
                disabled={busy !== null}
                className="flex items-center gap-3 px-3 py-3 rounded-xl hover:bg-accent transition-colors"
              >
                <Avatar className="size-8 shrink-0">
                  {member.user.avatarUrl && <AvatarImage src={member.user.avatarUrl} alt={name} />}
                  <AvatarFallback className="text-xs text-white font-bold" style={{ backgroundColor: member.user.accentColor }}>
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <span className="flex-1 text-sm font-medium text-left">{name}</span>
                {busy === member.user.id && (
                  <span className="text-xs text-muted-foreground">Assigning…</span>
                )}
              </button>
            )
          })}
        </div>
      </DrawerPopup>
    </Drawer>
  )
}

// ─── Mobile tabbed view ───────────────────────────────────────────────────────

function MobileChoreView({
  family,
  poolChores,
  currentUserId,
  isPrivileged,
  onAssign,
  onComplete,
  onRetry,
  onApprove,
  onReject,
  onRevoke,
  onEdit,
  onDeleteChore,
}: {
  family: GqlFamilyForChores
  poolChores: GqlChoreDetail[]
  currentUserId: string
  isPrivileged: boolean
  onAssign: (choreId: string, memberId: string) => Promise<void>
  onComplete: (id: string) => Promise<void>
  onRetry: (id: string) => Promise<void>
  onApprove: (id: string) => Promise<void>
  onReject: (id: string) => Promise<void>
  onRevoke: (id: string) => Promise<void>
  onEdit: (c: GqlChoreDetail) => void
  onDeleteChore: () => void
}) {
  const defaultMember = family.members.find((m) => m.user.id === currentUserId)?.user.id
    ?? family.members[0]?.user.id ?? ''
  const [activeTab, setActiveTab] = useState<string>(defaultMember)
  const [assignTarget, setAssignTarget] = useState<GqlChoreDetail | null>(null)
  const [poolOpen, setPoolOpen] = useState(false)
  const [, deleteChore] = useMutation(DELETE_CHORE_MUTATION)

  const activeMember = family.members.find((m) => m.user.id === activeTab)

  const memberAssignments = useMemo(() => {
    if (!activeMember) return { active: [], approved: [] }
    const active: Array<{ chore: GqlChoreDetail; assignment: GqlChoreAssignmentDetail }> = []
    const approved: Array<{ chore: GqlChoreDetail; assignment: GqlChoreAssignmentDetail }> = []
    for (const chore of family.chores) {
      for (const a of chore.assignments) {
        if (a.assignee.id !== activeMember.user.id) continue
        if (a.status === 'PENDING' || a.status === 'COMPLETED' || a.status === 'REJECTED') active.push({ chore, assignment: a })
        else if (a.status === 'APPROVED') approved.push({ chore, assignment: a })
      }
    }
    const order = { PENDING: 0, REJECTED: 1, COMPLETED: 2, APPROVED: 3 }
    active.sort((a, b) => order[a.assignment.status] - order[b.assignment.status])
    approved.sort((a, b) =>
      new Date(b.assignment.approvedAt ?? '').getTime() - new Date(a.assignment.approvedAt ?? '').getTime(),
    )
    return { active, approved: approved.slice(0, 3) }
  }, [family.chores, activeMember])

  async function handleDelete(chore: GqlChoreDetail) {
    const res = await deleteChore({ id: chore.id })
    if (res.error) toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Delete failed' })
    else { toastManager.add({ title: 'Chore deleted' }); onDeleteChore() }
  }

  function openAssign(chore: GqlChoreDetail) {
    setPoolOpen(false)
    setAssignTarget(chore)
  }

  return (
    <div className="md:hidden flex flex-col gap-4">
      {/* Face grid — members only */}
      <div className="grid grid-cols-5 gap-2">
        {family.members.map((member) => {
          const name = member.alias ?? member.user.displayName
          const firstName = name.split(' ')[0]!
          const initials = name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
          const isActive = activeTab === member.user.id
          const pendingCount = family.chores.reduce((n, chore) =>
            n + chore.assignments.filter((a) =>
              a.assignee.id === member.user.id &&
              (a.status === 'PENDING' || a.status === 'REJECTED' || a.status === 'COMPLETED'),
            ).length, 0,
          )
          return (
            <button
              key={member.user.id}
              type="button"
              onClick={() => setActiveTab(member.user.id)}
              className="flex flex-col items-center gap-1 rounded-xl p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="relative">
                <Avatar
                  className="size-12 border-2 transition-all"
                  style={{ borderColor: isActive ? member.user.accentColor : 'transparent' }}
                >
                  {member.user.avatarUrl && <AvatarImage src={member.user.avatarUrl} alt={name} />}
                  <AvatarFallback
                    className="text-sm font-semibold"
                    style={{ backgroundColor: `${member.user.accentColor}22`, color: member.user.accentColor }}
                  >
                    {initials}
                  </AvatarFallback>
                </Avatar>
                {pendingCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] rounded-full bg-destructive text-white text-[9px] font-bold flex items-center justify-center px-1 leading-none">
                    {pendingCount}
                  </span>
                )}
              </div>
              <span className={cn(
                'text-[10px] font-medium text-center leading-tight',
                isActive ? 'text-foreground' : 'text-muted-foreground',
              )}>{firstName}</span>
            </button>
          )
        })}
      </div>

      {/* Pool tray trigger — privileged only, shown when there are unassigned chores */}
      {isPrivileged && poolChores.length > 0 && (
        <button
          type="button"
          onClick={() => setPoolOpen(true)}
          className="flex items-center gap-2.5 w-full px-4 py-3 rounded-xl bg-muted/60 border border-dashed border-border hover:bg-muted transition-colors"
        >
          <ChevronsUpIcon className="size-4 text-muted-foreground shrink-0" />
          <span className="flex-1 text-left text-sm text-muted-foreground">
            {poolChores.length} unassigned {poolChores.length === 1 ? 'chore' : 'chores'} in pool
          </span>
          <span className="min-w-[20px] h-5 rounded-full bg-destructive text-white text-[9px] font-bold flex items-center justify-center px-1.5 leading-none">
            {poolChores.length}
          </span>
        </button>
      )}

      {/* Member chores */}
      {activeMember && (
        <div className="flex flex-col gap-3">
          {memberAssignments.active.length === 0 && memberAssignments.approved.length === 0 && (
            <div className="flex flex-col items-center justify-center py-12 gap-2 text-center">
              <CheckIcon className="size-8 text-muted-foreground/30" />
              <p className="text-sm text-muted-foreground">No chores assigned</p>
            </div>
          )}
          {memberAssignments.active.map(({ chore, assignment }) => (
            <CardContent
              key={assignment.id}
              chore={chore}
              assignment={assignment}
              isOwn={assignment.assignee.id === currentUserId}
              isPrivileged={isPrivileged}
              onComplete={onComplete}
              onRetry={onRetry}
              onApprove={onApprove}
              onReject={onReject}
              onRevoke={onRevoke}
            />
          ))}
          {memberAssignments.approved.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground px-1">Done</span>
              {memberAssignments.approved.map(({ chore, assignment }) => (
                <CardContent
                  key={assignment.id}
                  chore={chore}
                  assignment={assignment}
                  isOwn={assignment.assignee.id === currentUserId}
                  isPrivileged={isPrivileged}
                  onComplete={onComplete}
                  onRetry={onRetry}
                  onApprove={onApprove}
                  onReject={onReject}
                  onRevoke={onRevoke}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Pool bottom drawer */}
      <Drawer open={poolOpen} onOpenChange={setPoolOpen} position="bottom">
        <DrawerPopup showBar showCloseButton={false}>
          <div className="flex items-center justify-between px-5 pb-3 pt-1">
            <span className="text-sm font-semibold text-foreground">Unassigned chores</span>
            <span className="text-xs text-muted-foreground">{poolChores.length} in pool</span>
          </div>
          <div className="flex flex-col gap-3 px-4 pb-5 max-h-[60vh] overflow-y-auto">
            {poolChores.map((chore) => (
              <div key={chore.id} className="flex flex-col gap-1.5">
                <CardContent chore={chore} isOwn={false} isPrivileged={false} />
                <div className="flex gap-1.5">
                  <Button
                    type="button" size="sm" variant="outline"
                    className="flex-1 text-xs"
                    onClick={() => openAssign(chore)}
                  >
                    <UserPlusIcon className="size-3.5" /> Assign
                  </Button>
                  <Button
                    type="button" size="icon-sm" variant="outline"
                    onClick={() => { setPoolOpen(false); onEdit(chore) }} aria-label="Edit"
                  >
                    <PencilIcon className="size-3.5" />
                  </Button>
                  <Button
                    type="button" size="icon-sm" variant="outline"
                    onClick={() => handleDelete(chore)}
                    className="text-muted-foreground hover:text-destructive"
                    aria-label="Delete"
                  >
                    <Trash2Icon className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </DrawerPopup>
      </Drawer>

      {/* Assign drawer */}
      <AssignDrawer
        chore={assignTarget}
        members={family.members}
        open={assignTarget !== null}
        onClose={() => setAssignTarget(null)}
        onAssign={onAssign}
      />
    </div>
  )
}

// ─── Kanban board ─────────────────────────────────────────────────────────────

function KanbanBoard({
  family,
  currentUserId,
  isPrivileged,
  refetch,
  onEditChore,
  onDeleteChore,
}: {
  family: GqlFamilyForChores
  currentUserId: string
  isPrivileged: boolean
  refetch: (opts?: object) => void
  onEditChore: (c: GqlChoreDetail) => void
  onDeleteChore: (c: GqlChoreDetail) => void
}) {
  const [, assignChore] = useMutation(ASSIGN_CHORE_MUTATION)
  const [, reassignChore] = useMutation(REASSIGN_CHORE_MUTATION)
  const [, unassignChore] = useMutation(UNASSIGN_CHORE_MUTATION)
  const [, completeChore] = useMutation(COMPLETE_CHORE_MUTATION)
  const [, retryChore] = useMutation(RETRY_CHORE_MUTATION)
  const [, approveChore] = useMutation(APPROVE_CHORE_MUTATION)
  const [, rejectChore] = useMutation(REJECT_CHORE_MUTATION)
  const [, revokeApproval] = useMutation(REVOKE_CHORE_APPROVAL_MUTATION)

  const [activeId, setActiveId] = useState<string | null>(null)
  const activeDataRef = useRef<Record<string, unknown>>({})

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  )

  // Multi-assign chores always stay in the pool; single-assign chores leave when assigned
  const poolChores = useMemo(() => {
    return family.chores.filter((chore) => {
      if (chore.isMulti) return true
      const active = chore.assignments.filter(
        (a) => a.status === 'PENDING' || a.status === 'COMPLETED' || a.status === 'REJECTED',
      )
      return active.length === 0
    })
  }, [family.chores])

  // Stable callbacks so memoized columns don't re-render on each board render
  const handleComplete = useCallback(async (assignmentId: string) => {
    const res = await completeChore({ assignmentId })
    if (res.error) {
      toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Something went wrong' })
      return
    }
    toastManager.add({ title: 'Great job! Waiting for approval ⭐' })
    refetch({ requestPolicy: 'network-only' })
  }, [completeChore, refetch])

  const handleRetry = useCallback(async (assignmentId: string) => {
    const res = await retryChore({ assignmentId })
    if (res.error) {
      toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Something went wrong' })
      return
    }
    toastManager.add({ title: "Give it another shot! Mark it done when you're ready." })
    refetch({ requestPolicy: 'network-only' })
  }, [retryChore, refetch])

  const handleApprove = useCallback(async (assignmentId: string) => {
    const res = await approveChore({ assignmentId })
    if (res.error) {
      toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Approve failed' })
    } else {
      toastManager.add({ title: 'Chore approved! Points awarded.' })
      refetch({ requestPolicy: 'network-only' })
    }
  }, [approveChore, refetch])

  const handleReject = useCallback(async (assignmentId: string) => {
    const res = await rejectChore({ assignmentId })
    if (res.error) {
      toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Reject failed' })
    } else {
      toastManager.add({ title: 'Chore sent back for a redo.' })
      refetch({ requestPolicy: 'network-only' })
    }
  }, [rejectChore, refetch])

  const handleRevoke = useCallback(async (assignmentId: string) => {
    const res = await revokeApproval({ assignmentId })
    if (res.error) {
      toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Revoke failed' })
    } else {
      toastManager.add({ title: 'Approval revoked — points deducted.' })
      refetch({ requestPolicy: 'network-only' })
    }
  }, [revokeApproval, refetch])

  const handleAssign = useCallback(async (choreId: string, memberId: string) => {
    const res = await assignChore({ choreId, assigneeId: memberId })
    if (res.error) toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Assign failed' })
    else refetch({ requestPolicy: 'network-only' })
  }, [assignChore, refetch])

  // Drag overlay source data
  const activeChore = activeId?.startsWith('chore-')
    ? family.chores.find((c) => c.id === (activeDataRef.current.choreId as string))
    : null
  const activeAssignment = activeId?.startsWith('assignment-')
    ? (() => {
        const choreId = activeDataRef.current.choreId as string
        const assignmentId = activeDataRef.current.assignmentId as string
        const chore = family.chores.find((c) => c.id === choreId)
        const assignment = chore?.assignments.find((a) => a.id === assignmentId)
        return chore && assignment ? { chore, assignment } : null
      })()
    : null

  function handleDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id))
    activeDataRef.current = (event.active.data.current ?? {}) as Record<string, unknown>
  }

  async function handleDragEnd(event: DragEndEvent) {
    setActiveId(null)
    activeDataRef.current = {}
    const { active, over } = event
    if (!over) return

    const overId = String(over.id)
    const dragId = String(active.id)
    const data = (active.data.current ?? {}) as Record<string, unknown>

    if (dragId.startsWith('chore-')) {
      if (overId.startsWith('member-')) {
        const memberId = overId.replace('member-', '')
        const res = await assignChore({ choreId: data.choreId as string, assigneeId: memberId })
        if (res.error) toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Assign failed' })
        else refetch({ requestPolicy: 'network-only' })
      }
    } else if (dragId.startsWith('assignment-')) {
      const assignmentId = data.assignmentId as string
      const currentAssigneeId = data.assigneeId as string

      if (overId === 'pool') {
        const res = await unassignChore({ assignmentId })
        if (res.error) toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Unassign failed' })
        else refetch({ requestPolicy: 'network-only' })
      } else if (overId.startsWith('member-')) {
        const newMemberId = overId.replace('member-', '')
        if (newMemberId !== currentAssigneeId) {
          const res = await reassignChore({ assignmentId, assigneeId: newMemberId })
          if (res.error) toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Reassign failed' })
          else refetch({ requestPolicy: 'network-only' })
        }
      }
    }
  }

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <MobileChoreView
        family={family}
        poolChores={poolChores}
        currentUserId={currentUserId}
        isPrivileged={isPrivileged}
        onAssign={handleAssign}
        onComplete={handleComplete}
        onRetry={handleRetry}
        onApprove={handleApprove}
        onReject={handleReject}
        onRevoke={handleRevoke}
        onEdit={onEditChore}
        onDeleteChore={() => refetch({ requestPolicy: 'network-only' })}
      />
      <div className="hidden md:grid grid-cols-3 gap-4 pb-4">
        <PoolColumn
          chores={poolChores}
          isPrivileged={isPrivileged}
          onEdit={onEditChore}
          onDelete={onDeleteChore}
        />

        {family.members.map((member) => (
          <MemberColumn
            key={member.user.id}
            member={member}
            chores={family.chores}
            currentUserId={currentUserId}
            isPrivileged={isPrivileged}
            onComplete={handleComplete}
            onRetry={handleRetry}
            onApprove={handleApprove}
            onReject={handleReject}
            onRevoke={handleRevoke}
          />
        ))}
      </div>

      <DragOverlay>
        {activeChore && (
          <div className="w-[210px] rotate-2 shadow-2xl">
            <CardContent chore={activeChore} isOwn={false} isPrivileged={false} />
          </div>
        )}
        {activeAssignment && (
          <div className="w-[210px] rotate-2 shadow-2xl">
            <CardContent
              chore={activeAssignment.chore}
              assignment={activeAssignment.assignment}
              isOwn={false}
              isPrivileged={false}
            />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export function ChoresPage() {
  const { user } = useAuth()
  const membership = (user as any)?.memberships?.[0]
  const familyId: string = membership?.family?.id ?? ''
  const role: string = membership?.role ?? 'CHILD'
  const isPrivileged = role === 'OWNER' || role === 'PARENT' || role === 'GUARDIAN'

  const [choreDialogOpen, setChoreDialogOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<GqlChoreDetail | undefined>()
  const [clearing, setClearing] = useState(false)

  const [, clearCompleted] = useMutation(CLEAR_COMPLETED_ASSIGNMENTS_MUTATION)

  const [{ data, fetching, error }, refetch] = useQuery({
    query: FAMILY_CHORES_QUERY,
    variables: { familyId },
    pause: !familyId,
    requestPolicy: 'cache-and-network',
  })

  const family: GqlFamilyForChores | null = data?.family ?? null

  const pendingApprovalCount = useMemo(() => {
    if (!family) return 0
    let count = 0
    for (const chore of family.chores) {
      for (const a of chore.assignments) {
        if (a.status === 'COMPLETED') count++
      }
    }
    return count
  }, [family])

  const approvedCount = useMemo(() => {
    if (!family) return 0
    let count = 0
    for (const chore of family.chores) {
      for (const a of chore.assignments) {
        if (a.status === 'APPROVED') count++
      }
    }
    return count
  }, [family])

  function openCreate() {
    setEditTarget(undefined)
    setChoreDialogOpen(true)
  }

  function openEdit(c: GqlChoreDetail) {
    setEditTarget(c)
    setChoreDialogOpen(true)
  }

  function closeChoreDialog() {
    setChoreDialogOpen(false)
    setEditTarget(undefined)
  }

  async function handleClearCompleted() {
    setClearing(true)
    try {
      const res = await clearCompleted({ familyId })
      if (res.error) {
        toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Clear failed' })
      } else {
        const count = res.data?.clearCompletedAssignments ?? 0
        toastManager.add({ title: `Cleared ${count} completed chore${count !== 1 ? 's' : ''}` })
        refetch({ requestPolicy: 'network-only' })
      }
    } finally {
      setClearing(false)
    }
  }

  if (!familyId) {
    return (
      <div className="flex h-full items-center justify-center">
        <Empty className="py-12"><EmptyDescription>You're not in a family yet.</EmptyDescription></Empty>
      </div>
    )
  }

  if (fetching && !data) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pb-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-col gap-2 min-w-0">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-[300px] rounded-xl" />
          </div>
        ))}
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
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-lg font-semibold">Chores</h1>

        {isPrivileged && (
          <div className="flex items-center gap-2">
            {pendingApprovalCount > 0 && (
              <Badge variant="secondary" className="gap-1.5">
                <ClockIcon className="size-3 animate-pulse text-amber-500" />
                {pendingApprovalCount} awaiting approval
              </Badge>
            )}
            {approvedCount > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleClearCompleted}
                loading={clearing}
                className="text-muted-foreground"
              >
                <Eraser className="size-3.5" />
                Clear completed
              </Button>
            )}
            <Button type="button" size="sm" onClick={openCreate}>
              <PlusIcon className="size-4" />
              New chore
            </Button>
          </div>
        )}
      </div>

      <KanbanBoard
        family={family}
        currentUserId={user?.id ?? ''}
        isPrivileged={isPrivileged}
        refetch={refetch}
        onEditChore={openEdit}
        onDeleteChore={() => refetch({ requestPolicy: 'network-only' })}
      />

      <Dialog open={choreDialogOpen} onOpenChange={(open) => { if (!open) closeChoreDialog() }}>
        <ChoreFormDialog
          familyId={familyId}
          chore={editTarget}
          open={choreDialogOpen}
          onClose={closeChoreDialog}
          onSaved={() => refetch({ requestPolicy: 'network-only' })}
        />
      </Dialog>
    </div>
  )
}
