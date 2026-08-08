import { GraphQLError } from 'graphql'
import { hashPassword, verifyPassword } from '../../auth/password.js'
import { signAccessToken, signRefreshToken } from '../../auth/jwt.js'
import { makeRefreshCookie, clearRefreshCookies } from '../../context.js'
import type { Context } from '../../context.js'
import type { DbUser, DbRefreshToken } from '@family/db'

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000

function requireAuth(ctx: Context): DbUser {
  if (!ctx.user) throw new GraphQLError('Unauthorized', { extensions: { code: 'UNAUTHORIZED' } })
  return ctx.user
}

function requireOwner(ctx: Context): DbUser {
  const user = requireAuth(ctx)
  const isOwner = ctx.db
    .prepare("SELECT id FROM family_members WHERE user_id = ? AND role = 'OWNER' LIMIT 1")
    .get(user.id)
  if (!isOwner)
    throw new GraphQLError('Only family owners can perform this action', {
      extensions: { code: 'FORBIDDEN' },
    })
  return user
}

async function issueTokens(userId: string, ctx: Context): Promise<{ accessToken: string; user: DbUser }> {
  const user = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as DbUser
  const accessToken = signAccessToken({ userId })
  const refreshToken = signRefreshToken({ userId })
  const expiresAt = new Date(Date.now() + REFRESH_TTL_MS).toISOString()
  ctx.db
    .prepare('INSERT INTO refresh_tokens (id, token, user_id, expires_at) VALUES (?, ?, ?, ?)')
    .run(crypto.randomUUID(), refreshToken, userId, expiresAt)
  ctx.setCookie(makeRefreshCookie(refreshToken))
  return { accessToken, user }
}

function isSetupComplete(ctx: Context): boolean {
  const row = ctx.db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }
  return row.c > 0
}

