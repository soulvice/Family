import { GraphQLError } from 'graphql'
import type { Context } from '../../context.js'
import type { DbUser, DbPrize } from '@family/db'

function requireAuth(ctx: Context): DbUser {
  if (!ctx.user) throw new GraphQLError('Unauthorized', { extensions: { code: 'UNAUTHORIZED' } })
  return ctx.user
}

function requireFamilyRole(ctx: Context, familyId: string, roles: string[]) {
  const user = requireAuth(ctx)
  const member = ctx.db
    .prepare('SELECT * FROM family_members WHERE family_id = ? AND user_id = ?')
    .get(familyId, user.id) as unknown as { role: string; points: number } | null
  if (!member || !roles.includes(member.role)) {
    throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
  }
  return member
}

function requireFamilyMember(ctx: Context, familyId: string) {
  const user = requireAuth(ctx)
  const member = ctx.db
    .prepare('SELECT * FROM family_members WHERE family_id = ? AND user_id = ?')
    .get(familyId, user.id) as unknown as { role: string; points: number } | null
  if (!member) throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
  return member
}

export const prizeResolvers = {
  Query: {
    prizes: (_: unknown, { familyId }: { familyId: string }, ctx: Context) => {
      requireFamilyMember(ctx, familyId)
      return ctx.db.prepare('SELECT * FROM prizes WHERE family_id = ? ORDER BY point_cost ASC').all(familyId)
    },
  },

  Family: {
    prizes: (r: { id: string }, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM prizes WHERE family_id = ? ORDER BY point_cost ASC').all(r.id),
  },

  Prize: {
    pointCost: (r: DbPrize) => r.point_cost,
    claimedAt: (r: DbPrize) => r.claimed_at,
    createdAt: (r: DbPrize) => r.created_at,
    updatedAt: (r: DbPrize) => r.updated_at,
    family: (r: DbPrize, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM families WHERE id = ?').get(r.family_id),
    claimedBy: (r: DbPrize, _: unknown, ctx: Context) =>
      r.claimed_by ? ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.claimed_by) : null,
  },

  Mutation: {
    createPrize: (
      _: unknown,
      { familyId, title, description, pointCost }: { familyId: string; title: string; description?: string; pointCost: number },
      ctx: Context,
    ) => {
      requireFamilyRole(ctx, familyId, ['OWNER', 'PARENT', 'GUARDIAN'])
      const id = crypto.randomUUID()
      ctx.db
        .prepare('INSERT INTO prizes (id, family_id, title, description, point_cost) VALUES (?, ?, ?, ?, ?)')
        .run(id, familyId, title, description ?? null, pointCost)
      return ctx.db.prepare('SELECT * FROM prizes WHERE id = ?').get(id)
    },

    updatePrize: (
      _: unknown,
      { id, title, description, pointCost }: { id: string; title?: string; description?: string; pointCost?: number },
      ctx: Context,
    ) => {
      const prize = ctx.db.prepare('SELECT * FROM prizes WHERE id = ?').get(id) as unknown as DbPrize | null
      if (!prize) throw new GraphQLError('Prize not found')
      requireFamilyRole(ctx, prize.family_id, ['OWNER', 'PARENT', 'GUARDIAN'])

      const fields: string[] = ["updated_at = datetime('now')"]
      const vals: (string | number | bigint | null)[] = []
      if (title !== undefined) { fields.push('title = ?'); vals.push(title) }
      if (description !== undefined) { fields.push('description = ?'); vals.push(description) }
      if (pointCost !== undefined) { fields.push('point_cost = ?'); vals.push(pointCost) }
      vals.push(id)

      ctx.db.prepare(`UPDATE prizes SET ${fields.join(', ')} WHERE id = ?`).run(...vals)
      return ctx.db.prepare('SELECT * FROM prizes WHERE id = ?').get(id)
    },

    deletePrize: (_: unknown, { id }: { id: string }, ctx: Context) => {
      const prize = ctx.db.prepare('SELECT * FROM prizes WHERE id = ?').get(id) as unknown as DbPrize | null
      if (!prize) throw new GraphQLError('Prize not found')
      requireFamilyRole(ctx, prize.family_id, ['OWNER', 'PARENT', 'GUARDIAN'])
      ctx.db.prepare('DELETE FROM prizes WHERE id = ?').run(id)
      return true
    },

    claimPrize: (_: unknown, { id }: { id: string }, ctx: Context) => {
      const user = requireAuth(ctx)
      const prize = ctx.db.prepare('SELECT * FROM prizes WHERE id = ?').get(id) as unknown as DbPrize | null
      if (!prize) throw new GraphQLError('Prize not found')
      if (prize.claimed_by) throw new GraphQLError('Prize already claimed')

      const member = ctx.db
        .prepare('SELECT * FROM family_members WHERE family_id = ? AND user_id = ?')
        .get(prize.family_id, user.id) as unknown as { id: string; points: number } | null
      if (!member) throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
      if (member.points < prize.point_cost) {
        throw new GraphQLError('Not enough points', { extensions: { code: 'INSUFFICIENT_POINTS' } })
      }

      ctx.db
        .prepare("UPDATE prizes SET claimed_by = ?, claimed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?")
        .run(user.id, id)
      ctx.db
        .prepare('UPDATE family_members SET points = points - ? WHERE family_id = ? AND user_id = ?')
        .run(prize.point_cost, prize.family_id, user.id)

      return ctx.db.prepare('SELECT * FROM prizes WHERE id = ?').get(id)
    },
  },
}
