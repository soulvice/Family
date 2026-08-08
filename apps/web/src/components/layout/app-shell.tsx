import { useEffect } from 'react'
import { Link, Outlet, useLocation } from 'react-router'
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'
import { ToastProvider, AnchoredToastProvider } from '@/components/ui/toast'
import { ThemeToggle } from '@/components/theme-toggle'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { AppSidebar } from './sidebar-nav'
import { MobileNav } from './mobile-nav'
import { useAuth } from '@/contexts/auth-context'

const PAGE_TITLES: Record<string, string> = {
  '/': 'Home',
  '/calendar': 'Calendar',
  '/chores': 'Chores',
  '/reminders': 'Reminders',
  '/photos': 'Photos',
  '/health': 'Health',
  '/leaderboard': 'Leaderboard',
  '/files': 'Files',
  '/family': 'Family',
  '/settings': 'Settings',
  '/members': 'Profile',
}

function getPageTitle(pathname: string): string {
  if (PAGE_TITLES[pathname]) return PAGE_TITLES[pathname]
  for (const [route, title] of Object.entries(PAGE_TITLES)) {
    if (route !== '/' && pathname.startsWith(route)) return title
  }
  return 'Family'
}

export function AppShell() {
  const location = useLocation()
  const { user } = useAuth()

  const pageTitle = getPageTitle(location.pathname)
  const displayName = user?.memberships?.[0]?.alias ?? user?.displayName ?? ''
  const initials = displayName.split(' ').map((n: string) => n[0]).join('').toUpperCase().slice(0, 2) || '?'

  // Tablet (800–1024 px) starts with the sidebar collapsed to icons; desktop starts expanded.
  const defaultOpen = typeof window !== 'undefined' ? window.innerWidth >= 1024 : true

  useEffect(() => {
    // CSS custom properties containing env() are lazy — the env() call is
    // re-evaluated at the element that uses var(), not at :root where we defined
    // the variable. On iOS standalone, env() inside position:fixed returns 0.
    // Fix: measure via a position:absolute element (in-flow, not fixed) and
    // write the resolved pixel value back so fixed elements get a literal number.
    function measureSafeAreas() {
      const el = document.createElement('div')
      el.style.cssText = [
        'position:absolute', 'top:0', 'left:0', 'width:0', 'height:0',
        'visibility:hidden', 'pointer-events:none',
        'padding-top:env(safe-area-inset-top,0px)',
        'padding-bottom:env(safe-area-inset-bottom,0px)',
      ].join(';')
      document.documentElement.appendChild(el)
      const cs = getComputedStyle(el)
      document.documentElement.style.setProperty('--safe-area-top', cs.paddingTop)
      document.documentElement.style.setProperty('--safe-area-bottom', cs.paddingBottom)
      el.remove()
    }

    measureSafeAreas()
    window.visualViewport?.addEventListener('resize', measureSafeAreas)
    return () => window.visualViewport?.removeEventListener('resize', measureSafeAreas)
  }, [])

  return (
    <ToastProvider>
      <AnchoredToastProvider>
        <SidebarProvider style={{ height: '100dvh' }} defaultOpen={defaultOpen}>
          <AppSidebar />
          <SidebarInset className="min-w-0 overflow-hidden">

            <header
              className="flex shrink-0 items-end border-b bg-sidebar px-4 md:bg-transparent"
              style={{ paddingTop: 'var(--safe-area-top)' }}
            >
              <div className="flex h-12 w-full items-center gap-2">
                <SidebarTrigger className="hidden md:flex" />
                <span className="font-semibold text-sm md:hidden">{pageTitle}</span>

                <div className="ml-auto flex items-center gap-1">
                  <ThemeToggle />

                  <Link
                    to="/settings"
                    className="md:hidden ml-1 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    aria-label="Settings"
                  >
                    <Avatar className="size-7">
                      {user?.avatarUrl && <AvatarImage src={user.avatarUrl} alt={displayName} />}
                      <AvatarFallback className="text-[10px] bg-primary/10 text-primary font-semibold">
                        {initials}
                      </AvatarFallback>
                    </Avatar>
                  </Link>
                </div>
              </div>
            </header>

            {/*
             * On mobile the MobileNav is position:fixed so we pad the bottom by
             * nav height (64px / h-16) + safe-area-inset-bottom so content is
             * never hidden behind it. On desktop the nav is hidden and pb-6 applies.
             */}
            <main
              className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 pt-4 pb-6 sm:px-6 sm:pt-6"
              style={{ overscrollBehavior: 'contain' }}
            >
              <Outlet />
            </main>

            {/* In-flow nav — env(safe-area-inset-bottom) works correctly on
                in-flow elements; position:fixed bottom:0 cannot reach the
                physical screen edge in iOS standalone mode */}
            <MobileNav />

          </SidebarInset>
        </SidebarProvider>

      </AnchoredToastProvider>
    </ToastProvider>
  )
}
