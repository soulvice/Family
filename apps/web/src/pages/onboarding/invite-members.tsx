import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { MailIcon, PlusIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardFooter, CardHeader, CardPanel, CardTitle } from '@/components/ui/card'
import { Field, FieldLabel } from '@/components/ui/field'
import { Form } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { toastManager } from '@/components/ui/toast'
import { urqlClient } from '@/lib/urql'
import { INVITE_MEMBER_MUTATION } from '@/lib/gql'

type Role = 'PARENT' | 'GUARDIAN' | 'CHILD'

interface Invite {
  email: string
  role: Role
}

const roleOptions: { label: string; value: Role; description: string }[] = [
  { label: 'Parent', value: 'PARENT', description: 'Manage chores, prizes & calendars' },
  { label: 'Guardian', value: 'GUARDIAN', description: 'Help manage chores & view everything' },
  { label: 'Child', value: 'CHILD', description: 'Complete chores & claim prizes' },
]

export function InviteMembersPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const familyId = params.get('familyId') ?? ''

  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('CHILD')
  const [queued, setQueued] = useState<Invite[]>([])
  const [sending, setSending] = useState(false)

  function addToQueue(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const trimmed = email.trim()
    if (!trimmed || queued.some((i) => i.email === trimmed)) return
    setQueued((q) => [...q, { email: trimmed, role }])
    setEmail('')
  }

  function removeFromQueue(email: string) {
    setQueued((q) => q.filter((i) => i.email !== email))
  }

  async function sendInvites() {
    if (!queued.length) {
      navigate('/', { replace: true })
      return
    }
    setSending(true)
    const results = await Promise.allSettled(
      queued.map((invite) =>
        urqlClient
          .mutation(INVITE_MEMBER_MUTATION, { familyId, email: invite.email, role: invite.role })
          .toPromise(),
      ),
    )
    const failed = results.filter((r) => r.status === 'rejected').length
    if (failed) {
      toastManager.add({ title: `${failed} invite(s) failed`, description: 'Please try again.' })
    } else {
      toastManager.add({
        title: `${queued.length} invite${queued.length > 1 ? 's' : ''} sent!`,
        description: 'Members will receive their invite links.',
      })
    }
    setSending(false)
    navigate('/', { replace: true })
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="mb-3 flex size-12 items-center justify-center rounded-xl bg-primary/10">
            <MailIcon className="size-6 text-primary" />
          </div>
          <CardTitle className="text-2xl">Invite family members</CardTitle>
          <CardDescription>Send invite links — they'll join with their own account.</CardDescription>
        </CardHeader>

        <CardPanel className="flex flex-col gap-4">
          <Form className="flex gap-2" onSubmit={addToQueue}>
            <Field className="flex-1">
              <FieldLabel className="sr-only">Email address</FieldLabel>
              <Input
                type="email"
                placeholder="member@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel className="sr-only">Role</FieldLabel>
              <Select
                value={role}
                onValueChange={(v) => setRole(v as Role)}
                items={roleOptions.map((r) => ({ label: r.label, value: r.value }))}
              >
                <SelectTrigger className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup>
                  {roleOptions.map((r) => (
                    <SelectItem key={r.value} value={r.value}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </Field>
            <Button type="submit" size="icon" aria-label="Add to invite list">
              <PlusIcon aria-hidden="true" className="size-4" />
            </Button>
          </Form>

          {queued.length > 0 && (
            <ul className="flex flex-col gap-2">
              {queued.map((invite) => (
                <li key={invite.email} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="truncate text-sm">{invite.email}</span>
                    <Badge variant="secondary" className="shrink-0 text-xs capitalize">
                      {invite.role.toLowerCase()}
                    </Badge>
                  </div>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={`Remove ${invite.email}`}
                    onClick={() => removeFromQueue(invite.email)}
                  >
                    <XIcon aria-hidden="true" className="size-3" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardPanel>

        <CardFooter className="flex gap-2 justify-end">
          <Button
            type="button"
            variant="ghost"
            onClick={() => navigate('/', { replace: true })}
          >
            Skip for now
          </Button>
          <Button
            type="button"
            onClick={sendInvites}
            loading={sending}
            disabled={queued.length === 0}
          >
            Send invites
          </Button>
        </CardFooter>
      </Card>
    </div>
  )
}
