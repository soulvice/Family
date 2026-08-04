import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { urqlClient } from '@/lib/urql'
import { clearTokens, setAccessToken } from '@/lib/auth'
import {
  LOGIN_MUTATION,
  LOGIN_BY_ID_MUTATION,
  LOGIN_WITH_PIN_MUTATION,
  LOGOUT_MUTATION,
  ME_QUERY,
  REFRESH_TOKEN_MUTATION,
  REGISTER_MUTATION,
  type GqlUser,
} from '@/lib/gql'

interface AuthState {
  user: GqlUser | null
  loading: boolean
}

interface AuthContextValue extends AuthState {
  login: (email: string, password: string) => Promise<void>
  loginById: (userId: string, password: string) => Promise<void>
  loginWithPin: (userId: string, pin: string) => Promise<void>
  register: (email: string, password: string, displayName: string) => Promise<void>
  logout: () => Promise<void>
  refetchUser: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({ user: null, loading: true })

  const fetchUser = useCallback(async () => {
    const result = await urqlClient.query(ME_QUERY, {}, { requestPolicy: 'network-only' }).toPromise()
    setState({ user: result.data?.me ?? null, loading: false })
  }, [])

  // On mount, attempt session restore via the httpOnly refresh-token cookie.
  // The refresh mutation reads the cookie server-side — no token needed from JS.
  useEffect(() => {
    urqlClient
      .mutation(REFRESH_TOKEN_MUTATION, {})
      .toPromise()
      .then((result) => {
        if (result.data?.refreshToken) {
          setAccessToken(result.data.refreshToken.accessToken)
          setState({ user: result.data.refreshToken.user, loading: false })
        } else {
          setState({ user: null, loading: false })
        }
      })
      .catch(() => setState({ user: null, loading: false }))
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    const result = await urqlClient.mutation(LOGIN_MUTATION, { email, password }).toPromise()
    if (result.error || !result.data?.login)
      throw new Error(result.error?.graphQLErrors[0]?.message ?? 'Login failed')
    setAccessToken(result.data.login.accessToken)
    setState({ user: result.data.login.user, loading: false })
  }, [])

  const loginById = useCallback(async (userId: string, password: string) => {
    const result = await urqlClient.mutation(LOGIN_BY_ID_MUTATION, { userId, password }).toPromise()
    if (result.error || !result.data?.loginById)
      throw new Error(result.error?.graphQLErrors[0]?.message ?? 'Login failed')
    setAccessToken(result.data.loginById.accessToken)
    setState({ user: result.data.loginById.user, loading: false })
  }, [])

  const loginWithPin = useCallback(async (userId: string, pin: string) => {
    const result = await urqlClient.mutation(LOGIN_WITH_PIN_MUTATION, { userId, pin }).toPromise()
    if (result.error || !result.data?.loginWithPin)
      throw new Error(result.error?.graphQLErrors[0]?.message ?? 'Login failed')
    setAccessToken(result.data.loginWithPin.accessToken)
    setState({ user: result.data.loginWithPin.user, loading: false })
  }, [])

  const register = useCallback(async (email: string, password: string, displayName: string) => {
    const result = await urqlClient
      .mutation(REGISTER_MUTATION, { email, password, displayName })
      .toPromise()
    if (result.error || !result.data?.register)
      throw new Error(result.error?.graphQLErrors[0]?.message ?? 'Registration failed')
    setAccessToken(result.data.register.accessToken)
    setState({ user: result.data.register.user, loading: false })
  }, [])

  const logout = useCallback(async () => {
    await urqlClient.mutation(LOGOUT_MUTATION, {}).toPromise().catch(() => {})
    clearTokens()
    setState({ user: null, loading: false })
  }, [])

  const value = useMemo(
    () => ({ ...state, login, loginById, loginWithPin, register, logout, refetchUser: fetchUser }),
    [state, login, loginById, loginWithPin, register, logout, fetchUser],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
