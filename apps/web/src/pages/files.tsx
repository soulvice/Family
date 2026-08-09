import { useState, useCallback, useRef, useEffect } from 'react'
import { useQuery, useMutation } from 'urql'
import { useSearchParams } from 'react-router'
import {
  FolderIcon, FolderPlusIcon, FileIcon, FileTextIcon, ImageIcon, VideoIcon,
  MusicIcon, FileCodeIcon, FileArchiveIcon, MoreHorizontalIcon, UploadIcon,
  LayoutGridIcon, ListIcon, Trash2Icon, LockIcon, EyeOffIcon, DownloadIcon,
  PencilIcon, MoveIcon, ShieldIcon, RotateCcwIcon, ArrowLeftIcon, UserIcon,
  LinkIcon, CopyIcon, CheckIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { toastManager } from '@/components/ui/toast'
import {
  Dialog, DialogClose, DialogFooter, DialogHeader, DialogPanel,
  DialogPopup, DialogTitle, DialogDescription,
} from '@/components/ui/dialog'
import { Field, FieldLabel } from '@/components/ui/field'
import { Form } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Menu, MenuTrigger, MenuPopup, MenuItem, MenuSeparator } from '@/components/ui/menu'
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList,
  BreadcrumbPage, BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { useAuth } from '@/contexts/auth-context'
import { getAccessToken } from '@/lib/auth'
import { cn } from '@/lib/utils'
import {
  HEALTH_FAMILY_QUERY,
  FOLDER_QUERY, TRASHED_FILES_QUERY,
  REQUEST_UPLOAD_MUTATION, TRASH_FILE_MUTATION, RESTORE_FILE_MUTATION,
  PERMANENT_DELETE_FILE_MUTATION, CREATE_FOLDER_MUTATION, DELETE_FOLDER_MUTATION,
  SET_FILE_PASSWORD_MUTATION, SET_FILE_RESTRICTION_MUTATION,
  RENAME_FILE_MUTATION, MOVE_FILE_MUTATION, REQUEST_FILE_DOWNLOAD_MUTATION,
  CREATE_FILE_LINK_MUTATION, DELETE_FILE_LINK_MUTATION,
  type GqlFile, type GqlFolderChild, type GqlFileLink,
} from '@/lib/gql'

// ─── Types ────────────────────────────────────────────────────────────────────

type ViewMode = 'grid' | 'list'
type NavItem = { id: string | null; name: string }

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
}

// retention = min_age + (min_age - max_age) * ((size / max_size) - 1)^3
const RETENTION_MIN_DAYS = 30
const RETENTION_MAX_DAYS = 365
const RETENTION_MAX_BYTES = 512 * 1024 * 1024

function fileRetentionDays(sizeBytes: number): number {
  const ratio = sizeBytes / RETENTION_MAX_BYTES - 1
  const raw = RETENTION_MIN_DAYS + (RETENTION_MIN_DAYS - RETENTION_MAX_DAYS) * Math.pow(ratio, 3)
  return Math.round(Math.max(RETENTION_MIN_DAYS, Math.min(RETENTION_MAX_DAYS, raw)))
}

function resolveExpiresAt(file: { expiresAt: string | null; createdAt: string; size: number }): string {
  if (file.expiresAt) return file.expiresAt
  const d = new Date(file.createdAt)
  d.setDate(d.getDate() + fileRetentionDays(file.size))
  return d.toISOString()
}

function formatExpiry(expiresAt: string | null): string | null {
  if (!expiresAt) return null
  const days = Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86400000)
  if (days < 0) return 'Expired'
  if (days === 0) return 'Expires today'
  if (days === 1) return 'Expires tomorrow'
  return `Expires in ${days}d`
}

function isNearExpiry(expiresAt: string | null): boolean {
  if (!expiresAt) return false
  const days = Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86400000)
  return days <= 7
}

function fileIcon(mimeType: string) {
  if (mimeType.startsWith('image/')) return ImageIcon
  if (mimeType.startsWith('video/')) return VideoIcon
  if (mimeType.startsWith('audio/')) return MusicIcon
  if (mimeType.includes('pdf')) return FileTextIcon
  if (mimeType.includes('zip') || mimeType.includes('tar') || mimeType.includes('gzip'))
    return FileArchiveIcon
  if (
    mimeType.includes('javascript') || mimeType.includes('json') ||
    mimeType.includes('html') || mimeType.includes('css')
  ) return FileCodeIcon
  if (
    mimeType.includes('word') || mimeType.includes('document') || mimeType.includes('text')
  ) return FileTextIcon
  return FileIcon
}

function getInitials(name: string): string {
  return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)
}

function formatTrashAge(deletedAt: string): string {
  const days = Math.floor((Date.now() - new Date(deletedAt).getTime()) / 86400000)
  if (days === 0) return 'Trashed today'
  if (days === 1) return 'Trashed yesterday'
  return `Trashed ${days}d ago`
}

// ─── Password dialog (download) ───────────────────────────────────────────────

function PasswordDialog({
  file, onClose, onSuccess,
}: { file: GqlFile; onClose: () => void; onSuccess: (url: string) => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [, requestDownload] = useMutation(REQUEST_FILE_DOWNLOAD_MUTATION)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const result = await requestDownload({ id: file.id, password })
      if (result.error) {
        const msg = result.error.graphQLErrors[0]?.message ?? ''
        const code = (result.error.graphQLErrors[0]?.extensions as Record<string, unknown>)?.code
        if (
          code === 'FORBIDDEN' ||
          msg.toLowerCase().includes('forbidden') ||
          msg.toLowerCase().includes('password') ||
          msg.toLowerCase().includes('incorrect')
        ) {
          setError('Incorrect password')
        } else {
          toastManager.add({ title: msg || 'Download failed' })
          onClose()
        }
      } else {
        const url = result.data?.requestFileDownload as string
        onSuccess(url)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogPopup className="w-full max-w-sm">
        <Form onSubmit={handleSubmit} className="contents">
          <DialogHeader>
            <DialogTitle>Password protected</DialogTitle>
            <DialogDescription>This file is password protected.</DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground truncate">{file.name}</p>
              <Field>
                <FieldLabel>Password</FieldLabel>
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setError(null) }}
                  placeholder="Enter file password"
                  autoFocus
                />
                {error && <p className="text-sm text-destructive mt-1">{error}</p>}
              </Field>
            </div>
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
            <Button type="submit" loading={busy}>Download</Button>
          </DialogFooter>
        </Form>
      </DialogPopup>
    </Dialog>
  )
}

