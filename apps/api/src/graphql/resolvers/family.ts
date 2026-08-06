import { GraphQLError } from 'graphql'
import { randomBytes } from 'crypto'
import type { Context } from '../../context.js'
import type { DbUser, DbFamily, DbFamilyMember } from '@family/db'

function requireAuth(ctx: Context): DbUser {
  if (!ctx.user) throw new GraphQLError('Unauthorized', { extensions: { code: 'UNAUTHORIZED' } })
  return ctx.user
}

function requireFamilyRole(ctx: Context, familyId: string, roles: string[]): DbFamilyMember {
  const user = requireAuth(ctx)
  const member = ctx.db
    .prepare('SELECT * FROM family_members WHERE family_id = ? AND user_id = ?')
    .get(familyId, user.id) as unknown as DbFamilyMember | null
  if (!member || !roles.includes(member.role)) {
    throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
  }
  return member
}

function bootstrapFamily(ctx: Context, familyId: string, userId: string) {
  // Shared family calendar
  ctx.db
    .prepare('INSERT INTO calendars (id, family_id, owner_id, name, color, cal_dav_uid) VALUES (?, ?, NULL, ?, ?, ?)')
    .run(crypto.randomUUID(), familyId, 'Family', '#3B82F6', crypto.randomUUID())
  // Personal calendar for the member
  ctx.db
    .prepare('INSERT INTO calendars (id, family_id, owner_id, name, color, cal_dav_uid) VALUES (?, ?, ?, ?, ?, ?)')
    .run(crypto.randomUUID(), familyId, userId, 'Personal', '#10B981', crypto.randomUUID())
}

