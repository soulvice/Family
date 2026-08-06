import { NavLink, Outlet } from 'react-router'
import { CalendarIcon, DatabaseIcon, GlobeIcon, ImagesIcon, PaletteIcon, UsersIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/contexts/auth-context'

export function SettingsLayout() {
  const { user } = useAuth()
  const isOwner = user?.memberships?.some((m) => m.role === 'OWNER') ?? false

  const settingsNav = [
    { label: 'Family', href: '/settings/family', icon: UsersIcon },
    { label: 'Locale', href: '/settings/locale', icon: GlobeIcon },
    { label: 'Appearance', href: '/settings/appearance', icon: PaletteIcon },
    ...(isOwner ? [
      { label: 'Calendars', href: '/settings/calendars', icon: CalendarIcon },
      { label: 'Storage', href: '/settings/storage', icon: DatabaseIcon },
      { label: 'Immich', href: '/settings/immich', icon: ImagesIcon },
    ] : []),
  ]

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">Manage your family and app preferences</p>
      </div>

      <div className="flex gap-6">
        <nav className="flex w-44 shrink-0 flex-col gap-0.5">
          {settingsNav.map(({ label, href, icon: Icon }) => (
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
        </nav>

        <div className="min-w-0 flex-1">
          <Outlet />
        </div>
      </div>
    </div>
  )
}
