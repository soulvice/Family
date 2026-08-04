import { useCallback, useRef, useState } from 'react'
import { useQuery, useMutation } from 'urql'
import { CameraIcon, PlusIcon, KeyRoundIcon, LockIcon, PencilIcon, Trash2Icon, ShieldCheckIcon } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from '@/components/ui/card'
import { Dialog, DialogClose, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Form } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/contexts/auth-context'
import {
  FAMILY_MEMBERS_QUERY,
  CREATE_FAMILY_MEMBER_MUTATION,
  ADMIN_UPDATE_USER_MUTATION,
  UPDATE_MEMBER_ALIAS_MUTATION,
  ADMIN_RESET_PASSWORD_MUTATION,
  ADMIN_RESET_PIN_MUTATION,
  REMOVE_MEMBER_MUTATION,
  REQUEST_AVATAR_UPLOAD_MUTATION,
  ADMIN_REQUEST_AVATAR_UPLOAD_MUTATION,
  type GqlFamilyMemberWithUser,
} from '@/lib/gql'
import { cn } from '@/lib/utils'

const ROLE_LABELS: Record<string, string> = {
  OWNER: 'Owner',
  PARENT: 'Parent',
  GUARDIAN: 'Guardian',
  CHILD: 'Child',
}

const ACCENT_PRESETS = [
  '#6366f1', '#8b5cf6', '#ec4899', '#f43f5e',
  '#f97316', '#eab308', '#22c55e', '#14b8a6',
  '#3b82f6', '#06b6d4',
]

function initials(name: string) {
  return name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
}

function AccentPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {ACCENT_PRESETS.map((color) => (
        <button
          key={color}
          type="button"
          onClick={() => onChange(color)}
          className={cn(
            'size-6 rounded-full transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            value === color && 'ring-2 ring-offset-2 ring-ring scale-110',
          )}
          style={{ backgroundColor: color }}
          aria-label={color}
        />
      ))}
    </div>
  )
}

// ─── Add member dialog ────────────────────────────────────────────────────────

