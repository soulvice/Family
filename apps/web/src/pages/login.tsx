import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowLeftIcon, KeyRoundIcon } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Form } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { OTPField, OTPFieldInput } from '@/components/ui/otp-field'
import { useAuth } from '@/contexts/auth-context'
import type { GqlPublicMember } from '@/lib/gql'
import { PUBLIC_MEMBERS_QUERY } from '@/lib/gql'
import { cn } from '@/lib/utils'

const PIN_LENGTH = 6
const PIN_SLOT_KEYS = Array.from({ length: PIN_LENGTH }, (_, i) => `pin-slot-${i}`)

const API_URL = import.meta.env.VITE_API_URL ?? '/graphql'

async function fetchPublicMembers(): Promise<GqlPublicMember[]> {
  const res = await fetch(API_URL, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: PUBLIC_MEMBERS_QUERY }),
  })
  const { data } = await res.json() as { data?: { publicMembers?: GqlPublicMember[] } }
  return data?.publicMembers ?? []
}

function initials(name: string) {
  return name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
}

// ─── Member picker ────────────────────────────────────────────────────────────

function MemberCard({
  member,
  selected,
  onClick,
}: {
  member: GqlPublicMember
  selected: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex flex-col items-center gap-2.5 rounded-2xl px-4 py-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        selected ? 'bg-muted' : 'hover:bg-muted/60',
      )}
    >
      <div
        className="rounded-full transition-all duration-200"
        style={{
          padding: '3px',
          boxShadow: selected
            ? `0 0 0 2px ${member.accentColor}, 0 0 18px ${member.accentColor}66`
            : `0 0 0 2px transparent`,
        }}
      >
        <Avatar className="size-16 text-lg">
          {member.avatarUrl && <AvatarImage src={member.avatarUrl} alt={member.displayName} />}
          <AvatarFallback
            style={{
              backgroundColor: `${member.accentColor}22`,
              color: member.accentColor,
            }}
          >
            {initials(member.displayName)}
          </AvatarFallback>
        </Avatar>
      </div>
      <span className="text-sm font-medium leading-none">{member.displayName}</span>
    </button>
  )
}

// ─── Auth form (password or PIN) ──────────────────────────────────────────────

function MemberAuthForm({
  member,
  onBack,
  onSuccess,
}: {
  member: GqlPublicMember
  onBack: () => void
  onSuccess: () => void
}) {
  const { loginWithPin } = useAuth()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pin, setPin] = useState('')

  async function doLogin(value: string) {
    setError(null)
    setLoading(true)
    try {
      await loginWithPin(member.id, value)
      onSuccess()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect PIN')
      setPin('')
    } finally {
      setLoading(false)
    }
  }

  function handlePinChange(value: string) {
    setPin(value)
    if (value.length === PIN_LENGTH) {
      doLogin(value)
    }
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (pin.length > 0 && !loading) doLogin(pin)
  }

  return (
    <div className="flex flex-col items-center gap-6">
      <div className="flex flex-col items-center gap-3">
        <div
          className="rounded-full"
          style={{
            padding: '3px',
            boxShadow: `0 0 0 2px ${member.accentColor}, 0 0 18px ${member.accentColor}66`,
          }}
        >
          <Avatar className="size-20 text-2xl">
            {member.avatarUrl && <AvatarImage src={member.avatarUrl} alt={member.displayName} />}
            <AvatarFallback
              style={{ backgroundColor: `${member.accentColor}22`, color: member.accentColor }}
            >
              {initials(member.displayName)}
            </AvatarFallback>
          </Avatar>
        </div>
        <span className="text-xl font-semibold">{member.displayName}</span>
      </div>

      <Form className="flex w-full flex-col items-center gap-4" onSubmit={handleSubmit}>
        <Field className="items-center">
          <FieldLabel className="flex items-center gap-1.5">
            <KeyRoundIcon className="size-3.5 opacity-60" />
            PIN
          </FieldLabel>
          <OTPField length={PIN_LENGTH} mask value={pin} onValueChange={handlePinChange} size="lg">
            {PIN_SLOT_KEYS.map((key, index) => (
              <OTPFieldInput
                key={key}
                aria-label={`Digit ${index + 1} of ${PIN_LENGTH}`}
              />
            ))}
          </OTPField>
          {error && <FieldError className="text-center">{error}</FieldError>}
        </Field>
        <Button type="submit" className="w-full" loading={loading} disabled={pin.length === 0}>
          Sign in
        </Button>
      </Form>

      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeftIcon className="size-3.5" />
        Switch account
      </button>
    </div>
  )
}

