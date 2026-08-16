import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react'
import { useQuery, useMutation } from 'urql'
import {
  PlusIcon, Trash2Icon, PinIcon, PinOffIcon,
  LockIcon, UsersIcon, UserIcon, BabyIcon, GlobeIcon, SlidersHorizontalIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectTrigger, SelectValue, SelectPopup, SelectItem } from '@/components/ui/select'
import {
  Dialog, DialogClose, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle,
} from '@/components/ui/dialog'
import {
  Drawer, DrawerPopup, DrawerHeader,
} from '@/components/ui/drawer'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Field, FieldLabel } from '@/components/ui/field'
import { useAuth } from '@/contexts/auth-context'
import { cn } from '@/lib/utils'
import { NoteEditor, noteSnippet, extractHashtags } from '@/components/NoteEditor'
import type { SaveStatus } from '@/components/NoteEditor'
import {
  NOTES_QUERY, CREATE_NOTE_MUTATION, UPDATE_NOTE_MUTATION, DELETE_NOTE_MUTATION,
} from '@/lib/gql'
import type { GqlNote, NoteVisibility } from '@/lib/gql'

// ─── Constants ────────────────────────────────────────────────────────────────

const VISIBILITY_LABELS: Record<NoteVisibility, string> = {
  PRIVATE:  'Private',
  PARENTS:  'Parents',
  MEMBER:   'Shared',
  CHILDREN: 'Children',
  FAMILY:   'Family',
}

const VISIBILITY_ICONS: Record<NoteVisibility, React.ReactNode> = {
  PRIVATE:  <LockIcon className="size-3" />,
  PARENTS:  <UsersIcon className="size-3" />,
  MEMBER:   <UserIcon className="size-3" />,
  CHILDREN: <BabyIcon className="size-3" />,
  FAMILY:   <GlobeIcon className="size-3" />,
}

const VISIBILITY_COLORS: Record<NoteVisibility, string> = {
  PRIVATE:  'text-muted-foreground',
  PARENTS:  'text-blue-500',
  MEMBER:   'text-purple-500',
  CHILDREN: 'text-orange-500',
  FAMILY:   'text-green-500',
}

type FilterTab = 'all' | NoteVisibility

const FILTER_TABS: { id: FilterTab; label: string }[] = [
  { id: 'all',      label: 'All' },
  { id: 'PRIVATE',  label: 'Private' },
  { id: 'PARENTS',  label: 'Parents' },
  { id: 'FAMILY',   label: 'Family' },
  { id: 'CHILDREN', label: 'Children' },
  { id: 'MEMBER',   label: 'Shared' },
]

const PARENT_ROLES = ['OWNER', 'PARENT', 'GUARDIAN']
function isParent(role: string) { return PARENT_ROLES.includes(role) }

// ─── Save badge ───────────────────────────────────────────────────────────────

function SaveBadge({ status }: { status: SaveStatus }) {
  if (status === 'idle') return null
  return (
    <span className={cn(
      'text-[11px] font-medium',
      status === 'saving' || status === 'pending' ? 'text-muted-foreground' :
      status === 'saved' ? 'text-green-500' :
      'text-destructive',
    )}>
      {status === 'pending' || status === 'saving' ? 'Saving…' :
       status === 'saved' ? 'Saved' : 'Error saving'}
    </span>
  )
}

// ─── Note card ────────────────────────────────────────────────────────────────

