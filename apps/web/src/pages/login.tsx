import { useEffect, useState, useCallback } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { ArrowLeftIcon, Delete } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Form } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { OTPField, OTPFieldInput } from '@/components/ui/otp-field'
import { useAuth } from '@/contexts/auth-context'
import { useMediaQuery } from '@/hooks/use-media-query'
import type { GqlPublicMember } from '@/lib/gql'
import { PUBLIC_MEMBERS_QUERY } from '@/lib/gql'
import { cn } from '@/lib/utils'

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace('/graphql', '') ?? ''
const WALLPAPER_INTERVAL_MS = 20_000

function useImmichWallpaper() {
  const [url, setUrl] = useState<string | null>(null)
  const [next, setNext] = useState<string | null>(null)
  const [visible, setVisible] = useState(true)

  const fetchNext = useCallback(() => {
    const bust = `?t=${Date.now()}`
    const img = new Image()
    img.src = `${API_BASE}/immich/wallpaper${bust}`
    img.onload = () => setNext(img.src)
    img.onerror = () => { /* Immich not configured — stay silent */ }
  }, [])

  useEffect(() => {
    fetchNext()
  }, [fetchNext])

  // When a new image is ready, crossfade
  useEffect(() => {
    if (!next) return
    setVisible(false)
    const t = setTimeout(() => {
      setUrl(next)
      setNext(null)
      setVisible(true)
    }, 600)
    return () => clearTimeout(t)
  }, [next])

  // Rotate on interval
  useEffect(() => {
    const id = setInterval(fetchNext, WALLPAPER_INTERVAL_MS)
    return () => clearInterval(id)
  }, [fetchNext])

  return { url, visible }
}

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

// ─── PIN pad (touch devices) ──────────────────────────────────────────────────

