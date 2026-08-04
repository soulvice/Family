import { createContext, useContext, useMemo } from 'react'
import { useAuth } from './auth-context'

interface TimezoneContextValue {
  timezone: string
}

const TimezoneContext = createContext<TimezoneContextValue>({
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
})

export function TimezoneProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()

  const timezone = useMemo(
    () => user?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    [user?.timezone],
  )

  const value = useMemo(() => ({ timezone }), [timezone])

  return <TimezoneContext.Provider value={value}>{children}</TimezoneContext.Provider>
}

export function useTimezone() {
  return useContext(TimezoneContext).timezone
}
