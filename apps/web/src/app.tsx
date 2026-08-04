import { RouterProvider } from 'react-router'
import { Provider as UrqlProvider } from 'urql'
import { urqlClient } from '@/lib/urql'
import { AuthProvider } from '@/contexts/auth-context'
import { ThemeProvider } from '@/contexts/theme-context'
import { TimezoneProvider } from '@/contexts/timezone-context'
import { router } from '@/router'

export function App() {
  return (
    <ThemeProvider>
      <UrqlProvider value={urqlClient}>
        <AuthProvider>
          <TimezoneProvider>
            <RouterProvider router={router} />
          </TimezoneProvider>
        </AuthProvider>
      </UrqlProvider>
    </ThemeProvider>
  )
}