function NoteCard({
  note,
  onOpen,
  onPin,
  onDelete,
  isOwner,
}: {
  note: GqlNote
  onOpen: () => void
  onPin: (e: React.MouseEvent) => void
  onDelete: (e: React.MouseEvent) => void
  isOwner: boolean
}) {
  const snippet = useMemo(() => noteSnippet(note.content ?? ''), [note.content])
  const hashtags = useMemo(() => extractHashtags(note.content ?? ''), [note.content])

  return (
    <div
      className="group relative rounded-xl border bg-card px-4 py-3.5 hover:bg-muted/20 transition-colors cursor-pointer flex flex-col gap-2"
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
    >
      {/* Top row: visibility + pin */}
      <div className="flex items-center gap-1.5">
        <span className={cn('flex items-center gap-1 text-[11px] font-semibold', VISIBILITY_COLORS[note.visibility])}>
          {VISIBILITY_ICONS[note.visibility]}
          {VISIBILITY_LABELS[note.visibility]}
        </span>
        {note.pinned && <PinIcon className="size-3 text-amber-500" />}
      </div>

      {/* Title */}
      <p className="text-sm font-semibold leading-snug line-clamp-2">
        {note.title || <span className="text-muted-foreground/60 font-normal italic">Untitled</span>}
      </p>

      {/* Snippet */}
      {snippet && (
        <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">{snippet}</p>
      )}

      {/* Hashtags */}
      {hashtags.length > 0 && (
        <div className="flex gap-1 flex-wrap">
          {hashtags.slice(0, 4).map((tag) => (
            <span key={tag} className="text-[10px] font-semibold text-primary bg-primary/10 rounded px-1.5 py-0.5">
              #{tag}
            </span>
          ))}
        </div>
      )}

      {/* Bottom row: date */}
      <p className="text-[11px] text-muted-foreground mt-auto pt-1">
        {new Date(note.updatedAt).toLocaleDateString(undefined, { day: '2-digit', month: 'short' })}
      </p>

      {/* Hover actions */}
      {isOwner && (
        <div className="absolute top-2.5 right-2.5 flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity z-10">
          <button
            type="button"
            title={note.pinned ? 'Unpin' : 'Pin'}
            onClick={onPin}
            className="size-6 flex items-center justify-center rounded text-muted-foreground hover:text-amber-500 hover:bg-accent transition-colors"
          >
            {note.pinned ? <PinOffIcon className="size-3" /> : <PinIcon className="size-3" />}
          </button>
          <button
            type="button"
            title="Delete"
            onClick={onDelete}
            className="size-6 flex items-center justify-center rounded text-muted-foreground hover:text-destructive hover:bg-accent transition-colors"
          >
            <Trash2Icon className="size-3" />
          </button>
        </div>
      )}
    </div>
  )
}

// ─── New note dialog ──────────────────────────────────────────────────────────