export const familyResolvers = {
  Query: {
    family: (_: unknown, { id }: { id: string }, ctx: Context) => {
      requireAuth(ctx)
      return ctx.db.prepare('SELECT * FROM families WHERE id = ?').get(id) as unknown as DbFamily | null
    },
    myFamilies: (_: unknown, __: unknown, ctx: Context) => {
      const user = requireAuth(ctx)
      return ctx.db
        .prepare('SELECT f.* FROM families f JOIN family_members m ON f.id = m.family_id WHERE m.user_id = ?')
        .all(user.id) as unknown as DbFamily[]
    },
  },

  Family: {
    createdAt: (r: DbFamily) => r.created_at,
    address: (r: DbFamily) => r.address,
    lat: (r: DbFamily) => r.lat,
    lng: (r: DbFamily) => r.lng,
    members: (r: DbFamily, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM family_members WHERE family_id = ?').all(r.id),
    calendars: (r: DbFamily, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM calendars WHERE family_id = ?').all(r.id),
    chores: (r: DbFamily, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM chores WHERE family_id = ?').all(r.id),
    leaderboard: (r: DbFamily, _: unknown, ctx: Context) => {
      const members = ctx.db
        .prepare('SELECT * FROM family_members WHERE family_id = ? ORDER BY points DESC')
        .all(r.id) as unknown as DbFamilyMember[]
      return members.map((m, i) => ({ member: m, points: m.points, rank: i + 1 }))
    },
  },

  FamilyMember: {
    joinedAt: (r: DbFamilyMember) => r.joined_at,
    alias: (r: DbFamilyMember) => r.alias,
    immichPersonId: (r: DbFamilyMember) => r.immich_person_id,
    family: (r: DbFamilyMember, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM families WHERE id = ?').get(r.family_id),
    user: (r: DbFamilyMember, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.user_id),
  },

  Mutation: {
    createFamily: (
      _: unknown,
      { name }: { name: string },
      ctx: Context,
    ) => {
      const user = requireAuth(ctx)
      const familyId = crypto.randomUUID()
      ctx.db.prepare('INSERT INTO families (id, name) VALUES (?, ?)').run(familyId, name)

      const memberId = crypto.randomUUID()
      ctx.db
        .prepare('INSERT INTO family_members (id, family_id, user_id, role) VALUES (?, ?, ?, ?)')
        .run(memberId, familyId, user.id, 'OWNER')

      bootstrapFamily(ctx, familyId, user.id)
      return ctx.db.prepare('SELECT * FROM families WHERE id = ?').get(familyId)
    },

    updateFamily: (
      _: unknown,
      { id, name, address, lat, lng }: { id: string; name?: string; address?: string; lat?: number; lng?: number },
      ctx: Context,
    ) => {
      requireFamilyRole(ctx, id, ['OWNER'])
      if (name !== undefined)
        ctx.db.prepare("UPDATE families SET name = ?, updated_at = datetime('now') WHERE id = ?").run(name, id)
      if (address !== undefined)
        ctx.db.prepare("UPDATE families SET address = ?, updated_at = datetime('now') WHERE id = ?").run(address, id)
      if (lat !== undefined)
        ctx.db.prepare("UPDATE families SET lat = ?, updated_at = datetime('now') WHERE id = ?").run(lat, id)
      if (lng !== undefined)
        ctx.db.prepare("UPDATE families SET lng = ?, updated_at = datetime('now') WHERE id = ?").run(lng, id)
      return ctx.db.prepare('SELECT * FROM families WHERE id = ?').get(id)
    },

    inviteMember: (
      _: unknown,
      { familyId, email, role }: { familyId: string; email: string; role: string },
      ctx: Context,
    ) => {
      const currentMember = requireFamilyRole(ctx, familyId, ['OWNER', 'PARENT', 'GUARDIAN'])
      // Guardians can only invite GUARDIAN or CHILD, not OWNER/PARENT
      if (currentMember.role === 'GUARDIAN' && ['OWNER', 'PARENT'].includes(role)) {
        throw new GraphQLError('Guardians can only invite Guardian or Child members', { extensions: { code: 'FORBIDDEN' } })
      }
      const token = randomBytes(32).toString('hex')
      const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString()
      ctx.db
        .prepare('INSERT INTO invite_tokens (id, family_id, email, token, role, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(crypto.randomUUID(), familyId, email, token, role, expiresAt)
      console.log(`[invite] token for ${email}: ${token}`)
      return token
    },

    acceptInvite: (
      _: unknown,
      { token }: { token: string },
      ctx: Context,
    ) => {
      const user = requireAuth(ctx)
      const invite = ctx.db
        .prepare('SELECT * FROM invite_tokens WHERE token = ? AND used_at IS NULL')
        .get(token) as unknown as { id: string; family_id: string; role: string; expires_at: string } | null

      if (!invite || new Date(invite.expires_at) < new Date()) {
        throw new GraphQLError('Invalid or expired invite', { extensions: { code: 'INVALID_INVITE' } })
      }

      const existing = ctx.db
        .prepare('SELECT id FROM family_members WHERE family_id = ? AND user_id = ?')
        .get(invite.family_id, user.id)
      if (existing) throw new GraphQLError('Already a member', { extensions: { code: 'ALREADY_MEMBER' } })

      const memberId = crypto.randomUUID()
      ctx.db
        .prepare('INSERT INTO family_members (id, family_id, user_id, role) VALUES (?, ?, ?, ?)')
        .run(memberId, invite.family_id, user.id, invite.role)
      ctx.db
        .prepare("UPDATE invite_tokens SET used_at = datetime('now') WHERE id = ?")
        .run(invite.id)

      // Personal calendar for new member
      ctx.db
        .prepare('INSERT INTO calendars (id, family_id, owner_id, name, color, cal_dav_uid) VALUES (?, ?, ?, ?, ?, ?)')
        .run(crypto.randomUUID(), invite.family_id, user.id, 'Personal', '#10B981', crypto.randomUUID())

      return ctx.db.prepare('SELECT * FROM family_members WHERE id = ?').get(memberId)
    },

    updateMemberRole: (
      _: unknown,
      { memberId, role }: { memberId: string; role: string },
      ctx: Context,
    ) => {
      const member = ctx.db
        .prepare('SELECT * FROM family_members WHERE id = ?')
        .get(memberId) as unknown as DbFamilyMember | null
      if (!member) throw new GraphQLError('Member not found')
      requireFamilyRole(ctx, member.family_id, ['OWNER'])
      ctx.db.prepare("UPDATE family_members SET role = ? WHERE id = ?").run(role, memberId)
      return ctx.db.prepare('SELECT * FROM family_members WHERE id = ?').get(memberId)
    },

    updateMemberAlias: (
      _: unknown,
      { memberId, alias }: { memberId: string; alias?: string | null },
      ctx: Context,
    ) => {
      const member = ctx.db
        .prepare('SELECT * FROM family_members WHERE id = ?')
        .get(memberId) as unknown as DbFamilyMember | null
      if (!member) throw new GraphQLError('Member not found')
      requireFamilyRole(ctx, member.family_id, ['OWNER'])
      ctx.db.prepare("UPDATE family_members SET alias = ? WHERE id = ?").run(alias ?? null, memberId)
      return ctx.db.prepare('SELECT * FROM family_members WHERE id = ?').get(memberId)
    },

    removeMember: (
      _: unknown,
      { memberId }: { memberId: string },
      ctx: Context,
    ) => {
      const member = ctx.db
        .prepare('SELECT * FROM family_members WHERE id = ?')
        .get(memberId) as unknown as DbFamilyMember | null
      if (!member) throw new GraphQLError('Member not found')
      requireFamilyRole(ctx, member.family_id, ['OWNER'])
      ctx.db.prepare('DELETE FROM family_members WHERE id = ?').run(memberId)
      return true
    },

    adjustPoints: (
      _: unknown,
      { memberId, delta }: { memberId: string; delta: number },
      ctx: Context,
    ) => {
      const member = ctx.db
        .prepare('SELECT * FROM family_members WHERE id = ?')
        .get(memberId) as unknown as DbFamilyMember | null
      if (!member) throw new GraphQLError('Member not found')
      requireFamilyRole(ctx, member.family_id, ['OWNER', 'PARENT', 'GUARDIAN'])
      ctx.db.prepare('UPDATE family_members SET points = points + ? WHERE id = ?').run(delta, memberId)
      return ctx.db.prepare('SELECT * FROM family_members WHERE id = ?').get(memberId)
    },

    resetPoints: (
      _: unknown,
      { memberId }: { memberId: string },
      ctx: Context,
    ) => {
      const member = ctx.db
        .prepare('SELECT * FROM family_members WHERE id = ?')
        .get(memberId) as unknown as DbFamilyMember | null
      if (!member) throw new GraphQLError('Member not found')
      requireFamilyRole(ctx, member.family_id, ['OWNER', 'PARENT', 'GUARDIAN'])
      ctx.db.prepare('UPDATE family_members SET points = 0 WHERE id = ?').run(memberId)
      return ctx.db.prepare('SELECT * FROM family_members WHERE id = ?').get(memberId)
    },
  },
}
