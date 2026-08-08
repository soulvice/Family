import { db } from '@family/db'
import type { DatabaseSync } from 'node:sqlite'
import type { DbUser } from '@family/db'
import { verifyAccessToken } from './auth/jwt.js'

export const REFRESH_COOKIE = 'family_rt'
const COOKIE_MAX_AGE = 7 * 24 * 60 * 60 // 7 days in seconds

export interface Context {
  db: DatabaseSync
  user: DbUser | null
  refreshTokenCookie: string | null
  setCookie: (value: string) => void
}

export function parseCookieHeader(header: string | null, name: string): string | null {
  if (!header) return null
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq === -1) continue
    const k = part.slice(0, eq).trim()
    if (k === name) return decodeURIComponent(part.slice(eq + 1).trim())
  }
  return null
}

export function makeRefreshCookie(token: string): string {
  return `${REFRESH_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${COOKIE_MAX_AGE}`
}

// Returns two Set-Cookie directives: clears both the current path and old Path=/graphql sessions.
export function clearRefreshCookies(): string[] {
  return [
    `${REFRESH_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`,
    `${REFRESH_COOKIE}=; HttpOnly; SameSite=Strict; Path=/graphql; Max-Age=0`,
  ]
}

export async function createWsContext(bearerToken?: string): Promise<Context> {
  let user: DbUser | null = null
  if (bearerToken?.startsWith('Bearer ')) {
    try {
      const payload = verifyAccessToken(bearerToken.slice(7))
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.userId) as unknown as DbUser | null
    } catch { /* invalid/expired token */ }
  }
  return { db, user, refreshTokenCookie: null, setCookie: () => {} }
}

export async function createContext(request: Request, cookieJar: string[] = []): Promise<Context> {
  const authHeader = request.headers.get('authorization')
  let user: DbUser | null = null

  if (authHeader?.startsWith('Bearer ')) {
    try {
      const token = authHeader.slice(7)
      const payload = verifyAccessToken(token)
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.userId) as unknown as DbUser | null
    } catch {
      // invalid/expired token — proceed as anonymous
    }
  }

  const refreshTokenCookie = parseCookieHeader(request.headers.get('cookie'), REFRESH_COOKIE)

  return {
    db,
    user,
    refreshTokenCookie,
    setCookie: (value: string) => cookieJar.push(value),
  }
}
