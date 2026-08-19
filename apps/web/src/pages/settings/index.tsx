import { NavLink, Outlet, useLocation, Link } from 'react-router'
import {
  CalendarIcon, DatabaseIcon, GlobeIcon, ImagesIcon, MailIcon, PaletteIcon, UsersIcon,
  ChevronRightIcon, ChevronLeftIcon, ScrollTextIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/contexts/auth-context'
import { useIsMobile } from '@/hooks/use-media-query'
import { Navigate } from 'react-router'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { useEffect, useState } from 'react'

function useAppVersion() {
  const [version, setVersion] = useState<string | null>(null)
  useEffect(() => {
    fetch('/version')
      .then((r) => r.json())
      .then((d: { version: string }) => setVersion(d.version))
      .catch(() => {})
  }, [])
  return version
}

function VersionBadge() {
  const version = useAppVersion()
  if (!version || version === 'dev') return null
  return (
    <a
      href="https://github.com/soulvice/Family/releases"
      target="_blank"
      rel="noopener noreferrer"
      className="text-xs text-muted-foreground/60 hover:text-muted-foreground transition-colors"
    >
      {version}
    </a>
  )
}

function useSettingsNav(isOwner: boolean) {
  return [
    { label: 'Family', href: '/settings/family', icon: UsersIcon, description: 'Members, roles & permissions' },
    { label: 'Locale', href: '/settings/locale', icon: GlobeIcon, description: 'Language, timezone & date format' },
    { label: 'Appearance', href: '/settings/appearance', icon: PaletteIcon, description: 'Theme & dashboard preferences' },
    ...(isOwner ? [
      { label: 'Calendars', href: '/settings/calendars', icon: CalendarIcon, description: 'Manage shared calendars' },
      { label: 'Storage', href: '/settings/storage', icon: DatabaseIcon, description: 'S3 file storage configuration' },
      { label: 'Immich', href: '/settings/immich', icon: ImagesIcon, description: 'Photo library integration' },
      { label: 'Email', href: '/settings/email', icon: MailIcon, description: 'Email ingest & calendar import' },
      { label: 'Logs', href: '/settings/logs', icon: ScrollTextIcon, description: 'Server and client application logs' },
    ] : []),
  ]
}

// ─── Mobile settings menu (root /settings on mobile) ─────────────────────────

function MobileSettingsMenu() {
  const { user } = useAuth()
  const isOwner = user?.memberships?.some((m) => m.role === 'OWNER') ?? false
  const nav = useSettingsNav(isOwner)

  const displayName = user?.memberships?.[0]?.alias ?? user?.displayName ?? ''
  const email = user?.email ?? ''
  const initials = displayName.split(' ').map((n: string) => n[0]).join('').toUpperCase().slice(0, 2) || '?'
  const accentColor = user?.accentColor ?? '#6366f1'
  const avatarUrl = user?.avatarUrl

  return (
    <div className="flex flex-col gap-6">
      {/* Profile card */}
      <div className="flex items-center gap-4 rounded-2xl border bg-card px-4 py-4">
        <div
          className="rounded-full p-0.5 shrink-0"
          style={{ boxShadow: `0 0 0 2px ${accentColor}` }}
        >
          <Avatar className="size-14">
            {avatarUrl && <AvatarImage src={avatarUrl} alt={displayName} />}
            <AvatarFallback
              className="text-base font-semibold"
              style={{ backgroundColor: `${accentColor}22`, color: accentColor }}
            >
              {initials}
            </AvatarFallback>
          </Avatar>
        </div>
        <div className="min-w-0">
          <p className="font-semibold truncate">{displayName}</p>
          {email && <p className="text-sm text-muted-foreground truncate">{email}</p>}
        </div>
      </div>

      {/* Settings list */}
      <div className="flex flex-col overflow-hidden rounded-2xl border divide-y">
        {nav.map(({ label, href, icon: Icon, description }) => (
          <Link
            key={href}
            to={href}
            className="flex items-center gap-3.5 bg-card px-4 py-3.5 active:bg-accent transition-colors"
          >
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted">
              <Icon className="size-4 text-foreground" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium">{label}</p>
              <p className="text-xs text-muted-foreground truncate">{description}</p>
            </div>
            <ChevronRightIcon className="size-4 text-muted-foreground/60 shrink-0" />
          </Link>
        ))}
      </div>

      <div className="flex justify-center">
        <VersionBadge />
      </div>
    </div>
  )
}

// ─── Smart index route: menu on mobile, redirect on desktop ──────────────────

export function SettingsIndexRoute() {
  const isMobile = useIsMobile()
  if (!isMobile) return <Navigate to="/settings/family" replace />
  return <MobileSettingsMenu />
}

// ─── Settings layout ──────────────────────────────────────────────────────────

export function SettingsLayout() {
  const { user } = useAuth()
  const isMobile = useIsMobile()
  const location = useLocation()
  const isOwner = user?.memberships?.some((m) => m.role === 'OWNER') ?? false
  const nav = useSettingsNav(isOwner)

  const isIndex = location.pathname === '/settings' || location.pathname === '/settings/'

  // Mobile: no sidebar — just the sub-page content with a back button when drilling in
  if (isMobile) {
    return (
      <div className="flex flex-col gap-4">
        {!isIndex && (
          <Link
            to="/settings"
            className="flex items-center gap-1 self-start text-sm font-medium text-muted-foreground hover:text-foreground transition-colors -ml-1"
          >
            <ChevronLeftIcon className="size-4" />
            Settings
          </Link>
        )}
        <Outlet />
      </div>
    )
  }

  // Desktop: classic sidebar + content layout
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">Manage your family and app preferences</p>
      </div>

      <div className="flex gap-6">
        <nav className="flex w-44 shrink-0 flex-col gap-0.5">
          {nav.map(({ label, href, icon: Icon }) => (
            <NavLink
              key={href}
              to={href}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-muted text-foreground'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                )
              }
            >
              <Icon className="size-4 shrink-0" />
              {label}
            </NavLink>
          ))}
          <div className="mt-2 px-3">
            <VersionBadge />
          </div>
        </nav>

        <div className="min-w-0 flex-1">
          <Outlet />
        </div>
      </div>
    </div>
  )
}