// ─── Email / password fallback ────────────────────────────────────────────────

function EmailPasswordForm({ onSuccess }: { onSuccess: () => void }) {
  const { login } = useAuth()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    const data = new FormData(e.currentTarget)
    setLoading(true)
    try {
      await login(String(data.get('email') ?? ''), String(data.get('password') ?? ''))
      onSuccess()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Form className="flex flex-col gap-4" onSubmit={handleSubmit}>
      <Field>
        <FieldLabel>Email</FieldLabel>
        <Input name="email" type="email" placeholder="you@example.com" autoComplete="email" required />
      </Field>
      <Field>
        <FieldLabel>Password</FieldLabel>
        <Input name="password" type="password" placeholder="••••••••" autoComplete="current-password" required />
        {error && <FieldError>{error}</FieldError>}
      </Field>
      <Button type="submit" className="w-full" loading={loading}>
        Sign in
      </Button>
    </Form>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export function LoginPage() {
  const navigate = useNavigate()
  const [members, setMembers] = useState<GqlPublicMember[] | null>(null)
  const [selected, setSelected] = useState<GqlPublicMember | null>(null)
  const [showEmail, setShowEmail] = useState(false)

  useEffect(() => {
    fetchPublicMembers()
      .then(setMembers)
      .catch(() => setMembers([]))
  }, [])

  function handleSuccess() {
    navigate('/', { replace: true })
  }

  const showPicker = members !== null && members.length > 0 && !showEmail

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-muted/30 p-6">
      <div className="mb-8 flex flex-col items-center gap-1">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground text-xl font-bold">
          F
        </div>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">
          {selected ? 'Welcome back' : 'Who are you?'}
        </h1>
        {!selected && !showEmail && members !== null && members.length === 0 && (
          <p className="text-sm text-muted-foreground">Sign in to get started</p>
        )}
      </div>

      <div className="w-full max-w-sm">
        {members === null ? (
          <div className="flex justify-center py-8">
            <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground border-t-foreground" />
          </div>
        ) : showEmail ? (
          <div className="flex flex-col gap-6">
            <EmailPasswordForm onSuccess={handleSuccess} />
            {members.length > 0 && (
              <button
                type="button"
                onClick={() => setShowEmail(false)}
                className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                <ArrowLeftIcon className="size-3.5" />
                Back to members
              </button>
            )}
          </div>
        ) : selected ? (
          <MemberAuthForm
            member={selected}
            onBack={() => setSelected(null)}
            onSuccess={handleSuccess}
          />
        ) : showPicker ? (
          <div className="flex flex-wrap justify-center gap-2">
            {members.map((m) => (
              <MemberCard
                key={m.id}
                member={m}
                selected={false}
                onClick={() => setSelected(m)}
              />
            ))}
          </div>
        ) : (
          <EmailPasswordForm onSuccess={handleSuccess} />
        )}
      </div>

      <div className="mt-8 flex flex-col items-center gap-2 text-sm text-muted-foreground">
        {showPicker && (
          <button
            type="button"
            onClick={() => setShowEmail(true)}
            className="hover:text-foreground transition-colors"
          >
            Sign in with email
          </button>
        )}
        {members !== null && members.length === 0 && (
          <p>
            No account?{' '}
            <Link
              to="/register"
              className="text-foreground underline underline-offset-4 hover:no-underline"
            >
              First time setup
            </Link>
          </p>
        )}
      </div>
    </div>
  )
}
