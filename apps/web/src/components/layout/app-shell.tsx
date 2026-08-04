import { Outlet } from 'react-router'
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'
import { ToastProvider, AnchoredToastProvider } from '@/components/ui/toast'
import { ThemeToggle } from '@/components/theme-toggle'
import { AppSidebar } from './sidebar-nav'

export function AppShell() {
  return (
    <ToastProvider>
      <AnchoredToastProvider>
        <SidebarProvider>
          <AppSidebar />
          <SidebarInset>
            <header className="flex h-12 items-center gap-2 border-b px-4">
              <SidebarTrigger />
              <div className="ml-auto">
                <ThemeToggle />
              </div>
            </header>
            <main className="flex-1 overflow-auto p-6">
              <Outlet />
            </main>
          </SidebarInset>
        </SidebarProvider>
      </AnchoredToastProvider>
    </ToastProvider>
  )
}
