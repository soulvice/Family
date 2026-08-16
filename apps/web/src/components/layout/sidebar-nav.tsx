import { Link, useLocation } from 'react-router'
import {
  CalendarDaysIcon,
  CheckSquareIcon,
  HomeIcon,
  ImagesIcon,
  ListTodoIcon,
  SettingsIcon,
  TrophyIcon,
  UsersIcon,
  FileIcon,
  ActivityIcon,
  NotebookPenIcon,
} from 'lucide-react'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from '@/components/ui/sidebar'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { useAuth } from '@/contexts/auth-context'

const navItems = [
  { label: 'Dashboard', href: '/', icon: HomeIcon },
  { label: 'Calendar', href: '/calendar', icon: CalendarDaysIcon },
  { label: 'Chores', href: '/chores', icon: CheckSquareIcon },
  { label: 'Notes', href: '/notes', icon: NotebookPenIcon },
  { label: 'Reminders', href: '/reminders', icon: ListTodoIcon },
  { label: 'Photos', href: '/photos', icon: ImagesIcon },
  { label: 'Health', href: '/health', icon: ActivityIcon },
  { label: 'Leaderboard', href: '/leaderboard', icon: TrophyIcon },
  { label: 'Files', href: '/files', icon: FileIcon },
  { label: 'Family', href: '/family', icon: UsersIcon },
]

export function AppSidebar() {
  const { user, logout } = useAuth()
  const location = useLocation()

  const effectiveName = user?.memberships?.[0]?.alias ?? user?.displayName
  const initials = effectiveName
    ?.split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2) ?? '?'

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="px-4 py-5 group-data-[collapsible=icon]:p-2">
        <div className="flex items-center gap-2 group-data-[collapsible=icon]:justify-center">
          <div className="flex shrink-0 size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground text-sm font-bold">
            F
          </div>
          <span className="text-base font-semibold group-data-[collapsible=icon]:hidden">Family</span>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Navigation</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {navItems.map(({ label, href, icon: Icon }) => (
                <SidebarMenuItem key={href}>
                  <SidebarMenuButton
                    render={<Link to={href} />}
                    isActive={
                      href === '/'
                        ? location.pathname === '/'
                        : location.pathname.startsWith(href)
                    }
                  >
                    <Icon aria-hidden="true" className="size-4" />
                    {label}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              render={<Link to="/settings" />}
              isActive={location.pathname.startsWith('/settings')}
            >
              <SettingsIcon aria-hidden="true" className="size-4" />
              Settings
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              className="h-auto py-2 group-data-[collapsible=icon]:justify-center"
              onClick={logout}
              aria-label="Sign out"
            >
              <Avatar className="size-7 shrink-0">
                {user?.avatarUrl && <AvatarImage src={user.avatarUrl} alt={user.displayName} />}
                <AvatarFallback className="text-xs">{initials}</AvatarFallback>
              </Avatar>
              <div className="flex flex-col text-left leading-tight group-data-[collapsible=icon]:hidden">
                <span className="truncate text-sm font-medium">{effectiveName}</span>
                {user?.email && (
                  <span className="truncate text-xs text-muted-foreground">{user.email}</span>
                )}
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  )
}
