import { Component, type ReactNode, type ErrorInfo } from 'react'
import { RouterProvider } from 'react-router'
import { Provider as UrqlProvider } from 'urql'
import { urqlClient } from '@/lib/urql'
import { AuthProvider } from '@/contexts/auth-context'
import { ThemeProvider } from '@/contexts/theme-context'
import { TimezoneProvider } from '@/contexts/timezone-context'
import { router } from '@/router'
import { initLogger, logger } from '@/lib/logger'

// Initialize logger once at startup
initLogger()
logger.info('App started')

class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    logger.error('React render error', {
      message: error.message,
      stack: error.stack,
      componentStack: info.componentStack,
    })
  }

  render() {
    if (this.state.error) {
      const err = this.state.error as Error
      return (
        <div className="flex h-screen flex-col items-center justify-center gap-4 p-6 text-center">
          <span className="text-5xl font-bold text-muted-foreground">500</span>
          <h1 className="text-2xl font-semibold">Something went wrong</h1>
          <p className="max-w-sm text-sm text-muted-foreground">{err.message}</p>
          <button
            className="rounded bg-primary px-4 py-2 text-sm text-primary-foreground"
            onClick={() => { this.setState({ error: null }); window.location.href = '/' }}
          >
            Reload app
          </button>
        </div>
      )
    }
    return this.state.error === null ? this.props.children : null
  }
}

export function App() {
  return (
    <AppErrorBoundary>
      <ThemeProvider>
        <UrqlProvider value={urqlClient}>
          <AuthProvider>
            <TimezoneProvider>
              <RouterProvider router={router} />
            </TimezoneProvider>
          </AuthProvider>
        </UrqlProvider>
      </ThemeProvider>
    </AppErrorBoundary>
  )
}
