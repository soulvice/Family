import { useEffect, useState } from 'react'
import { createBrowserRouter, Navigate, Outlet, useLocation, useSearchParams } from 'react-router'
import { logger } from '@/lib/logger'
import { useAuth } from '@/contexts/auth-context'
import { AppShell } from '@/components/layout/app-shell'
import { RouteErrorBoundary } from '@/components/route-error-boundary'
import { ToastProvider, AnchoredToastProvider } from '@/components/ui/toast'
import { Spinner } from '@/components/ui/spinner'
import { IS_SETUP_QUERY } from '@/lib/gql'

const API_URL = import.meta.env.VITE_API_URL ?? '/graphql'

async function checkIsSetup(): Promise<boolean> {
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: IS_SETUP_QUERY }),
    })
    const { data } = await res.json() as { data?: { isSetup?: boolean } }
    return data?.isSetup ?? false
  } catch {
    return false
  }
}

// ─── Coming soon placeholder ──────────────────────────────────────────────────

function ComingSoonPage() {
  const location = useLocation()
  const name = location.pathname.replace('/', '').replace(/-/g, ' ')
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
      <span className="text-4xl">🚧</span>
      <h1 className="text-xl font-semibold capitalize">{name || 'Page'}</h1>
      <p className="text-sm text-muted-foreground">This section is coming soon.</p>
    </div>
  )
}

// Pages
import { LoginPage } from '@/pages/login'
import { RegisterPage } from '@/pages/register'
import { CreateFamilyPage } from '@/pages/onboarding/create-family'
import { InviteMembersPage } from '@/pages/onboarding/invite-members'
import { DashboardPage } from '@/pages/dashboard'
import { CalendarPage } from '@/pages/calendar'
import { RemindersPage } from '@/pages/reminders'
import { ChoresPage } from '@/pages/chores'
import { SettingsLayout, SettingsIndexRoute } from '@/pages/settings/index'
import { FamilySettingsPage } from '@/pages/settings/family'
import { LocaleSettingsPage } from '@/pages/settings/locale'
import { AppearanceSettingsPage } from '@/pages/settings/appearance'
import { CalendarsSettingsPage } from '@/pages/settings/calendars'
import { S3SettingsPage } from '@/pages/settings/s3'
import { ImmichSettingsPage } from '@/pages/settings/immich'
import { LogsSettingsPage } from '@/pages/settings/logs'
import { EmailSettingsPage } from '@/pages/settings/email'
import { PhotosPage } from '@/pages/photos'
import { MemberProfilePage } from '@/pages/member-profile'
import { HealthPage } from '@/pages/health'
import { FilesPage } from '@/pages/files'
import { SharePage } from '@/pages/share'
import { NotesPage } from '@/pages/notes'

function AuthGate() {
  const { user, loading } = useAuth()
  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Spinner className="size-8" />
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace />
  return <Outlet />
}

function GuestGate() {
  const { user, loading } = useAuth()
  const [searchParams] = useSearchParams()
  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Spinner className="size-8" />
      </div>
    )
  }
  if (user) return <Navigate to={searchParams.get('next') ?? '/'} replace />
  return (
    <ToastProvider>
      <AnchoredToastProvider>
        <Outlet />
      </AnchoredToastProvider>
    </ToastProvider>
  )
}

// Allows access only when no users exist yet (first-time setup).
// Once the system has accounts, redirect to login.
function SetupGate() {
  const { user, loading: authLoading } = useAuth()
  const [isSetup, setIsSetup] = useState<boolean | null>(null)

  useEffect(() => {
    checkIsSetup().then(setIsSetup)
  }, [])

  if (authLoading || isSetup === null) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Spinner className="size-8" />
      </div>
    )
  }
  if (user || isSetup) return <Navigate to="/login" replace />
  return (
    <ToastProvider>
      <AnchoredToastProvider>
        <Outlet />
      </AnchoredToastProvider>
    </ToastProvider>
  )
}

function OnboardingGate() {
  const { user, loading } = useAuth()
  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Spinner className="size-8" />
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace />
  return (
    <ToastProvider>
      <AnchoredToastProvider>
        <Outlet />
      </AnchoredToastProvider>
    </ToastProvider>
  )
}

export const router = createBrowserRouter([
  // Public routes — no auth required
  { path: '/share/:shortId', element: <SharePage />, errorElement: <RouteErrorBoundary /> },
  {
    element: <GuestGate />,
    errorElement: <RouteErrorBoundary />,
    children: [
      { path: '/login', element: <LoginPage /> },
    ],
  },
  {
    element: <SetupGate />,
    errorElement: <RouteErrorBoundary />,
    children: [
      { path: '/register', element: <RegisterPage /> },
    ],
  },
  {
    element: <OnboardingGate />,
    errorElement: <RouteErrorBoundary />,
    children: [
      { path: '/onboarding/family', element: <CreateFamilyPage /> },
      { path: '/onboarding/invite', element: <InviteMembersPage /> },
    ],
  },
  {
    element: <AuthGate />,
    errorElement: <RouteErrorBoundary />,
    children: [
      {
        element: <AppShell />,
        errorElement: <RouteErrorBoundary />,
        children: [
          { path: '/', element: <DashboardPage /> },
          { path: '/calendar', element: <CalendarPage /> },
          { path: '/chores', element: <ChoresPage /> },
          { path: '/reminders', element: <RemindersPage /> },
          { path: '/photos', element: <PhotosPage /> },
          { path: '/health', element: <HealthPage /> },
          { path: '/files', element: <FilesPage /> },
          { path: '/notes', element: <NotesPage /> },
          { path: '/members/:memberId', element: <MemberProfilePage /> },
          {
            path: '/settings',
            element: <SettingsLayout />,
            children: [
              { index: true, element: <SettingsIndexRoute /> },
              { path: 'family', element: <FamilySettingsPage /> },
              { path: 'locale', element: <LocaleSettingsPage /> },
              { path: 'appearance', element: <AppearanceSettingsPage /> },
              { path: 'calendars', element: <CalendarsSettingsPage /> },
              { path: 'storage', element: <S3SettingsPage /> },
              { path: 'immich', element: <ImmichSettingsPage /> },
              { path: 'email', element: <EmailSettingsPage /> },
              { path: 'logs', element: <LogsSettingsPage /> },
            ],
          },
          { path: '*', element: <ComingSoonPage /> },
        ],
      },
    ],
  },
])

router.subscribe((state) => {
  if (state.navigation.state === 'idle' && state.location) {
    logger.info('Navigation', { path: state.location.pathname })
  }
})
