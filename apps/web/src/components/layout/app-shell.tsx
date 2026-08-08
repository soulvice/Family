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

  return (
    <ToastProvider>
      <AnchoredToastProvider>
        {/*
         * position:fixed + inset:0 anchors the layout to the exact viewport edges
         * regardless of iOS unit quirks (dvh vs svh), rubber-banding, or the
         * component's own min-h-svh class — nothing can make it taller than the
         * visible screen. Safe-area insets still work inside.
         */}
        <SidebarProvider style={{ position: 'fixed', inset: 0 }} defaultOpen={defaultOpen}>
          <AppSidebar />
          <SidebarInset className="min-w-0 overflow-hidden">

            <header
              className="flex shrink-0 items-end border-b bg-sidebar px-4 md:bg-transparent"
              style={{ paddingTop: 'env(safe-area-inset-top)' }}
            >
              <div className="flex h-12 w-full items-center gap-2">
                {/* Desktop: toggle the sidebar */}
                <SidebarTrigger className="hidden md:flex" />

                {/* Mobile: current page name */}
                <span className="font-semibold text-sm md:hidden">{pageTitle}</span>

                <div className="ml-auto flex items-center gap-1">
                  <ThemeToggle />

                  {/* Mobile: avatar shortcut to Settings */}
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
             * min-h-0 lets flex shrink this below content height so it doesn't grow
             * the document. overflow-y-auto makes it the scroll container, not the page.
             * No bottom padding needed — MobileNav is a real flex sibling below.
             */}
            <main
              className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 pt-4 sm:px-6 sm:pt-6 pb-4 md:pb-6"
              style={{ overscrollBehavior: 'contain' }}
            >
              <Outlet />
            </main>

            {/*
             * MobileNav is a flex child of SidebarInset, not position:fixed.
             * iOS Safari's visual-viewport shifts (browser chrome, keyboard, scroll
             * lock, dvh recalculation) only move position:fixed elements. An in-flow
             * flex child anchored to a 100dvh parent cannot move.
             * The Drawer inside renders into a portal so it is unaffected by this
             * component's position in the tree.
             */}
            <MobileNav />

          </SidebarInset>
        </SidebarProvider>
      </AnchoredToastProvider>
    </ToastProvider>
  )
}