export const authResolvers = {
  Query: {
    me: (_: unknown, __: unknown, ctx: Context) => ctx.user,

    isSetup: (_: unknown, __: unknown, ctx: Context) => isSetupComplete(ctx),

    publicMembers: async (_: unknown, __: unknown, ctx: Context) => {
      const rows = ctx.db.prepare('SELECT id, display_name, avatar_url, accent_color, pin_hash FROM users').all() as unknown as Array<{
        id: string
        display_name: string
        avatar_url: string | null
        accent_color: string
        pin_hash: string | null
      }>
      return rows.map((r) => ({
        id: r.id,
        displayName: r.display_name,
        avatarUrl: r.avatar_url ? `/asset/avatar/${r.id}` : null,
        accentColor: r.accent_color,
        pinSet: r.pin_hash !== null,
      }))
    },
  },

  User: {
    displayName: (r: DbUser) => r.display_name,
    avatarUrl: (r: DbUser) => r.avatar_url ? `/asset/avatar/${r.id}` : null,
    accentColor: (r: DbUser) => r.accent_color,
    pinSet: (r: DbUser) => r.pin_hash !== null,
    timezone: (r: DbUser) => r.timezone,
    birthday: (r: DbUser) => r.birthday ?? null,
    createdAt: (r: DbUser) => r.created_at,
    memberships: (r: DbUser, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM family_members WHERE user_id = ?').all(r.id),
  },

  Mutation: {
    register: async (
      _: unknown,
      { input }: { input: { email: string; password: string; displayName: string } },
      ctx: Context,
    ) => {
      if (isSetupComplete(ctx))
        throw new GraphQLError('Registration is closed — ask your admin to create an account', {
          extensions: { code: 'SETUP_COMPLETE' },
        })
      const existing = ctx.db.prepare('SELECT id FROM users WHERE email = ?').get(input.email)
      if (existing) throw new GraphQLError('Email already in use', { extensions: { code: 'EMAIL_IN_USE' } })

      const id = crypto.randomUUID()
      const passwordHash = await hashPassword(input.password)
      ctx.db
        .prepare('INSERT INTO users (id, email, password_hash, display_name) VALUES (?, ?, ?, ?)')
        .run(id, input.email, passwordHash, input.displayName)

      return issueTokens(id, ctx)
    },

    createFamilyMember: async (
      _: unknown,
      {
        familyId,
        displayName,
        email,
        pin,
        role,
        accentColor,
        birthday,
      }: {
        familyId: string
        displayName: string
        email?: string | null
        pin: string
        role?: string | null
        accentColor?: string | null
        birthday?: string | null
      },
      ctx: Context,
    ) => {
      requireOwner(ctx)

      if (!/^\d{4,6}$/.test(pin))
        throw new GraphQLError('PIN must be 4–6 digits', { extensions: { code: 'INVALID_INPUT' } })

      if (email) {
        const existing = ctx.db.prepare('SELECT id FROM users WHERE email = ?').get(email)
        if (existing) throw new GraphQLError('Email already in use', { extensions: { code: 'EMAIL_IN_USE' } })
      }

      const family = ctx.db.prepare('SELECT id FROM families WHERE id = ?').get(familyId)
      if (!family) throw new GraphQLError('Family not found', { extensions: { code: 'NOT_FOUND' } })

      const userId = crypto.randomUUID()
      // password_hash is NOT NULL in DB; use an unusable random hash since members log in via PIN
      const unusablePasswordHash = await hashPassword(crypto.randomUUID())
      const pinHash = await hashPassword(pin)
      ctx.db
        .prepare('INSERT INTO users (id, email, password_hash, pin_hash, display_name, accent_color, birthday) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(userId, email ?? null, unusablePasswordHash, pinHash, displayName, accentColor ?? '#6366f1', birthday ?? null)

      const memberId = crypto.randomUUID()
      ctx.db
        .prepare('INSERT INTO family_members (id, family_id, user_id, role) VALUES (?, ?, ?, ?)')
        .run(memberId, familyId, userId, role ?? 'CHILD')

      // Personal calendar for the new member
      ctx.db
        .prepare('INSERT INTO calendars (id, family_id, owner_id, name, color, cal_dav_uid) VALUES (?, ?, ?, ?, ?, ?)')
        .run(crypto.randomUUID(), familyId, userId, 'Personal', '#10B981', crypto.randomUUID())

      return ctx.db.prepare('SELECT * FROM family_members WHERE id = ?').get(memberId)
    },

    adminUpdateUser: async (
      _: unknown,
      { userId, displayName, email, accentColor, birthday }: { userId: string; displayName?: string; email?: string | null; accentColor?: string; birthday?: string | null },
      ctx: Context,
    ) => {
      requireOwner(ctx)

      const target = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as DbUser | null
      if (!target) throw new GraphQLError('User not found', { extensions: { code: 'NOT_FOUND' } })

      if (displayName !== undefined)
        ctx.db.prepare("UPDATE users SET display_name = ?, updated_at = datetime('now') WHERE id = ?").run(displayName, userId)
      if (email !== undefined) {
        if (email) {
          const conflict = ctx.db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(email, userId)
          if (conflict) throw new GraphQLError('Email already in use', { extensions: { code: 'EMAIL_IN_USE' } })
        }
        ctx.db.prepare("UPDATE users SET email = ?, updated_at = datetime('now') WHERE id = ?").run(email ?? null, userId)
      }
      if (accentColor !== undefined)
        ctx.db.prepare("UPDATE users SET accent_color = ?, updated_at = datetime('now') WHERE id = ?").run(accentColor, userId)
      if (birthday !== undefined)
        ctx.db.prepare("UPDATE users SET birthday = ?, updated_at = datetime('now') WHERE id = ?").run(birthday ?? null, userId)

      return ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(userId)
    },

    adminResetPassword: async (
      _: unknown,
      { userId, password }: { userId: string; password: string },
      ctx: Context,
    ) => {
      requireOwner(ctx)
      const target = ctx.db.prepare('SELECT id FROM users WHERE id = ?').get(userId)
      if (!target) throw new GraphQLError('User not found', { extensions: { code: 'NOT_FOUND' } })
      const hash = await hashPassword(password)
      ctx.db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(hash, userId)
      return true
    },

    adminResetPin: async (
      _: unknown,
      { userId, pin }: { userId: string; pin?: string | null },
      ctx: Context,
    ) => {
      requireOwner(ctx)
      const target = ctx.db.prepare('SELECT id FROM users WHERE id = ?').get(userId)
      if (!target) throw new GraphQLError('User not found', { extensions: { code: 'NOT_FOUND' } })
      if (pin == null) {
        ctx.db.prepare('UPDATE users SET pin_hash = NULL WHERE id = ?').run(userId)
      } else {
        if (!/^\d{4,6}$/.test(pin))
          throw new GraphQLError('PIN must be 4–8 digits', { extensions: { code: 'INVALID_INPUT' } })
        const hash = await hashPassword(pin)
        ctx.db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(hash, userId)
      }
      return true
    },

    login: async (
      _: unknown,
      { input }: { input: { email: string; password: string } },
      ctx: Context,
    ) => {
      const user = ctx.db.prepare('SELECT * FROM users WHERE email = ?').get(input.email) as unknown as DbUser | null
      const valid = user ? await verifyPassword(input.password, user.password_hash) : false
      if (!user || !valid)
        throw new GraphQLError('Invalid credentials', { extensions: { code: 'INVALID_CREDENTIALS' } })

      return issueTokens(user.id, ctx)
    },

    loginById: async (
      _: unknown,
      { userId, password }: { userId: string; password: string },
      ctx: Context,
    ) => {
      const user = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as DbUser | null
      const valid = user ? await verifyPassword(password, user.password_hash) : false
      if (!user || !valid)
        throw new GraphQLError('Invalid credentials', { extensions: { code: 'INVALID_CREDENTIALS' } })

      return issueTokens(user.id, ctx)
    },

    loginWithPin: async (
      _: unknown,
      { userId, pin }: { userId: string; pin: string },
      ctx: Context,
    ) => {
      const user = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as DbUser | null
      if (!user || !user.pin_hash)
        throw new GraphQLError('Invalid credentials', { extensions: { code: 'INVALID_CREDENTIALS' } })

      const valid = await verifyPassword(pin, user.pin_hash)
      if (!valid)
        throw new GraphQLError('Invalid credentials', { extensions: { code: 'INVALID_CREDENTIALS' } })

      return issueTokens(user.id, ctx)
    },

    refreshToken: async (_: unknown, __: unknown, ctx: Context) => {
      const token = ctx.refreshTokenCookie
      if (!token) throw new GraphQLError('No session', { extensions: { code: 'UNAUTHENTICATED' } })

      const stored = ctx.db
        .prepare('SELECT * FROM refresh_tokens WHERE token = ?')
        .get(token) as unknown as DbRefreshToken | null

      if (!stored || new Date(stored.expires_at) < new Date()) {
        clearRefreshCookies().forEach((c) => ctx.setCookie(c))
        throw new GraphQLError('Session expired', { extensions: { code: 'UNAUTHENTICATED' } })
      }

      ctx.db.prepare('DELETE FROM refresh_tokens WHERE id = ?').run(stored.id)
      return issueTokens(stored.user_id, ctx)
    },

    logout: (_: unknown, __: unknown, ctx: Context) => {
      if (ctx.user) {
        ctx.db.prepare('DELETE FROM refresh_tokens WHERE user_id = ?').run(ctx.user.id)
      }
      clearRefreshCookies().forEach((c) => ctx.setCookie(c))
      return true
    },

    setPin: async (_: unknown, { pin }: { pin: string | null | undefined }, ctx: Context) => {
      const user = requireAuth(ctx)
      if (pin == null) {
        ctx.db.prepare('UPDATE users SET pin_hash = NULL WHERE id = ?').run(user.id)
      } else {
        if (!/^\d{4,6}$/.test(pin))
          throw new GraphQLError('PIN must be 4–8 digits', { extensions: { code: 'INVALID_INPUT' } })
        const hash = await hashPassword(pin)
        ctx.db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(hash, user.id)
      }
      return true
    },

    updateProfile: async (
      _: unknown,
      { displayName, accentColor, avatarUrl, timezone }: { displayName?: string; accentColor?: string; avatarUrl?: string; timezone?: string },
      ctx: Context,
    ) => {
      const user = requireAuth(ctx)
      if (displayName !== undefined)
        ctx.db.prepare("UPDATE users SET display_name = ?, updated_at = datetime('now') WHERE id = ?").run(displayName, user.id)
      if (accentColor !== undefined)
        ctx.db.prepare("UPDATE users SET accent_color = ?, updated_at = datetime('now') WHERE id = ?").run(accentColor, user.id)
      if (avatarUrl !== undefined)
        ctx.db.prepare("UPDATE users SET avatar_url = ?, updated_at = datetime('now') WHERE id = ?").run(avatarUrl, user.id)
      if (timezone !== undefined)
        ctx.db.prepare("UPDATE users SET timezone = ?, updated_at = datetime('now') WHERE id = ?").run(timezone, user.id)
      return ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(user.id)
    },
  },
}