// ─── Set password dialog ──────────────────────────────────────────────────────

function SetPasswordDialog({
  file, onClose, onSaved,
}: { file: GqlFile; onClose: () => void; onSaved: () => void }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [, setFilePassword] = useMutation(SET_FILE_PASSWORD_MUTATION)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const result = await setFilePassword({ id: file.id, password: password || null })
      if (result.error) {
        toastManager.add({ title: result.error.graphQLErrors[0]?.message ?? 'Failed to set password' })
      } else {
        toastManager.add({ title: password ? 'Password set' : 'Password removed' })
        onSaved()
        onClose()
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogPopup className="w-full max-w-sm">
        <Form onSubmit={handleSubmit} className="contents">
          <DialogHeader>
            <DialogTitle>{file.hasPassword ? 'Change password' : 'Set password'}</DialogTitle>
            <DialogDescription className="sr-only">Protect this file with a password</DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-3">
              <Field>
                <FieldLabel>New password</FieldLabel>
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={file.hasPassword ? 'New password (empty to remove)' : 'Set a password'}
                  autoFocus
                />
              </Field>
              <p className="text-xs text-muted-foreground">Leave empty to remove password protection.</p>
            </div>
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
            <Button type="submit" loading={busy}>{password ? 'Set password' : 'Remove password'}</Button>
          </DialogFooter>
        </Form>
      </DialogPopup>
    </Dialog>
  )
}

// ─── Member restriction dialog ────────────────────────────────────────────────

