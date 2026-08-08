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
  const defaultOpen = typeof window !== 'undefined' ? window.innerWidth >= 1024 : true

  useEffect(() => {
    // Measure safe-area-inset-top via a position:absolute probe and write the
    // resolved pixel value to --safe-area-top. Using a CSS var that contains
    // env() would re-evaluate env() lazily at the element that uses var(); on
    // some iOS versions this gives wrong values for elements near the viewport
    // edge. Storing the literal pixel value avoids that.
    function measureSafeAreaTop() {
      const probe = document.createElement('div')
      probe.style.cssText =
        'position:absolute;top:0;left:0;width:0;height:0;' +
        'visibility:hidden;pointer-events:none;' +
        'padding-top:env(safe-area-inset-top,0px)'
      document.documentElement.appendChild(probe)
      document.documentElement.style.setProperty(
        '--safe-area-top',
        getComputedStyle(probe).paddingTop,
      )
      probe.remove()
    }

    measureSafeAreaTop()
    window.visualViewport?.addEventListener('resize', measureSafeAreaTop)
    return () => window.visualViewport?.removeEventListener('resize', measureSafeAreaTop)
  }, [])

  return (
    <ToastProvider>
      <AnchoredToastProvider>
        {/*
         * SidebarProvider is constrained to exactly the viewport height so that
         * the flex children (header + scrollable main) fill it precisely.
         * overflow:hidden keeps the inner scroll from leaking.
         */}
        <SidebarProvider
          style={{ height: '100dvh', overflow: 'hidden' }}
          defaultOpen={defaultOpen}
        >
          <AppSidebar />
          <SidebarInset className="flex flex-col min-w-0 overflow-hidden">

            {/*
             * Header extends behind the status bar on iOS via padding-top.
             * --safe-area-top is written as a literal pixel value by the
             * useEffect above so it works correctly on position:sticky/fixed
             * elements in all iOS modes.
             */}
            <header
              className="flex shrink-0 items-end border-b bg-sidebar px-4 md:bg-transparent"
              style={{ paddingTop: 'var(--safe-area-top, env(safe-area-inset-top))' }}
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
             * Scrollable content area. On mobile the bottom padding reserves
             * space for the fixed nav bar (4rem) plus the home-indicator safe
             * area — env() is evaluated directly here (in-flow element) so it
             * always resolves correctly. On md+ the nav is hidden so we fall
             * back to standard 1.5rem padding.
             */}
            <main
              className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 pt-4 sm:px-6 sm:pt-6 app-main-scroll"
              style={{ overscrollBehavior: 'contain' }}
            >
              <Outlet />
            </main>

          </SidebarInset>
        </SidebarProvider>

        {/*
         * MobileNav lives outside SidebarProvider because it is position:fixed
         * and does not participate in the flex layout. Placing it outside avoids
         * any z-index stacking context issues from SidebarInset's overflow:hidden.
         */}
        <MobileNav />
      </AnchoredToastProvider>
    </ToastProvider>
  )
}