function PinPad({
  length,
  value,
  onChange,
  onSubmit,
  loading,
  accentColor,
}: {
  length: number
  value: string
  onChange: (v: string) => void
  onSubmit: (v: string) => void
  loading: boolean
  accentColor: string
}) {
  function press(key: string) {
    if (loading) return
    if (key === 'back') {
      onChange(value.slice(0, -1))
    } else if (key === 'clear') {
      onChange('')
    } else if (value.length < length) {
      const next = value + key
      onChange(next)
      if (next.length === length) {
        onSubmit(next)
      }
    }
  }

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back']

  return (
    <div className="flex flex-col items-center gap-6 w-full">
      {/* Dot display */}
      <div className="flex items-center justify-center gap-3">
        {Array.from({ length }, (_, i) => (
          <div
            key={i}
            className={cn(
              'size-3.5 rounded-full transition-all duration-150',
              i < value.length
                ? 'scale-100'
                : 'scale-90 bg-muted-foreground/25',
            )}
            style={i < value.length ? { backgroundColor: accentColor } : undefined}
          />
        ))}
      </div>

      {/* Numpad */}
      <div className="grid grid-cols-3 gap-3 w-full max-w-[280px]">
        {keys.map((key) => {
          const isEmpty = key === 'clear'
          const isBack = key === 'back'
          return (
            <button
              key={key}
              type="button"
              onClick={() => press(key)}
              disabled={loading || (isEmpty && value.length === 0)}
              className={cn(
                'flex items-center justify-center rounded-2xl text-xl font-semibold transition-all select-none',
                'h-16 active:scale-95',
                isEmpty
                  ? 'opacity-0 pointer-events-none'
                  : isBack
                  ? 'bg-muted hover:bg-muted/80 text-muted-foreground'
                  : 'bg-muted hover:bg-muted/80',
              )}
              aria-label={isBack ? 'Backspace' : key}
            >
              {isBack ? <Delete className="size-5" /> : key}
            </button>
          )
        })}
      </div>

      {/* Loading indicator */}
      {loading && (
        <div className="size-5 animate-spin rounded-full border-2 border-muted-foreground border-t-foreground" />
      )}
    </div>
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

  // Use PIN pad on touch devices (phones and tablets, including landscape)
  const isTouch = useMediaQuery({ pointer: 'coarse' })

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
      {/* Avatar */}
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

      {/* Error shown above both modes */}
      {error && <p className="text-sm text-destructive text-center">{error}</p>}

      {isTouch ? (
        <PinPad
          length={PIN_LENGTH}
          value={pin}
          onChange={setPin}
          onSubmit={doLogin}
          loading={loading}
          accentColor={member.accentColor}
        />
      ) : (
        <Form className="flex w-full flex-col items-center gap-4" onSubmit={handleSubmit}>
          <Field className="items-center">
            <FieldLabel className="flex items-center gap-1.5 sr-only">PIN</FieldLabel>
            <OTPField length={PIN_LENGTH} mask value={pin} onValueChange={handlePinChange} size="lg">
              {PIN_SLOT_KEYS.map((key, index) => (
                <OTPFieldInput
                  key={key}
                  aria-label={`Digit ${index + 1} of ${PIN_LENGTH}`}
                  autoFocus={index === 0}
                />
              ))}
            </OTPField>
          </Field>
          <Button type="submit" className="w-full" loading={loading} disabled={pin.length === 0}>
            Sign in
          </Button>
        </Form>
      )}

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
  const [searchParams] = useSearchParams()
  const [members, setMembers] = useState<GqlPublicMember[] | null>(null)
  const [selected, setSelected] = useState<GqlPublicMember | null>(null)
  const [showEmail, setShowEmail] = useState(false)
  const { url: wallpaperUrl, visible: wallpaperVisible } = useImmichWallpaper()

  useEffect(() => {
    fetchPublicMembers()
      .then(setMembers)
      .catch(() => setMembers([]))
  }, [])

  function handleSuccess() {
    const next = searchParams.get('next')
    navigate(next ?? '/', { replace: true })
  }

  const showPicker = members !== null && members.length > 0 && !showEmail

  return (
    <div
      className="relative flex min-h-dvh flex-col items-center justify-center px-6"
      style={{
        paddingTop: 'calc(var(--safe-area-top) + 1.5rem)',
        paddingBottom: 'calc(var(--safe-area-bottom) + 1.5rem)',
      }}
    >
      {/* Backgrounds use fixed so they cover the full physical screen including
          safe-area zones regardless of how 100dvh is computed on this device. */}
      {wallpaperUrl && (
        <div
          className="pointer-events-none fixed inset-0 bg-cover bg-center transition-opacity duration-700"
          style={{
            backgroundImage: `url(${wallpaperUrl})`,
            opacity: wallpaperVisible ? 1 : 0,
          }}
        />
      )}
      <div className={`fixed inset-0 ${wallpaperUrl ? 'bg-black/40 backdrop-blur-sm' : 'bg-muted/30'}`} />
      {/* Content sits above overlay */}
      <div className="relative z-10 flex w-full flex-col items-center">

      <div className="mb-8 flex flex-col items-center gap-1">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground text-xl font-bold shadow-lg">
          F
        </div>
        {!selected && (
          <h1 className={`mt-3 text-2xl font-semibold tracking-tight ${wallpaperUrl ? 'text-white drop-shadow' : ''}`}>
            {showEmail ? 'Sign in' : 'Who are you?'}
          </h1>
        )}
        {!selected && !showEmail && members !== null && members.length === 0 && (
          <p className={`text-sm ${wallpaperUrl ? 'text-white/70' : 'text-muted-foreground'}`}>Sign in to get started</p>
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

      <div className={`mt-8 flex flex-col items-center gap-2 text-sm ${wallpaperUrl ? 'text-white/70' : 'text-muted-foreground'}`}>
        {showPicker && (
          <button
            type="button"
            onClick={() => setShowEmail(true)}
            className={`transition-colors ${wallpaperUrl ? 'hover:text-white' : 'hover:text-foreground'}`}
          >
            Sign in with email
          </button>
        )}
        {members !== null && members.length === 0 && (
          <p>
            No account?{' '}
            <Link
              to="/register"
              className={`underline underline-offset-4 hover:no-underline ${wallpaperUrl ? 'text-white' : 'text-foreground'}`}
            >
              First time setup
            </Link>
          </p>
        )}
      </div>

      </div>{/* end z-10 content wrapper */}
    </div>
  )
}