function MemberRestrictionDialog({
  file, familyId, onClose, onSaved,
}: { file: GqlFile; familyId: string; onClose: () => void; onSaved: () => void }) {
  const [selectedUserId, setSelectedUserId] = useState<string | null>(
    file.restrictedToMember?.id ?? null,
  )
  const [busy, setBusy] = useState(false)
  const [{ data: familyData, fetching }] = useQuery({
    query: HEALTH_FAMILY_QUERY,
    variables: { familyId },
  })
  const [, setRestriction] = useMutation(SET_FILE_RESTRICTION_MUTATION)

  type Member = {
    id: string; alias: string | null; role: string
    user: { id: string; displayName: string; avatarUrl: string | null; accentColor: string }
  }
  const members: Member[] = familyData?.family?.members ?? []

  async function handleSave() {
    setBusy(true)
    try {
      const result = await setRestriction({ id: file.id, userId: selectedUserId })
      if (result.error) {
        toastManager.add({ title: result.error.graphQLErrors[0]?.message ?? 'Failed to update restriction' })
      } else {
        toastManager.add({ title: selectedUserId ? 'File restricted to member' : 'Restriction removed' })
        onSaved()
        onClose()
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogPopup className="w-full max-w-sm">
        <DialogHeader>
          <DialogTitle>Restrict access</DialogTitle>
          <DialogDescription>Only the selected member can access this file.</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {fetching ? (
            <div className="flex flex-col gap-2">
              {[1, 2, 3].map((i) => <Skeleton key={i} className="h-12 rounded-xl" />)}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {/* No restriction */}
              <button
                type="button"
                onClick={() => setSelectedUserId(null)}
                className={cn(
                  'flex items-center gap-3 rounded-xl border-2 px-3 py-2.5 transition-colors text-left',
                  selectedUserId === null
                    ? 'border-primary bg-primary/5'
                    : 'border-border hover:bg-muted/40',
                )}
              >
                <div className="size-9 rounded-full bg-muted flex items-center justify-center shrink-0">
                  <UserIcon className="size-4 text-muted-foreground" />
                </div>
                <span className="text-sm font-medium">No restriction (all members)</span>
              </button>
              {/* Members */}
              {members.map((member) => {
                const name = member.alias ?? member.user.displayName
                const isSelected = selectedUserId === member.user.id
                const inits = getInitials(name)
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => setSelectedUserId(member.user.id)}
                    className={cn(
                      'flex items-center gap-3 rounded-xl border-2 px-3 py-2.5 transition-colors text-left',
                      isSelected
                        ? 'border-primary bg-primary/5'
                        : 'border-border hover:bg-muted/40',
                    )}
                  >
                    <Avatar className="size-9 border-2 shrink-0" style={{ borderColor: isSelected ? member.user.accentColor : 'transparent' }}>
                      {member.user.avatarUrl && (
                        <AvatarImage src={member.user.avatarUrl} alt={name} />
                      )}
                      <AvatarFallback
                        className="text-xs font-semibold"
                        style={{
                          backgroundColor: `${member.user.accentColor}22`,
                          color: member.user.accentColor,
                        }}
                      >
                        {inits}
                      </AvatarFallback>
                    </Avatar>
                    <span className="text-sm font-medium">{name}</span>
                  </button>
                )
              })}
            </div>
          )}
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
          <Button loading={busy} onClick={handleSave}>Save</Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}

// ─── Rename file dialog ───────────────────────────────────────────────────────

function RenameFileDialog({
  file, onClose, onSaved,
}: { file: GqlFile; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(file.name)
  const [busy, setBusy] = useState(false)
  const [, renameFile] = useMutation(RENAME_FILE_MUTATION)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || trimmed === file.name) return
    setBusy(true)
    try {
      const result = await renameFile({ id: file.id, name: trimmed })
      if (result.error) {
        toastManager.add({ title: result.error.graphQLErrors[0]?.message ?? 'Failed to rename' })
      } else {
        toastManager.add({ title: 'File renamed' })
        onSaved()
        onClose()
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogPopup className="w-full max-w-sm">
        <Form onSubmit={handleSubmit} className="contents">
          <DialogHeader>
            <DialogTitle>Rename file</DialogTitle>
            <DialogDescription className="sr-only">Enter a new name</DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <Field>
              <FieldLabel>Name</FieldLabel>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="File name"
                autoFocus
              />
            </Field>
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
            <Button
              type="submit"
              loading={busy}
              disabled={!name.trim() || name.trim() === file.name}
            >
              Rename
            </Button>
          </DialogFooter>
        </Form>
      </DialogPopup>
    </Dialog>
  )
}

// ─── Move file dialog ─────────────────────────────────────────────────────────

function MoveFileDialog({
  file, familyId, onClose, onSaved,
}: { file: GqlFile; familyId: string; onClose: () => void; onSaved: () => void }) {
  const [targetFolderId, setTargetFolderId] = useState<string | null>(file.folder?.id ?? null)
  const [busy, setBusy] = useState(false)
  const [{ data: rootData, fetching }] = useQuery({
    query: FOLDER_QUERY,
    variables: { familyId, id: null },
  })
  const [, moveFile] = useMutation(MOVE_FILE_MUTATION)

  const children: GqlFolderChild[] = rootData?.folder?.children ?? []
  const options: Array<{ id: string | null; name: string }> = [
    { id: null, name: 'Root (no folder)' },
    ...children.map((c) => ({ id: c.id, name: c.name })),
  ]

  async function handleSave() {
    setBusy(true)
    try {
      const result = await moveFile({ id: file.id, folderId: targetFolderId })
      if (result.error) {
        toastManager.add({ title: result.error.graphQLErrors[0]?.message ?? 'Failed to move file' })
      } else {
        toastManager.add({ title: 'File moved' })
        onSaved()
        onClose()
      }
    } finally {
      setBusy(false)
    }
  }

  const currentFolderId = file.folder?.id ?? null
  const isSameLocation = targetFolderId === currentFolderId

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogPopup className="w-full max-w-sm">
        <DialogHeader>
          <DialogTitle>Move file</DialogTitle>
          <DialogDescription>Choose a destination folder.</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {fetching ? (
            <div className="flex flex-col gap-2">
              {[1, 2, 3].map((i) => <Skeleton key={i} className="h-10 rounded-xl" />)}
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {options.map((opt) => {
                const isSelected = targetFolderId === opt.id
                const isCurrent = opt.id === currentFolderId
                return (
                  <button
                    key={opt.id ?? '__root__'}
                    type="button"
                    onClick={() => setTargetFolderId(opt.id)}
                    className={cn(
                      'flex items-center gap-3 rounded-xl border-2 px-3 py-2.5 transition-colors text-left',
                      isSelected
                        ? 'border-primary bg-primary/5'
                        : 'border-border hover:bg-muted/40',
                    )}
                  >
                    <FolderIcon className="size-4 text-muted-foreground shrink-0" />
                    <span className="text-sm font-medium flex-1">{opt.name}</span>
                    {isCurrent && (
                      <Badge variant="secondary" className="text-xs shrink-0">current</Badge>
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
          <Button loading={busy} onClick={handleSave} disabled={isSameLocation}>
            Move here
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}

// ─── Create folder dialog ─────────────────────────────────────────────────────

function CreateFolderDialog({
  familyId, parentId, onClose, onCreated,
}: { familyId: string; parentId: string | null; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [, createFolder] = useMutation(CREATE_FOLDER_MUTATION)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    setBusy(true)
    try {
      const result = await createFolder({ familyId, name: trimmed, parentId })
      if (result.error) {
        toastManager.add({ title: result.error.graphQLErrors[0]?.message ?? 'Failed to create folder' })
      } else {
        toastManager.add({ title: `Folder "${trimmed}" created` })
        onCreated()
        onClose()
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogPopup className="w-full max-w-sm">
        <Form onSubmit={handleSubmit} className="contents">
          <DialogHeader>
            <DialogTitle>New folder</DialogTitle>
            <DialogDescription className="sr-only">Enter a name for the new folder</DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <Field>
              <FieldLabel>Folder name</FieldLabel>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Folder name"
                autoFocus
              />
            </Field>
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
            <Button type="submit" loading={busy} disabled={!name.trim()}>Create</Button>
          </DialogFooter>
        </Form>
      </DialogPopup>
    </Dialog>
  )
}

// ─── File three-dot menu ──────────────────────────────────────────────────────

// ─── Share link dialog ────────────────────────────────────────────────────────

const EXPIRY_OPTIONS = [
  { label: 'No expiry', value: null },
  { label: '24 hours', value: 24 },
  { label: '7 days', value: 24 * 7 },
  { label: '30 days', value: 24 * 30 },
]

function ShareLinkDialog({ file, onClose, onRefetch }: { file: GqlFile; onClose: () => void; onRefetch: () => void }) {
  const [, createLink] = useMutation(CREATE_FILE_LINK_MUTATION)
  const [, deleteLink] = useMutation(DELETE_FILE_LINK_MUTATION)
  const [expiresIn, setExpiresIn] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)

  const baseUrl = window.location.origin
  const links: GqlFileLink[] = file.links ?? []

  async function handleCreate() {
    setBusy(true)
    try {
      const result = await createLink({ fileId: file.id, expiresIn })
      if (result.error) {
        toastManager.add({ title: result.error.graphQLErrors[0]?.message ?? 'Failed to create link' })
      } else {
        onRefetch()
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(id: string) {
    const result = await deleteLink({ id })
    if (result.error) {
      toastManager.add({ title: 'Failed to revoke link' })
    } else {
      onRefetch()
    }
  }

  function copyLink(url: string) {
    const full = `${baseUrl}${url}`
    navigator.clipboard.writeText(full).then(() => {
      setCopied(url)
      setTimeout(() => setCopied(null), 2000)
    })
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogPopup className="w-full max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LinkIcon className="size-4" />
            Share link
          </DialogTitle>
          <DialogDescription>
            Links are members-only — anyone in the family can access them.
          </DialogDescription>
        </DialogHeader>
        <DialogPanel className="flex flex-col gap-4">
          {/* Existing links */}
          {links.length > 0 && (
            <div className="flex flex-col gap-2">
              {links.map((link) => {
                const full = `${baseUrl}${link.url}`
                const isCopied = copied === link.url
                return (
                  <div key={link.id} className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2">
                    <span className="flex-1 truncate font-mono text-xs text-muted-foreground">{full}</span>
                    {link.expiresAt && (
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        {formatExpiry(link.expiresAt) ?? ''}
                      </span>
                    )}
                    <Button
                      type="button" variant="ghost" size="icon-sm"
                      onClick={() => copyLink(link.url)}
                      title="Copy link"
                    >
                      {isCopied ? <CheckIcon className="size-3.5 text-green-500" /> : <CopyIcon className="size-3.5" />}
                    </Button>
                    <Button
                      type="button" variant="ghost" size="icon-sm"
                      onClick={() => handleDelete(link.id)}
                      title="Revoke link"
                    >
                      <Trash2Icon className="size-3.5 text-destructive" />
                    </Button>
                  </div>
                )
              })}
            </div>
          )}

          {/* Create new link */}
          <div className="flex items-center gap-2">
            <select
              value={expiresIn ?? ''}
              onChange={(e) => setExpiresIn(e.target.value === '' ? null : Number(e.target.value))}
              className="flex-1 rounded-md border bg-background px-2 py-1.5 text-sm focus:outline-none"
            >
              {EXPIRY_OPTIONS.map((o) => (
                <option key={o.label} value={o.value ?? ''}>{o.label}</option>
              ))}
            </select>
            <Button type="button" loading={busy} onClick={handleCreate} className="shrink-0">
              <LinkIcon className="size-4" />
              Create link
            </Button>
          </div>
          {links.length === 0 && (
            <p className="text-xs text-muted-foreground">No active links yet.</p>
          )}
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="ghost" />}>Close</DialogClose>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}

// ─── File three-dot menu ──────────────────────────────────────────────────────

interface FileMenuActions {
  onDownload: () => void
  onRename: () => void
  onMove: () => void
  onSetPassword: () => void
  onSetRestriction: () => void
  onShareLink: () => void
  onTrash: () => void
}

function FileMenu({ file, actions }: { file: GqlFile; actions: FileMenuActions }) {
  return (
    <Menu>
      <MenuTrigger render={<Button type="button" variant="ghost" size="icon-sm" />}>
        <MoreHorizontalIcon className="size-4" />
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuItem onClick={actions.onDownload}>
          <DownloadIcon className="size-4" />
          Download
        </MenuItem>
        <MenuItem onClick={actions.onRename}>
          <PencilIcon className="size-4" />
          Rename
        </MenuItem>
        <MenuItem onClick={actions.onMove}>
          <MoveIcon className="size-4" />
          Move to folder
        </MenuItem>
        <MenuSeparator />
        <MenuItem onClick={actions.onSetPassword}>
          <LockIcon className="size-4" />
          {file.hasPassword ? 'Change password' : 'Set password'}
        </MenuItem>
        <MenuItem onClick={actions.onSetRestriction}>
          <ShieldIcon className="size-4" />
          {file.restrictedToMember ? 'Change restriction' : 'Restrict to member'}
        </MenuItem>
        <MenuItem onClick={actions.onShareLink}>
          <LinkIcon className="size-4" />
          Share link
        </MenuItem>
        <MenuSeparator />
        <MenuItem variant="destructive" onClick={actions.onTrash}>
          <Trash2Icon className="size-4" />
          Move to trash
        </MenuItem>
      </MenuPopup>
    </Menu>
  )
}

// ─── File card (grid) ─────────────────────────────────────────────────────────

function FileCard({
  file, onDownload, onRename, onMove, onSetPassword, onSetRestriction, onShareLink, onTrash,
}: {
  file: GqlFile
  onDownload: (f: GqlFile) => void
  onRename: (f: GqlFile) => void
  onMove: (f: GqlFile) => void
  onSetPassword: (f: GqlFile) => void
  onSetRestriction: (f: GqlFile) => void
  onShareLink: (f: GqlFile) => void
  onTrash: (id: string) => void
}) {
  const Icon = fileIcon(file.mimeType)
  const effectiveExpiry = resolveExpiresAt(file)
  const expiry = formatExpiry(effectiveExpiry)
  const near = isNearExpiry(effectiveExpiry)
  const isAutoExpiry = !file.expiresAt

  return (
    <div
      role="button"
      tabIndex={0}
      className="group relative flex flex-col gap-2 rounded-xl border bg-card p-3 cursor-pointer hover:bg-muted/30 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => onDownload(file)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onDownload(file) }}
    >
      {/* Icon */}
      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted">
        <Icon className="size-5 text-muted-foreground" />
      </div>

      {/* Name + size */}
      <div className="min-w-0">
        <p className="text-sm font-medium truncate leading-tight">{file.name}</p>
        <p className="text-xs text-muted-foreground mt-0.5">{formatSize(file.size)}</p>
      </div>

      {/* Badges row */}
      <div className="flex items-center gap-1 flex-wrap min-h-[20px]">
        {expiry && (
          <Badge
            variant="outline"
            title={isAutoExpiry ? 'Auto-expiry based on file size' : undefined}
            className={cn(
              'text-[10px] px-1.5 py-0 h-5',
              near
                ? 'border-orange-400 text-orange-600 dark:text-orange-400'
                : isAutoExpiry ? 'text-muted-foreground/60 border-dashed' : 'text-muted-foreground',
            )}
          >
            {expiry}
          </Badge>
        )}
        {file.hasPassword && (
          <span title="Password protected" className="inline-flex shrink-0">
            <LockIcon className="size-3 text-muted-foreground" />
          </span>
        )}
        {file.restrictedToMember && (
          <span title={`Restricted to ${file.restrictedToMember.displayName}`} className="inline-flex shrink-0">
            <EyeOffIcon className="size-3 text-muted-foreground" />
          </span>
        )}
      </div>

      {/* Three-dot menu */}
      <div
        className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <FileMenu
          file={file}
          actions={{
            onDownload: () => onDownload(file),
            onRename: () => onRename(file),
            onMove: () => onMove(file),
            onSetPassword: () => onSetPassword(file),
            onSetRestriction: () => onSetRestriction(file),
            onShareLink: () => onShareLink(file),
            onTrash: () => onTrash(file.id),
          }}
        />
      </div>
    </div>
  )
}

// ─── File row (list) ──────────────────────────────────────────────────────────

function FileRow({
  file, onDownload, onRename, onMove, onSetPassword, onSetRestriction, onShareLink, onTrash,
}: {
  file: GqlFile
  onDownload: (f: GqlFile) => void
  onRename: (f: GqlFile) => void
  onMove: (f: GqlFile) => void
  onSetPassword: (f: GqlFile) => void
  onSetRestriction: (f: GqlFile) => void
  onShareLink: (f: GqlFile) => void
  onTrash: (id: string) => void
}) {
  const Icon = fileIcon(file.mimeType)
  const effectiveExpiry = resolveExpiresAt(file)
  const expiry = formatExpiry(effectiveExpiry)
  const near = isNearExpiry(effectiveExpiry)
  const isAutoExpiry = !file.expiresAt

  return (
    <div
      role="button"
      tabIndex={0}
      className="group flex items-center gap-3 px-3 py-2.5 hover:bg-muted/30 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      onClick={() => onDownload(file)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onDownload(file) }}
    >
      <Icon className="size-4 text-muted-foreground shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <p className="text-sm font-medium truncate">{file.name}</p>
          {file.hasPassword && (
            <LockIcon className="size-3 text-muted-foreground shrink-0" />
          )}
          {file.restrictedToMember && (
            <EyeOffIcon className="size-3 text-muted-foreground shrink-0" />
          )}
        </div>
        <p className="text-xs text-muted-foreground">{formatSize(file.size)}</p>
      </div>
      {/* Uploader (hidden on mobile) */}
      <div className="hidden sm:flex items-center gap-1.5 shrink-0">
        <Avatar className="size-5">
          {file.uploadedBy.avatarUrl && (
            <AvatarImage src={file.uploadedBy.avatarUrl} alt={file.uploadedBy.displayName} />
          )}
          <AvatarFallback className="text-[8px]">
            {getInitials(file.uploadedBy.displayName)}
          </AvatarFallback>
        </Avatar>
        <span className="text-xs text-muted-foreground">{file.uploadedBy.displayName}</span>
      </div>
      {/* Expiry (hidden on mobile) */}
      {expiry && (
        <Badge
          variant="outline"
          title={isAutoExpiry ? 'Auto-expiry based on file size' : undefined}
          className={cn(
            'text-xs hidden sm:flex shrink-0',
            near
              ? 'border-orange-400 text-orange-600 dark:text-orange-400'
              : isAutoExpiry ? 'text-muted-foreground/60 border-dashed' : 'text-muted-foreground',
          )}
        >
          {expiry}
        </Badge>
      )}
      {/* Three-dot menu */}
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <FileMenu
          file={file}
          actions={{
            onDownload: () => onDownload(file),
            onRename: () => onRename(file),
            onMove: () => onMove(file),
            onSetPassword: () => onSetPassword(file),
            onSetRestriction: () => onSetRestriction(file),
            onShareLink: () => onShareLink(file),
            onTrash: () => onTrash(file.id),
          }}
        />
      </div>
    </div>
  )
}

// ─── Folder card (grid) ───────────────────────────────────────────────────────

function FolderCard({
  folder, onOpen, onDelete,
}: { folder: GqlFolderChild; onOpen: (f: GqlFolderChild) => void; onDelete: (id: string) => void }) {
  return (
    <div
      role="button"
      tabIndex={0}
      className="group relative flex flex-col gap-2 rounded-xl border bg-card p-3 cursor-pointer hover:bg-muted/30 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => onOpen(folder)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onOpen(folder) }}
    >
      <FolderIcon className="size-8 text-muted-foreground" />
      <div className="min-w-0">
        <p className="text-sm font-medium truncate">{folder.name}</p>
      </div>
      {/* Three-dot menu */}
      <div
        className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <Menu>
          <MenuTrigger render={<Button type="button" variant="ghost" size="icon-sm" />}>
            <MoreHorizontalIcon className="size-4" />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem
              variant="destructive"
              onClick={() => {
                if (confirm(`Delete folder "${folder.name}" and all its contents?`)) {
                  onDelete(folder.id)
                }
              }}
            >
              <Trash2Icon className="size-4" />
              Delete folder
            </MenuItem>
          </MenuPopup>
        </Menu>
      </div>
    </div>
  )
}

// ─── Folder row (list) ────────────────────────────────────────────────────────

function FolderRow({
  folder, onOpen, onDelete,
}: { folder: GqlFolderChild; onOpen: (f: GqlFolderChild) => void; onDelete: (id: string) => void }) {
  return (
    <div
      role="button"
      tabIndex={0}
      className="group flex items-center gap-3 px-3 py-2.5 hover:bg-muted/30 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      onClick={() => onOpen(folder)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onOpen(folder) }}
    >
      <FolderIcon className="size-4 text-muted-foreground shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium truncate">{folder.name}</p>
        <p className="text-xs text-muted-foreground">Folder</p>
      </div>
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <Menu>
          <MenuTrigger render={<Button type="button" variant="ghost" size="icon-sm" />}>
            <MoreHorizontalIcon className="size-4" />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem
              variant="destructive"
              onClick={() => {
                if (confirm(`Delete folder "${folder.name}" and all its contents?`)) {
                  onDelete(folder.id)
                }
              }}
            >
              <Trash2Icon className="size-4" />
              Delete folder
            </MenuItem>
          </MenuPopup>
        </Menu>
      </div>
    </div>
  )
}

// ─── Trash view ───────────────────────────────────────────────────────────────

function TrashView({ familyId, onBack }: { familyId: string; onBack: () => void }) {
  const [{ data, fetching }, refetch] = useQuery({
    query: TRASHED_FILES_QUERY,
    variables: { familyId },
  })
  const files: GqlFile[] = data?.trashedFiles ?? []
  const [, restoreFile] = useMutation(RESTORE_FILE_MUTATION)
  const [, permanentDelete] = useMutation(PERMANENT_DELETE_FILE_MUTATION)

  async function handleRestore(id: string) {
    const result = await restoreFile({ id })
    if (result.error) {
      toastManager.add({ title: 'Failed to restore file' })
    } else {
      toastManager.add({ title: 'File restored' })
      refetch({ requestPolicy: 'network-only' })
    }
  }

  async function handlePermanentDelete(id: string, name: string) {
    if (!confirm(`Permanently delete "${name}"? This cannot be undone.`)) return
    const result = await permanentDelete({ id })
    if (result.error) {
      toastManager.add({ title: 'Failed to delete file' })
    } else {
      toastManager.add({ title: 'File permanently deleted' })
      refetch({ requestPolicy: 'network-only' })
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button type="button" variant="ghost" size="icon-sm" onClick={onBack}>
          <ArrowLeftIcon className="size-4" />
        </Button>
        <h2 className="font-semibold text-base flex items-center gap-2">
          <Trash2Icon className="size-4 text-muted-foreground" />
          Trash
        </h2>
      </div>

      {fetching ? (
        <div className="flex flex-col gap-2">
          {[1, 2, 3].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}
        </div>
      ) : files.length === 0 ? (
        <Empty className="py-16">
          <Trash2Icon className="size-10 text-muted-foreground/30" />
          <EmptyDescription>Trash is empty</EmptyDescription>
        </Empty>
      ) : (
        <div className="flex flex-col gap-2">
          {files.map((file) => {
            const Icon = fileIcon(file.mimeType)
            const expiry = formatExpiry(file.expiresAt)
            const near = isNearExpiry(file.expiresAt)
            return (
              <div
                key={file.id}
                className="flex items-center gap-3 rounded-xl border bg-card px-3 py-3"
              >
                <Icon className="size-5 text-muted-foreground shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{file.name}</p>
                  <div className="flex items-center gap-2 flex-wrap mt-0.5">
                    <span className="text-xs text-muted-foreground">{formatSize(file.size)}</span>
                    {file.deletedAt && (
                      <span className="text-xs text-muted-foreground">
                        {formatTrashAge(file.deletedAt)}
                      </span>
                    )}
                    {expiry && (
                      <Badge
                        variant="outline"
                        className={cn(
                          'text-xs',
                          near
                            ? 'border-orange-400 text-orange-600 dark:text-orange-400'
                            : 'text-muted-foreground',
                        )}
                      >
                        {expiry}
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleRestore(file.id)}
                  >
                    <RotateCcwIcon className="size-3.5" />
                    Restore
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="text-destructive hover:text-destructive"
                    onClick={() => handlePermanentDelete(file.id, file.name)}
                  >
                    <Trash2Icon className="size-3.5" />
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export function FilesPage() {
  const { user } = useAuth()
  const membership = (user as { memberships?: Array<{ family: { id: string }; role: string }> })
    ?.memberships?.[0]
  const familyId: string = membership?.family?.id ?? ''

  const [searchParams, setSearchParams] = useSearchParams()
  const folderId = searchParams.get('folder')

  const [viewMode, setViewMode] = useState<ViewMode>('grid')
  const [showTrash, setShowTrash] = useState(false)

  // Breadcrumb navigation stack
  const [navStack, setNavStack] = useState<NavItem[]>([{ id: null, name: 'Files' }])

  // Upload state
  const [uploadingCount, setUploadingCount] = useState(0)
  const [isDragging, setIsDragging] = useState(false)
  const dragCounterRef = useRef(0)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Dialog states
  const [createFolderOpen, setCreateFolderOpen] = useState(false)
  const [downloadPasswordFile, setDownloadPasswordFile] = useState<GqlFile | null>(null)
  const [editPasswordFile, setEditPasswordFile] = useState<GqlFile | null>(null)
  const [restrictionFile, setRestrictionFile] = useState<GqlFile | null>(null)
  const [renameFileItem, setRenameFileItem] = useState<GqlFile | null>(null)
  const [moveFileItem, setMoveFileItem] = useState<GqlFile | null>(null)
  const [shareLinkFile, setShareLinkFile] = useState<GqlFile | null>(null)

  // GQL
  const [{ data: folderData, fetching: folderFetching }, refetchFolder] = useQuery({
    query: FOLDER_QUERY,
    variables: { familyId, id: folderId },
    pause: !familyId,
  })
  const [, requestUpload] = useMutation(REQUEST_UPLOAD_MUTATION)
  const [, trashFile] = useMutation(TRASH_FILE_MUTATION)
  const [, deleteFolder] = useMutation(DELETE_FOLDER_MUTATION)

  const folder = folderData?.folder as {
    id: string; name: string; createdAt: string
    parent: { id: string; name: string } | null
    children: GqlFolderChild[]
    files: GqlFile[]
  } | null

  const subfolders: GqlFolderChild[] = folder?.children ?? []
  const files: GqlFile[] = folder?.files ?? []

  const doRefetch = useCallback(
    () => refetchFolder({ requestPolicy: 'network-only' }),
    [refetchFolder],
  )

  // Sync nav stack when folder data arrives for a URL-loaded folder
  // (handles direct navigation to ?folder=id without going through in-app nav)
  useEffect(() => {
    if (!folderId || !folder) return
    setNavStack((prev) => {
      if (prev.some((n) => n.id === folderId)) return prev
      // Build best-effort path from folder parent info
      const newStack: NavItem[] = [{ id: null, name: 'Files' }]
      if (folder.parent) {
        newStack.push({ id: folder.parent.id, name: folder.parent.name })
      }
      newStack.push({ id: folderId, name: folder.name })
      return newStack
    })
  }, [folderId, folder?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Navigation ────────────────────────────────────────────────────────────

  function navigateToFolder(id: string, name: string) {
    setNavStack((prev) => [...prev, { id, name }])
    setSearchParams({ folder: id })
  }

  function navigateToBreadcrumb(index: number) {
    const item = navStack[index]
    if (!item) return
    setNavStack((prev) => prev.slice(0, index + 1))
    if (item.id) {
      setSearchParams({ folder: item.id })
    } else {
      setSearchParams({})
    }
  }

  // ─── Upload ─────────────────────────────────────────────────────────────────

  async function uploadFiles(selectedFiles: File[]) {
    setUploadingCount((c) => c + selectedFiles.length)
    let successCount = 0

    for (const file of selectedFiles) {
      const mimeType = file.type || 'application/octet-stream'
      const result = await requestUpload({
        familyId,
        name: file.name,
        mimeType,
        size: file.size,
        folderId: folderId ?? undefined,
      })

      if (result.error) {
        toastManager.add({
          title: `Failed to upload "${file.name}"`,
          description: result.error.graphQLErrors[0]?.message,
        })
      } else {
        const uploadUrl = result.data?.requestUpload?.uploadUrl as string | undefined
        if (uploadUrl) {
          try {
            const token = getAccessToken()
            const res = await fetch(uploadUrl, {
              method: 'PUT',
              body: file,
              headers: {
                'Content-Type': mimeType,
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
              },
              credentials: 'include',
            })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            toastManager.add({ title: `"${file.name}" uploaded` })
            successCount++
          } catch (err) {
            toastManager.add({
              title: `Upload failed for "${file.name}"`,
              description: err instanceof Error ? err.message : undefined,
            })
          }
        }
      }

      setUploadingCount((c) => c - 1)
    }

    if (successCount > 0) doRefetch()
  }

  // ─── Drag and drop ──────────────────────────────────────────────────────────

  function handleDragEnter(e: React.DragEvent) {
    e.preventDefault()
    dragCounterRef.current++
    if (e.dataTransfer.types.includes('Files')) {
      setIsDragging(true)
    }
  }

  function handleDragLeave(e: React.DragEvent) {
    e.preventDefault()
    dragCounterRef.current--
    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0
      setIsDragging(false)
    }
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault()
  }

  async function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    dragCounterRef.current = 0
    setIsDragging(false)
    const dropped = Array.from(e.dataTransfer.files)
    if (dropped.length > 0) {
      await uploadFiles(dropped)
    }
  }

  // ─── File actions ────────────────────────────────────────────────────────────

  function handleDownload(file: GqlFile) {
    if (file.hasPassword) {
      setDownloadPasswordFile(file)
      return
    }
    // downloadUrl is already an in-app route; the browser session cookie handles auth
    const a = document.createElement('a')
    a.href = file.downloadUrl
    a.download = file.name
    a.click()
  }

  async function handleTrash(id: string) {
    const result = await trashFile({ id })
    if (result.error) {
      toastManager.add({ title: result.error.graphQLErrors[0]?.message ?? 'Failed to trash file' })
    } else {
      toastManager.add({ title: 'File moved to trash' })
      doRefetch()
    }
  }

  function handleShareLink(file: GqlFile) {
    setShareLinkFile(file)
  }

  async function handleDeleteFolder(id: string) {
    const result = await deleteFolder({ id })
    if (result.error) {
      toastManager.add({ title: result.error.graphQLErrors[0]?.message ?? 'Failed to delete folder' })
    } else {
      toastManager.add({ title: 'Folder deleted' })
      doRefetch()
    }
  }

  if (!familyId) return null

  // ─── Trash view ──────────────────────────────────────────────────────────────

  if (showTrash) {
    return <TrashView familyId={familyId} onBack={() => setShowTrash(false)} />
  }

  // ─── Main browser ────────────────────────────────────────────────────────────

  const isEmpty = !folderFetching && subfolders.length === 0 && files.length === 0

  return (
    <div
      className="relative flex flex-col gap-4 h-full"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {/* Drag-over overlay */}
      {isDragging && (
        <div className="pointer-events-none absolute inset-0 z-50 rounded-xl border-2 border-dashed border-primary bg-primary/5 flex items-center justify-center">
          <div className="flex flex-col items-center gap-2 text-primary">
            <UploadIcon className="size-10" />
            <p className="text-lg font-semibold">Drop files to upload</p>
          </div>
        </div>
      )}

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="*/*"
        className="hidden"
        onChange={(e) => {
          const selected = Array.from(e.target.files ?? [])
          if (selected.length > 0) uploadFiles(selected)
          e.target.value = ''
        }}
      />

      {/* Header row */}
      <div className="flex items-center gap-3 flex-wrap">
        {/* Breadcrumb */}
        <Breadcrumb className="flex-1 min-w-0">
          <BreadcrumbList>
            {navStack.map((item, index) => {
              const isLast = index === navStack.length - 1
              return (
                <BreadcrumbItem key={index}>
                  {isLast ? (
                    <BreadcrumbPage>{item.name}</BreadcrumbPage>
                  ) : (
                    <>
                      <BreadcrumbLink
                        onClick={(e) => { e.preventDefault(); navigateToBreadcrumb(index) }}
                        className="cursor-pointer"
                      >
                        {item.name}
                      </BreadcrumbLink>
                      <BreadcrumbSeparator />
                    </>
                  )}
                </BreadcrumbItem>
              )
            })}
          </BreadcrumbList>
        </Breadcrumb>

        {/* Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {/* View toggle */}
          <div className="flex rounded-lg border overflow-hidden">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={cn(
                'px-2 py-1.5 transition-colors',
                viewMode === 'grid'
                  ? 'bg-muted text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
              title="Grid view"
            >
              <LayoutGridIcon className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={cn(
                'px-2 py-1.5 transition-colors',
                viewMode === 'list'
                  ? 'bg-muted text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
              title="List view"
            >
              <ListIcon className="size-4" />
            </button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
          >
            <UploadIcon className="size-4" />
            Upload
          </Button>

          <Button type="button" size="sm" onClick={() => setCreateFolderOpen(true)}>
            <FolderPlusIcon className="size-4" />
            New folder
          </Button>
        </div>
      </div>

      {/* Upload progress banner */}
      {uploadingCount > 0 && (
        <div className="flex items-center gap-3 rounded-xl bg-muted px-4 py-2.5 text-sm">
          <div className="size-4 border-2 border-current border-t-transparent rounded-full animate-spin shrink-0" />
          Uploading {uploadingCount} file{uploadingCount !== 1 ? 's' : ''}…
        </div>
      )}

      {/* Content */}
      {folderFetching ? (
        <div
          className={cn(
            viewMode === 'grid'
              ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3'
              : 'flex flex-col gap-1',
          )}
        >
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton
              key={i}
              className={viewMode === 'grid' ? 'h-32 rounded-xl' : 'h-12 rounded-xl'}
            />
          ))}
        </div>
      ) : isEmpty ? (
        <Empty className="py-20">
          <FolderIcon className="size-12 text-muted-foreground/30" />
          <EmptyDescription>
            This folder is empty. Upload files or drag and drop them here.
          </EmptyDescription>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
          >
            <UploadIcon className="size-4" />
            Upload files
          </Button>
        </Empty>
      ) : viewMode === 'grid' ? (
        <div className="flex flex-col gap-4">
          {subfolders.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                Folders
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {subfolders.map((f) => (
                  <FolderCard
                    key={f.id}
                    folder={f}
                    onOpen={(fld) => navigateToFolder(fld.id, fld.name)}
                    onDelete={handleDeleteFolder}
                  />
                ))}
              </div>
            </div>
          )}
          {files.length > 0 && (
            <div>
              {subfolders.length > 0 && (
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                  Files
                </p>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {files.map((f) => (
                  <FileCard
                    key={f.id}
                    file={f}
                    onDownload={handleDownload}
                    onTrash={handleTrash}
                    onSetPassword={setEditPasswordFile}
                    onSetRestriction={setRestrictionFile}
                    onRename={setRenameFileItem}
                    onMove={setMoveFileItem}
                    onShareLink={handleShareLink}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* List view */
        <div className="rounded-xl border overflow-hidden">
          {/* List header */}
          <div className="flex items-center gap-3 px-3 py-2 bg-muted/50 text-xs font-semibold uppercase tracking-wider text-muted-foreground border-b">
            <span className="flex-1">Name</span>
            <span className="hidden sm:block w-36">Uploaded by</span>
            <span className="hidden sm:block w-28">Expiry</span>
            <span className="w-8" />
          </div>
          {subfolders.map((f) => (
            <FolderRow
              key={f.id}
              folder={f}
              onOpen={(fld) => navigateToFolder(fld.id, fld.name)}
              onDelete={handleDeleteFolder}
            />
          ))}
          {files.map((f) => (
            <FileRow
              key={f.id}
              file={f}
              onDownload={handleDownload}
              onTrash={handleTrash}
              onSetPassword={setEditPasswordFile}
              onSetRestriction={setRestrictionFile}
              onRename={setRenameFileItem}
              onMove={setMoveFileItem}
              onShareLink={handleShareLink}
            />
          ))}
        </div>
      )}

      {/* Trash link at bottom */}
      <div className="mt-auto pt-4 border-t">
        <button
          type="button"
          onClick={() => setShowTrash(true)}
          className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <Trash2Icon className="size-4" />
          View trash
        </button>
      </div>

      {/* ─── Dialogs ─────────────────────────────────────────────────────────── */}

      {createFolderOpen && (
        <CreateFolderDialog
          familyId={familyId}
          parentId={folderId}
          onClose={() => setCreateFolderOpen(false)}
          onCreated={doRefetch}
        />
      )}

      {downloadPasswordFile && (
        <PasswordDialog
          file={downloadPasswordFile}
          onClose={() => setDownloadPasswordFile(null)}
          onSuccess={(url) => {
            const a = document.createElement('a')
            a.href = url
            a.download = downloadPasswordFile.name
            a.click()
            setDownloadPasswordFile(null)
          }}
        />
      )}

      {editPasswordFile && (
        <SetPasswordDialog
          file={editPasswordFile}
          onClose={() => setEditPasswordFile(null)}
          onSaved={() => { doRefetch(); setEditPasswordFile(null) }}
        />
      )}

      {restrictionFile && (
        <MemberRestrictionDialog
          file={restrictionFile}
          familyId={familyId}
          onClose={() => setRestrictionFile(null)}
          onSaved={() => { doRefetch(); setRestrictionFile(null) }}
        />
      )}

      {renameFileItem && (
        <RenameFileDialog
          file={renameFileItem}
          onClose={() => setRenameFileItem(null)}
          onSaved={() => { doRefetch(); setRenameFileItem(null) }}
        />
      )}

      {moveFileItem && (
        <MoveFileDialog
          file={moveFileItem}
          familyId={familyId}
          onClose={() => setMoveFileItem(null)}
          onSaved={() => { doRefetch(); setMoveFileItem(null) }}
        />
      )}

      {shareLinkFile && (
        <ShareLinkDialog
          file={shareLinkFile}
          onClose={() => setShareLinkFile(null)}
          onRefetch={doRefetch}
        />
      )}
    </div>
  )
}
