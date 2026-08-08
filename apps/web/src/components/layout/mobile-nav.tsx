import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import {
  HomeIcon,
  CalendarDaysIcon,
  CheckSquareIcon,
  ImagesIcon,
  ListTodoIcon,
  TrophyIcon,
  FileIcon,
  UsersIcon,
  ActivityIcon,
  SettingsIcon,
  MoreHorizontalIcon,
  LogOutIcon,
} from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Drawer, DrawerPopup } from '@/components/ui/drawer'
import { useAuth } from '@/contexts/auth-context'
import { cn } from '@/lib/utils'

const PRIMARY = [
  { label: 'Home',     href: '/',         icon: HomeIcon },
  { label: 'Calendar', href: '/calendar', icon: CalendarDaysIcon },
  { label: 'Chores',   href: '/chores',   icon: CheckSquareIcon },
  { label: 'Photos',   href: '/photos',   icon: ImagesIcon },
]

const MORE = [
  { label: 'Reminders',   href: '/reminders',   icon: ListTodoIcon },
  { label: 'Health',      href: '/health',       icon: ActivityIcon },
  { label: 'Leaderboard', href: '/leaderboard',  icon: TrophyIcon },
  { label: 'Files',       href: '/files',        icon: FileIcon },
  { label: 'Family',      href: '/family',       icon: UsersIcon },
  { label: 'Settings',    href: '/settings',     icon: SettingsIcon },
]

function isActive(href: string, pathname: string) {
  return href === '/' ? pathname === '/' : pathname.startsWith(href)
}

export function MobileNav() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user, logout } = useAuth()
  const [drawerOpen, setDrawerOpen] = useState(false)

  const displayName = user?.memberships?.[0]?.alias ?? user?.displayName ?? ''
  const initials = displayName.split(' ').map((n: string) => n[0]).join('').toUpperCase().slice(0, 2) || '?'
  const moreActive = MORE.some(item => isActive(item.href, location.pathname))

  function closeAndNavigate(href: string) {
    setDrawerOpen(false)
    navigate(href)
  }

  return (
    <>
      {/*
       * Fixed bottom nav bar. position:fixed + bottom:0 anchors to the CSS
       * viewport bottom. padding-bottom with a DIRECT env() call (not via a
       * CSS custom property) extends the nav's background into the home-
       * indicator safe area so there is no gap. The 4rem (h-16) inner div
       * holds the icon row; the padding-bottom is purely visual extension.
       *
       * env() is used directly here — NOT through a CSS var — because
       * CSS custom properties re-evaluate env() lazily at the use site, which
       * can return 0 for fixed elements on some iOS WebKit versions.
       */}
      <nav
        className="fixed inset-x-0 bottom-0 z-50 md:hidden bg-sidebar border-t border-border"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        aria-label="Main navigation"
      >
        <div className="flex h-16 items-center">
          {PRIMARY.map(({ label, href, icon: Icon }) => {
            const active = isActive(href, location.pathname)
            return (
              <Link
                key={href}
                to={href}
                className="flex flex-1 flex-col items-center justify-center gap-0.5 h-full"
                aria-current={active ? 'page' : undefined}
              >
                <div className={cn(
                  'flex items-center justify-center w-14 h-7 rounded-full',
                  'transition-[background-color] duration-200 ease-out',
                  active ? 'bg-primary/10' : 'bg-transparent',
                )}>
                  <Icon
                    className={cn(
                      'size-[1.125rem] shrink-0',
                      'transition-[color] duration-200 ease-out',
                      active ? 'text-primary' : 'text-muted-foreground',
                    )}
                    style={{ strokeWidth: active ? 2.5 : 1.75 }}
                    aria-hidden
                  />
                </div>
                <span className={cn(
                  'text-[10px] font-medium transition-colors duration-200',
                  active ? 'text-primary' : 'text-muted-foreground',
                )}>
                  {label}
                </span>
              </Link>
            )
          })}

          {/* More button */}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex flex-1 flex-col items-center justify-center gap-0.5 h-full"
            aria-label="More options"
            aria-expanded={drawerOpen}
          >
            <div className={cn(
              'flex items-center justify-center w-14 h-7 rounded-full',
              'transition-[background-color] duration-200 ease-out',
              moreActive ? 'bg-primary/10' : 'bg-transparent',
            )}>
              <MoreHorizontalIcon
                className={cn(
                  'size-[1.125rem] shrink-0',
                  'transition-[color] duration-200 ease-out',
                  moreActive ? 'text-primary' : 'text-muted-foreground',
                )}
                style={{ strokeWidth: moreActive ? 2.5 : 1.75 }}
                aria-hidden
              />
            </div>
            <span className={cn(
              'text-[10px] font-medium transition-colors duration-200',
              moreActive ? 'text-primary' : 'text-muted-foreground',
            )}>
              More
            </span>
          </button>
        </div>
      </nav>

      {/*
       * Drawer uses @base-ui/react/drawer — renders in a portal so it is never
       * clipped by any overflow:hidden ancestor of the nav bar.
       */}
      <Drawer open={drawerOpen} onOpenChange={setDrawerOpen} position="bottom">
        <DrawerPopup showBar showCloseButton={false}>
          <div className="px-5 pb-3 pt-1">
            <span className="text-sm font-semibold text-foreground">More</span>
          </div>

          <div className="grid grid-cols-3 gap-2 px-4">
            {MORE.map(({ label, href, icon: Icon }) => {
              const active = isActive(href, location.pathname)
              return (
                <button
                  key={href}
                  type="button"
                  onClick={() => closeAndNavigate(href)}
                  className={cn(
                    'flex flex-col items-center gap-2 rounded-2xl py-4 text-xs font-medium transition-colors',
                    active
                      ? 'bg-primary/10 text-primary'
                      : 'bg-muted text-foreground hover:bg-accent',
                  )}
                >
                  <Icon className="size-5 shrink-0" aria-hidden />
                  {label}
                </button>
              )
            })}
          </div>

          <div className="mt-3 mx-4 border-t border-border" />
          <button
            type="button"
            onClick={() => { setDrawerOpen(false); logout() }}
            className="flex items-center gap-3 mx-4 my-2 px-3 py-2.5 rounded-xl text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground transition-colors w-[calc(100%-2rem)]"
          >
            <Avatar className="size-6 shrink-0">
              {user?.avatarUrl && <AvatarImage src={user.avatarUrl} alt={displayName} />}
              <AvatarFallback className="text-xs bg-primary/10 text-primary font-semibold">
                {initials}
              </AvatarFallback>
            </Avatar>
            <span className="flex-1 truncate text-left">{displayName}</span>
            <LogOutIcon className="size-4 shrink-0 opacity-50" aria-hidden />
          </button>
        </DrawerPopup>
      </Drawer>
    </>
  )
}