function NewNoteDialog({
  open,
  onClose,
  role,
  familyId,
  familyMembers,
  onCreate,
}: {
  open: boolean
  onClose: () => void
  role: string
  familyId: string
  familyMembers: Array<{ id: string; displayName: string }>
  onCreate: (note: GqlNote) => void
}) {
  const [title, setTitle] = useState('')
  const [visibility, setVisibility] = useState<NoteVisibility>('PRIVATE')
  const [targetUserId, setTargetUserId] = useState('')
  const [saving, setSaving] = useState(false)
  const [, createNote] = useMutation(CREATE_NOTE_MUTATION)

  const allowedVisibilities: NoteVisibility[] = isParent(role)
    ? ['PRIVATE', 'PARENTS', 'MEMBER', 'CHILDREN', 'FAMILY']
    : ['PRIVATE', 'FAMILY']

  useEffect(() => {
    if (open) { setTitle(''); setVisibility('PRIVATE'); setTargetUserId('') }
  }, [open])

  async function handleCreate() {
    setSaving(true)
    try {
      const result = await createNote({
        input: {
          familyId,
          title: title.trim() || null,
          content: null,
          type: 'NOTE',
          visibility,
          targetUserId: visibility === 'MEMBER' ? targetUserId || null : null,
        },
      })
      if (result.data?.createNote) onCreate(result.data.createNote as GqlNote)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>New Note</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-4">
            <Field>
              <FieldLabel>Title</FieldLabel>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Optional title"
                onKeyDown={(e) => e.key === 'Enter' && !saving && handleCreate()}
                autoFocus
              />
            </Field>
            <Field>
              <FieldLabel>Visibility</FieldLabel>
              <Select
                value={visibility}
                onValueChange={(v) => setVisibility((v ?? 'PRIVATE') as NoteVisibility)}
                items={allowedVisibilities.map((v) => ({ label: VISIBILITY_LABELS[v], value: v }))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup>
                  {allowedVisibilities.map((v) => (
                    <SelectItem key={v} value={v}>{VISIBILITY_LABELS[v]}</SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </Field>
            {visibility === 'MEMBER' && familyMembers.length > 0 && (
              <Field>
                <FieldLabel>Share with</FieldLabel>
                <Select
                  value={targetUserId}
                  onValueChange={(v) => setTargetUserId(v ?? '')}
                  items={familyMembers.map((m) => ({ label: m.displayName, value: m.id }))}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Choose a person…" />
                  </SelectTrigger>
                  <SelectPopup>
                    {familyMembers.map((m) => (
                      <SelectItem key={m.id} value={m.id}>{m.displayName}</SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>
            )}
          </div>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />} onClick={onClose}>
            Cancel
          </DialogClose>
          <Button onClick={handleCreate} disabled={saving}>
            {saving ? 'Creating…' : 'Create'}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}

// ─── Edit note dialog ─────────────────────────────────────────────────────────

function EditNoteDialog({
  open,
  onClose,
  note,
  role,
  familyMembers,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  note: GqlNote | null
  role: string
  familyMembers: Array<{ id: string; displayName: string }>
  onSaved: () => void
}) {
  const [visibility, setVisibility] = useState<NoteVisibility>('PRIVATE')
  const [targetUserId, setTargetUserId] = useState('')
  const [saving, setSaving] = useState(false)
  const [, updateNote] = useMutation(UPDATE_NOTE_MUTATION)

  const allowedVisibilities: NoteVisibility[] = isParent(role)
    ? ['PRIVATE', 'PARENTS', 'MEMBER', 'CHILDREN', 'FAMILY']
    : ['PRIVATE', 'FAMILY']

  useEffect(() => {
    if (open && note) {
      setVisibility(note.visibility)
      setTargetUserId(note.targetUser?.id ?? '')
    }
  }, [open, note])

  async function handleSave() {
    if (!note) return
    setSaving(true)
    try {
      await updateNote({
        id: note.id,
        input: {
          visibility,
          targetUserId: visibility === 'MEMBER' ? targetUserId || null : null,
        },
      })
      onSaved()
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>Note settings</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-4">
            <Field>
              <FieldLabel>Visibility</FieldLabel>
              <Select
                value={visibility}
                onValueChange={(v) => setVisibility((v ?? 'PRIVATE') as NoteVisibility)}
                items={allowedVisibilities.map((v) => ({ label: VISIBILITY_LABELS[v], value: v }))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup>
                  {allowedVisibilities.map((v) => (
                    <SelectItem key={v} value={v}>
                      <span className={cn('flex items-center gap-1.5', VISIBILITY_COLORS[v])}>
                        {VISIBILITY_ICONS[v]}
                        {VISIBILITY_LABELS[v]}
                      </span>
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </Field>
            {visibility === 'MEMBER' && familyMembers.length > 0 && (
              <Field>
                <FieldLabel>Share with</FieldLabel>
                <Select
                  value={targetUserId}
                  onValueChange={(v) => setTargetUserId(v ?? '')}
                  items={familyMembers.map((m) => ({ label: m.displayName, value: m.id }))}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Choose a person…" />
                  </SelectTrigger>
                  <SelectPopup>
                    {familyMembers.map((m) => (
                      <SelectItem key={m.id} value={m.id}>{m.displayName}</SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </Field>
            )}
          </div>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />} onClick={onClose}>Cancel</DialogClose>
          <Button onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}

// ─── Notes page ───────────────────────────────────────────────────────────────

export function NotesPage() {
  const { user } = useAuth()
  const familyId = user?.memberships?.[0]?.family?.id ?? ''
  const role = user?.memberships?.[0]?.role ?? 'CHILD'

  const [{ data, fetching }, reexecute] = useQuery({
    query: NOTES_QUERY,
    variables: { familyId },
    pause: !familyId,
  })

  const notes: GqlNote[] = (data?.notes ?? []) as GqlNote[]

  const [, updateNote] = useMutation(UPDATE_NOTE_MUTATION)
  const [, deleteNote] = useMutation(DELETE_NOTE_MUTATION)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [editingSettings, setEditingSettings] = useState(false)
  const [search, setSearch] = useState('')
  const [filterTab, setFilterTab] = useState<FilterTab>('all')
  const [tagFilter, setTagFilter] = useState<string | null>(null)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  const [localTitle, setLocalTitle] = useState('')
  const titleRef = useRef<HTMLInputElement>(null)

  const selected = useMemo(
    () => notes.find((n) => n.id === selectedId) ?? null,
    [notes, selectedId],
  )

  useEffect(() => {
    setLocalTitle(selected?.title ?? '')
    setSaveStatus('idle')
  }, [selectedId, selected?.id])

  const allHashtags = useMemo(() => {
    const counts = new Map<string, number>()
    for (const n of notes) {
      for (const tag of extractHashtags(n.content ?? '')) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1)
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).map(([tag]) => tag)
  }, [notes])

  const filtered = useMemo(() => {
    let list = [...notes]
    if (filterTab !== 'all') list = list.filter((n) => n.visibility === filterTab)
    if (tagFilter) list = list.filter((n) => extractHashtags(n.content ?? '').includes(tagFilter))
    if (search.trim()) {
      const q = search.toLowerCase()
      list = list.filter((n) =>
        (n.title ?? '').toLowerCase().includes(q) ||
        (n.content ?? '').toLowerCase().includes(q),
      )
    }
    return list.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
      return b.updatedAt.localeCompare(a.updatedAt)
    })
  }, [notes, filterTab, tagFilter, search])

  const familyMembers = useMemo(() => {
    const members: Array<{ id: string; displayName: string }> = []
    for (const n of notes) {
      if (n.createdBy && n.createdBy.id !== user?.id) {
        if (!members.find((m) => m.id === n.createdBy.id)) {
          members.push({ id: n.createdBy.id, displayName: n.createdBy.displayName })
        }
      }
    }
    return members
  }, [notes, user?.id])

  const handleSaveContent = useCallback(async (json: string) => {
    if (!selectedId) return
    await updateNote({ id: selectedId, input: { content: json } })
    reexecute({ requestPolicy: 'network-only' })
  }, [selectedId, updateNote, reexecute])

  const handleTitleBlur = useCallback(async () => {
    if (!selectedId || localTitle === (selected?.title ?? '')) return
    setSaveStatus('saving')
    try {
      await updateNote({ id: selectedId, input: { title: localTitle.trim() || null } })
      setSaveStatus('saved')
      reexecute({ requestPolicy: 'network-only' })
    } catch {
      setSaveStatus('error')
    }
  }, [selectedId, localTitle, selected?.title, updateNote, reexecute])

  const handleTogglePin = useCallback(async (note: GqlNote, e: React.MouseEvent) => {
    e.stopPropagation()
    await updateNote({ id: note.id, input: { pinned: !note.pinned } })
    reexecute({ requestPolicy: 'network-only' })
  }, [updateNote, reexecute])

  const handleDelete = useCallback(async (note: GqlNote, e: React.MouseEvent) => {
    e.stopPropagation()
    if (!window.confirm(`Delete "${note.title || 'Untitled'}"?`)) return
    if (selectedId === note.id) setSelectedId(null)
    await deleteNote({ id: note.id })
    reexecute({ requestPolicy: 'network-only' })
  }, [selectedId, deleteNote, reexecute])

  const handleNoteCreated = useCallback((note: GqlNote) => {
    setCreating(false)
    reexecute({ requestPolicy: 'network-only' })
    setSelectedId(note.id)
  }, [reexecute])

  const isOwner = (note: GqlNote) => note.createdBy?.id === user?.id

  return (
    <div className="flex flex-col gap-4">

      {/* ── Controls row ── */}
      <div className="flex items-start gap-3 flex-wrap">
        <div className="flex-1 min-w-48">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search notes…"
            className="h-9"
          />
        </div>

        <Tabs value={filterTab} onValueChange={(v) => setFilterTab(v as FilterTab)}>
          <TabsList>
            {FILTER_TABS.map((tab) => (
              <TabsTrigger key={tab.id} value={tab.id}>{tab.label}</TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <Button onClick={() => setCreating(true)}>
          <PlusIcon className="size-4" />
          New Note
        </Button>
      </div>

      {/* ── Hashtag filter chips ── */}
      {allHashtags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {allHashtags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setTagFilter(tagFilter === tag ? null : tag)}
              className={cn(
                'text-xs font-semibold px-2 py-0.5 rounded-full border transition-colors',
                tagFilter === tag
                  ? 'bg-primary/15 text-primary border-primary/40'
                  : 'bg-primary/5 text-primary/70 border-transparent hover:border-primary/30',
              )}
            >
              #{tag}
            </button>
          ))}
        </div>
      )}

      {/* ── Note cards ── */}
      {fetching && notes.length === 0 ? (
        <div className="py-16 text-center text-sm text-muted-foreground">Loading…</div>
      ) : !fetching && filtered.length === 0 ? (
        <div className="py-16 text-center text-sm text-muted-foreground">
          {search || tagFilter ? 'No matching notes.' : 'No notes yet. Create one to get started.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.map((note) => (
            <NoteCard
              key={note.id}
              note={note}
              onOpen={() => setSelectedId(note.id)}
              onPin={(e) => handleTogglePin(note, e)}
              onDelete={(e) => handleDelete(note, e)}
              isOwner={isOwner(note)}
            />
          ))}
        </div>
      )}

      {filtered.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {filtered.length} {filtered.length === 1 ? 'note' : 'notes'}
        </p>
      )}

      {/* ── New note dialog ── */}
      <NewNoteDialog
        open={creating}
        onClose={() => setCreating(false)}
        role={role}
        familyId={familyId}
        familyMembers={familyMembers}
        onCreate={handleNoteCreated}
      />

      {/* ── Edit settings dialog ── */}
      <EditNoteDialog
        open={editingSettings}
        onClose={() => setEditingSettings(false)}
        note={selected}
        role={role}
        familyMembers={familyMembers}
        onSaved={() => reexecute({ requestPolicy: 'network-only' })}
      />

      {/* ── Editor drawer ── */}
      <Drawer
        open={!!selected}
        onOpenChange={(open) => !open && setSelectedId(null)}
        position="right"
      >
        <DrawerPopup showBar className="max-w-2xl flex flex-col">
          {selected && (
            <>
              <DrawerHeader className="gap-1 pb-3 border-b border-border flex-shrink-0">
                <input
                  ref={titleRef}
                  value={localTitle}
                  onChange={(e) => setLocalTitle(e.target.value)}
                  onBlur={handleTitleBlur}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); titleRef.current?.blur() } }}
                  placeholder="Untitled"
                  className="w-full bg-transparent border-none outline-none text-xl font-bold text-foreground placeholder:text-muted-foreground/40"
                />
                <div className="flex items-center gap-3 flex-wrap">
                  <span className={cn(
                    'flex items-center gap-1 text-[11px] font-semibold',
                    VISIBILITY_COLORS[selected.visibility],
                  )}>
                    {VISIBILITY_ICONS[selected.visibility]}
                    {VISIBILITY_LABELS[selected.visibility]}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {selected.createdBy?.displayName ?? 'Unknown'}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {new Date(selected.updatedAt).toLocaleDateString(undefined, {
                      day: '2-digit', month: 'short', year: 'numeric',
                    })}
                  </span>
                  {isOwner(selected) && (
                    <div className="flex gap-1 ml-auto items-center">
                      <button
                        type="button"
                        title="Note settings"
                        onClick={() => setEditingSettings(true)}
                        className="size-7 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                      >
                        <SlidersHorizontalIcon className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        title={selected.pinned ? 'Unpin' : 'Pin'}
                        onClick={(e) => handleTogglePin(selected, e)}
                        className="size-7 flex items-center justify-center rounded text-muted-foreground hover:text-amber-500 hover:bg-accent transition-colors"
                      >
                        {selected.pinned ? <PinOffIcon className="size-3.5" /> : <PinIcon className="size-3.5" />}
                      </button>
                      <button
                        type="button"
                        title="Delete note"
                        onClick={(e) => handleDelete(selected, e)}
                        className="size-7 flex items-center justify-center rounded text-muted-foreground hover:text-destructive hover:bg-accent transition-colors"
                      >
                        <Trash2Icon className="size-3.5" />
                      </button>
                      <SaveBadge status={saveStatus} />
                    </div>
                  )}
                  {!isOwner(selected) && <SaveBadge status={saveStatus} />}
                </div>
              </DrawerHeader>

              {/* Editor fills remaining drawer height */}
              <div className="flex-1 min-h-0 overflow-hidden">
                <NoteEditor
                  noteId={selected.id}
                  initialContent={selected.content ?? ''}
                  onSave={handleSaveContent}
                  onSaveStatus={setSaveStatus}
                />
              </div>
            </>
          )}
        </DrawerPopup>
      </Drawer>

    </div>
  )
}