function AddMemberDialog({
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
  const [, createMember] = useMutation(CREATE_FAMILY_MEMBER_MUTATION)
  const [accentColor, setAccentColor] = useState('#6366f1')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    const data = new FormData(e.currentTarget)
    const pin = String(data.get('pin') ?? '')
    const confirm = String(data.get('pinConfirm') ?? '')
    if (!/^\d{4,6}$/.test(pin)) { setError('PIN must be 4–6 digits'); return }
    if (pin !== confirm) { setError('PINs do not match'); return }

    setLoading(true)
    const result = await createMember({
      familyId,
      displayName: String(data.get('displayName') ?? ''),
      email: String(data.get('email') ?? '') || null,
      pin,
      role: String(data.get('role') ?? 'CHILD'),
      accentColor,
    })
    setLoading(false)

    if (result.error) {
      setError(result.error.graphQLErrors[0]?.message ?? 'Failed to add member')
    } else {
      onAdded()
      onClose()
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPopup bottomStickOnMobile={false}>
        <DialogHeader>
          <DialogTitle>Add family member</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <Form className="flex flex-col gap-4" onSubmit={handleSubmit}>
            <Field>
              <FieldLabel>Name</FieldLabel>
              <Input name="displayName" placeholder="Alex Smith" required />
            </Field>
            <Field>
              <FieldLabel>Email <span className="text-muted-foreground font-normal">(optional)</span></FieldLabel>
              <Input name="email" type="email" placeholder="alex@example.com" />
            </Field>
            <Field>
              <FieldLabel>Role</FieldLabel>
              <select
                name="role"
                defaultValue="CHILD"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-ring focus:ring-[3px] focus:ring-ring/24 dark:bg-input/32"
              >
                <option value="PARENT">Parent</option>
                <option value="GUARDIAN">Guardian</option>
                <option value="CHILD">Child</option>
              </select>
            </Field>
            <Field>
              <FieldLabel>PIN <span className="text-muted-foreground font-normal">(4–6 digits)</span></FieldLabel>
              <Input
                name="pin"
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                minLength={4}
                maxLength={6}
                placeholder="••••"
                required
              />
            </Field>
            <Field>
              <FieldLabel>Confirm PIN</FieldLabel>
              <Input
                name="pinConfirm"
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                minLength={4}
                maxLength={6}
                placeholder="••••"
                required
              />
            </Field>
            <Field>
              <FieldLabel>Accent color</FieldLabel>
              <AccentPicker value={accentColor} onChange={setAccentColor} />
            </Field>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex gap-2 justify-end">
              <DialogClose render={<Button variant="ghost" type="button" />}>Cancel</DialogClose>
              <Button type="submit" loading={loading}>Add member</Button>
            </div>
          </Form>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  )
}

// ─── Edit member dialog ───────────────────────────────────────────────────────

function EditMemberDialog({
  member,
  currentUserId,
  open,
  onClose,
  onSaved,
}: {
  member: GqlFamilyMemberWithUser
  currentUserId: string
  open: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const [, adminUpdate] = useMutation(ADMIN_UPDATE_USER_MUTATION)
  const [, updateAlias] = useMutation(UPDATE_MEMBER_ALIAS_MUTATION)
  const [, requestAvatarUpload] = useMutation(REQUEST_AVATAR_UPLOAD_MUTATION)
  const [, adminRequestAvatarUpload] = useMutation(ADMIN_REQUEST_AVATAR_UPLOAD_MUTATION)
  const [accentColor, setAccentColor] = useState(member.user.accentColor)
  const [avatarPreview, setAvatarPreview] = useState<string | null>(member.user.avatarUrl)
  const [avatarUploading, setAvatarUploading] = useState(false)
  const [avatarError, setAvatarError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const isSelf = member.user.id === currentUserId

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setAvatarError(null)
    setAvatarUploading(true)

    try {
      const mimeType = file.type || 'image/jpeg'
      const result = isSelf
        ? await requestAvatarUpload({ mimeType })
        : await adminRequestAvatarUpload({ userId: member.user.id, mimeType })

      const data = isSelf ? result.data?.requestAvatarUpload : result.data?.adminRequestAvatarUpload
      if (result.error || !data) {
        setAvatarError(result.error?.graphQLErrors[0]?.message ?? 'Failed to get upload URL')
        return
      }

      const putRes = await fetch(data.uploadUrl, {
        method: 'PUT',
        body: file,
        headers: { 'Content-Type': mimeType },
      })
      if (!putRes.ok) {
        setAvatarError('Upload failed — please try again')
        return
      }

      setAvatarPreview(data.file.downloadUrl)
      onSaved()
    } catch {
      setAvatarError('Upload failed — please try again')
    } finally {
      setAvatarUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    const data = new FormData(e.currentTarget)
    setLoading(true)
    const [result, aliasResult] = await Promise.all([
      adminUpdate({
        userId: member.user.id,
        displayName: String(data.get('displayName') ?? ''),
        email: String(data.get('email') ?? '') || null,
        accentColor,
      }),
      updateAlias({
        memberId: member.id,
        alias: String(data.get('alias') ?? '').trim() || null,
      }),
    ])
    setLoading(false)
    if (result.error || aliasResult.error) {
      setError(result.error?.graphQLErrors[0]?.message ?? aliasResult.error?.graphQLErrors[0]?.message ?? 'Failed to save')
    } else {
      onSaved()
      onClose()
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPopup bottomStickOnMobile={false}>
        <DialogHeader>
          <DialogTitle>Edit {member.alias ?? member.user.displayName}</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col items-center mb-4">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={avatarUploading}
              className="group relative rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Upload avatar"
            >
              <div
                className="rounded-full p-0.5"
                style={{ boxShadow: `0 0 0 2px ${accentColor}` }}
              >
                <Avatar className="size-20">
                  {avatarPreview && <AvatarImage src={avatarPreview} alt={member.user.displayName} />}
                  <AvatarFallback style={{ backgroundColor: `${accentColor}22`, color: accentColor }}>
                    {initials(member.user.displayName)}
                  </AvatarFallback>
                </Avatar>
              </div>
              <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40 opacity-0 group-hover:opacity-100 group-disabled:opacity-100 transition-opacity">
                {avatarUploading
                  ? <div className="size-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  : <CameraIcon className="size-5 text-white" />
                }
              </div>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={handleAvatarChange}
            />
            {avatarError && <p className="mt-1 text-xs text-destructive">{avatarError}</p>}
            <p className="mt-1 text-xs text-muted-foreground">Click to change photo</p>
          </div>
          <Form className="flex flex-col gap-4" onSubmit={handleSubmit}>
            <Field>
              <FieldLabel>Name</FieldLabel>
              <Input name="displayName" defaultValue={member.user.displayName} required />
            </Field>
            <Field>
              <FieldLabel>Alias <span className="text-muted-foreground font-normal">(optional — shown instead of name)</span></FieldLabel>
              <Input name="alias" defaultValue={member.alias ?? ''} placeholder={member.user.displayName} />
            </Field>
            <Field>
              <FieldLabel>Email <span className="text-muted-foreground font-normal">(optional)</span></FieldLabel>
              <Input name="email" type="email" defaultValue={member.user.email ?? ''} placeholder="alex@example.com" />
            </Field>
            <Field>
              <FieldLabel>Accent color</FieldLabel>
              <AccentPicker value={accentColor} onChange={setAccentColor} />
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

// ─── Reset password dialog ────────────────────────────────────────────────────

function ResetPasswordDialog({
  member,
  open,
  onClose,
}: {
  member: GqlFamilyMemberWithUser
  open: boolean
  onClose: () => void
}) {
  const [, resetPassword] = useMutation(ADMIN_RESET_PASSWORD_MUTATION)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    const data = new FormData(e.currentTarget)
    const password = String(data.get('password') ?? '')
    const confirm = String(data.get('confirm') ?? '')
    if (password !== confirm) { setError('Passwords do not match'); return }

    setLoading(true)
    const result = await resetPassword({ userId: member.user.id, password })
    setLoading(false)
    if (result.error) {
      setError(result.error.graphQLErrors[0]?.message ?? 'Failed to reset')
    } else {
      setDone(true)
      setTimeout(onClose, 1200)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPopup bottomStickOnMobile={false}>
        <DialogHeader>
          <DialogTitle>Reset password</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <p className="text-sm text-muted-foreground mb-4">Set a new password for {member.alias ?? member.user.displayName}</p>
          {done ? (
            <p className="text-sm font-medium text-green-600 dark:text-green-400">Password updated!</p>
          ) : (
            <Form className="flex flex-col gap-4" onSubmit={handleSubmit}>
              <Field>
                <FieldLabel>New password</FieldLabel>
                <Input name="password" type="password" placeholder="••••••••" required minLength={8} />
              </Field>
              <Field>
                <FieldLabel>Confirm password</FieldLabel>
                <Input name="confirm" type="password" placeholder="••••••••" required />
              </Field>
              {error && <p className="text-sm text-destructive">{error}</p>}
              <div className="flex gap-2 justify-end">
                <DialogClose render={<Button variant="ghost" type="button" />}>Cancel</DialogClose>
                <Button type="submit" loading={loading}>Reset</Button>
              </div>
            </Form>
          )}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  )
}

// ─── Reset PIN dialog ─────────────────────────────────────────────────────────

function ResetPinDialog({
  member,
  open,
  onClose,
  onSaved,
}: {
  member: GqlFamilyMemberWithUser
  open: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const [, resetPin] = useMutation(ADMIN_RESET_PIN_MUTATION)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    const data = new FormData(e.currentTarget)
    const pin = String(data.get('pin') ?? '') || null
    const confirm = String(data.get('pinConfirm') ?? '') || null
    if (pin !== confirm) { setError('PINs do not match'); return }
    if (pin !== null && !/^\d{4,6}$/.test(pin)) { setError('PIN must be 4–6 digits'); return }

    setLoading(true)
    const result = await resetPin({ userId: member.user.id, pin })
    setLoading(false)
    if (result.error) {
      setError(result.error.graphQLErrors[0]?.message ?? 'Failed to reset PIN')
    } else {
      setDone(true)
      onSaved()
      setTimeout(onClose, 1200)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPopup bottomStickOnMobile={false}>
        <DialogHeader>
          <DialogTitle>{member.user.pinSet ? 'Reset PIN' : 'Set PIN'}</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <p className="text-sm text-muted-foreground mb-4">
            {member.user.pinSet
              ? `Update or clear the PIN for ${member.alias ?? member.user.displayName}`
              : `Add a quick-login PIN for ${member.alias ?? member.user.displayName}`}
          </p>
          {done ? (
            <p className="text-sm font-medium text-green-600 dark:text-green-400">PIN updated!</p>
          ) : (
            <Form className="flex flex-col gap-4" onSubmit={handleSubmit}>
              <Field>
                <FieldLabel>New PIN <span className="text-muted-foreground font-normal">(4–6 digits, leave both blank to clear)</span></FieldLabel>
                <Input
                  name="pin"
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  placeholder="••••"
                />
              </Field>
              <Field>
                <FieldLabel>Confirm PIN</FieldLabel>
                <Input
                  name="pinConfirm"
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  placeholder="••••"
                />
              </Field>
              {error && <p className="text-sm text-destructive">{error}</p>}
              <div className="flex gap-2 justify-end">
                <DialogClose render={<Button variant="ghost" type="button" />}>Cancel</DialogClose>
                <Button type="submit" loading={loading}>Save</Button>
              </div>
            </Form>
          )}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  )
}

// ─── Member row ───────────────────────────────────────────────────────────────

type ActiveDialog = 'edit' | 'reset-password' | 'reset-pin' | null

function MemberRow({
  member,
  currentUserId,
  isCurrentUser,
  isOwner,
  onRemove,
  onRefetch,
}: {
  member: GqlFamilyMemberWithUser
  currentUserId: string
  isCurrentUser: boolean
  isOwner: boolean
  onRemove: (memberId: string) => void
  onRefetch: () => void
}) {
  const [activeDialog, setActiveDialog] = useState<ActiveDialog>(null)
  const close = useCallback(() => setActiveDialog(null), [])

  return (
    <>
      <div className="flex items-center gap-3 rounded-xl border p-3">
        <div
          className="rounded-full p-0.5"
          style={{ boxShadow: `0 0 0 2px ${member.user.accentColor}` }}
        >
          <Avatar className="size-10">
            {member.user.avatarUrl && <AvatarImage src={member.user.avatarUrl} alt={member.user.displayName} />}
            <AvatarFallback style={{ backgroundColor: `${member.user.accentColor}22`, color: member.user.accentColor }}>
              {initials(member.user.displayName)}
            </AvatarFallback>
          </Avatar>
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-medium truncate">{member.alias ?? member.user.displayName}</span>
            {isCurrentUser && <Badge variant="outline" className="shrink-0 text-xs">You</Badge>}
            <Badge className="shrink-0 text-xs">{ROLE_LABELS[member.role]}</Badge>
          </div>
          {(member.alias || member.user.email) && (
            <p className="text-xs text-muted-foreground truncate">
              {[member.alias ? member.user.displayName : null, member.user.email].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>

        {isOwner && (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              title="Edit member"
              onClick={() => setActiveDialog('edit')}
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            >
              <PencilIcon className="size-4" />
            </button>
            <button
              type="button"
              title="Reset password"
              onClick={() => setActiveDialog('reset-password')}
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            >
              <LockIcon className="size-4" />
            </button>
            <button
              type="button"
              title={member.user.pinSet ? 'Reset PIN' : 'Set PIN'}
              onClick={() => setActiveDialog('reset-pin')}
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            >
              <KeyRoundIcon className="size-4" />
            </button>
            {!isCurrentUser && member.role !== 'OWNER' && (
              <button
                type="button"
                title="Remove from family"
                onClick={() => onRemove(member.id)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-destructive transition-colors"
              >
                <Trash2Icon className="size-4" />
              </button>
            )}
          </div>
        )}
      </div>

      <EditMemberDialog member={member} currentUserId={currentUserId} open={activeDialog === 'edit'} onClose={close} onSaved={onRefetch} />
      <ResetPasswordDialog member={member} open={activeDialog === 'reset-password'} onClose={close} />
      <ResetPinDialog member={member} open={activeDialog === 'reset-pin'} onClose={close} onSaved={onRefetch} />
    </>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export function FamilySettingsPage() {
  const { user } = useAuth()
  const [showAddDialog, setShowAddDialog] = useState(false)

  const familyId = user?.memberships?.[0]?.family?.id ?? ''
  const [{ data, fetching }, refetch] = useQuery({
    query: FAMILY_MEMBERS_QUERY,
    variables: { familyId },
    pause: !familyId,
  })

  const [, removeMember] = useMutation(REMOVE_MEMBER_MUTATION)

  const members: GqlFamilyMemberWithUser[] = data?.family?.members ?? []
  const currentUserMember = members.find((m) => m.user.id === user?.id)
  const isOwner = currentUserMember?.role === 'OWNER'

  async function handleRemove(memberId: string) {
    if (!confirm('Remove this member from the family?')) return
    await removeMember({ memberId })
    refetch({ requestPolicy: 'network-only' })
  }

  function handleRefetch() {
    refetch({ requestPolicy: 'network-only' })
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <div>
              <CardTitle>{data?.family?.name ?? 'Family'}</CardTitle>
              <CardDescription>
                {members.length} {members.length === 1 ? 'member' : 'members'}
                {isOwner && ' · You are the owner'}
              </CardDescription>
            </div>
            {isOwner && (
              <Button size="sm" onClick={() => setShowAddDialog(true)}>
                <PlusIcon className="size-4" />
                Add member
              </Button>
            )}
          </div>
        </CardHeader>
        <CardPanel className="flex flex-col gap-2">
          {fetching && !data ? (
            <div className="flex justify-center py-6">
              <div className="size-5 animate-spin rounded-full border-2 border-muted-foreground border-t-foreground" />
            </div>
          ) : members.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">No members yet</p>
          ) : (
            members.map((m) => (
              <MemberRow
                key={m.id}
                member={m}
                currentUserId={user?.id ?? ''}
                isCurrentUser={m.user.id === user?.id}
                isOwner={isOwner}
                onRemove={handleRemove}
                onRefetch={handleRefetch}
              />
            ))
          )}
        </CardPanel>
      </Card>

      {!isOwner && (
        <div className="flex items-center gap-2 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
          <ShieldCheckIcon className="size-4 shrink-0" />
          Only the family owner can add or manage members.
        </div>
      )}

      {isOwner && (
        <AddMemberDialog
          familyId={familyId}
          open={showAddDialog}
          onClose={() => setShowAddDialog(false)}
          onAdded={handleRefetch}
        />
      )}
    </div>
  )
}
