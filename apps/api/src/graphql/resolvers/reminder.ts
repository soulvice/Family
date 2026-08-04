import { GraphQLError } from 'graphql'
import type { Context } from '../../context.js'
import type { DbUser, DbReminder } from '@family/db'

function requireAuth(ctx: Context): DbUser {
  if (!ctx.user) throw new GraphQLError('Unauthorized', { extensions: { code: 'UNAUTHORIZED' } })
  return ctx.user
}

const PRIVILEGED_ROLES = new Set(['OWNER', 'PARENT', 'ADMIN'])

export const reminderResolvers = {
  Query: {
    reminders: (_: unknown, { done }: { done?: boolean }, ctx: Context) => {
      const user = requireAuth(ctx)
      if (done === undefined) {
        return ctx.db.prepare('SELECT * FROM reminders WHERE owner_id = ? ORDER BY due_at ASC NULLS LAST').all(user.id)
      }
      return ctx.db
        .prepare('SELECT * FROM reminders WHERE owner_id = ? AND done = ? ORDER BY due_at ASC NULLS LAST')
        .all(user.id, done ? 1 : 0)
    },

    familyReminders: (_: unknown, { familyId }: { familyId: string }, ctx: Context) => {
      const user = requireAuth(ctx)
      const member = ctx.db
        .prepare('SELECT role FROM family_members WHERE family_id = ? AND user_id = ?')
        .get(familyId, user.id) as { role: string } | null
      if (!member || !PRIVILEGED_ROLES.has(member.role)) {
        throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
      }
      return ctx.db
        .prepare(
          `SELECT r.*
           FROM reminders r
           JOIN family_members fm ON fm.user_id = r.owner_id AND fm.family_id = ?
           ORDER BY r.done ASC, r.due_at ASC NULLS LAST, r.created_at ASC`,
        )
        .all(familyId)
    },
  },

  Reminder: {
    dueAt: (r: DbReminder) => r.due_at,
    doneAt: (r: DbReminder) => r.done_at,
    icalUid: (r: DbReminder) => r.ical_uid,
    createdAt: (r: DbReminder) => r.created_at,
    updatedAt: (r: DbReminder) => r.updated_at,
    done: (r: DbReminder) => r.done === 1,
    owner: (r: DbReminder, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.owner_id),
  },

  Mutation: {
    createReminder: (
      _: unknown,
      { input }: { input: { title: string; notes?: string; dueAt?: string } },
      ctx: Context,
    ) => {
      const user = requireAuth(ctx)
      const id = crypto.randomUUID()
      const icalUid = crypto.randomUUID()
      ctx.db
        .prepare('INSERT INTO reminders (id, owner_id, title, notes, due_at, ical_uid) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, user.id, input.title, input.notes ?? null, input.dueAt ?? null, icalUid)
      return ctx.db.prepare('SELECT * FROM reminders WHERE id = ?').get(id)
    },

    updateReminder: (
      _: unknown,
      { id, title, notes, dueAt }: { id: string; title?: string; notes?: string; dueAt?: string },
      ctx: Context,
    ) => {
      const user = requireAuth(ctx)
      const r = ctx.db.prepare('SELECT * FROM reminders WHERE id = ?').get(id) as unknown as DbReminder | null
      if (!r) throw new GraphQLError('Reminder not found')
      if (r.owner_id !== user.id) throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })

      const fields: string[] = ["updated_at = datetime('now')"]
      const vals: (string | number | bigint | null)[] = []
      if (title !== undefined) { fields.push('title = ?'); vals.push(title) }
      if (notes !== undefined) { fields.push('notes = ?'); vals.push(notes) }
      if (dueAt !== undefined) { fields.push('due_at = ?'); vals.push(dueAt) }
      vals.push(id)

      ctx.db.prepare(`UPDATE reminders SET ${fields.join(', ')} WHERE id = ?`).run(...vals)
      return ctx.db.prepare('SELECT * FROM reminders WHERE id = ?').get(id)
    },

    toggleReminder: (_: unknown, { id }: { id: string }, ctx: Context) => {
      const user = requireAuth(ctx)
      const r = ctx.db.prepare('SELECT * FROM reminders WHERE id = ?').get(id) as unknown as DbReminder | null
      if (!r) throw new GraphQLError('Reminder not found')
      if (r.owner_id !== user.id) throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })

      const done = r.done === 1 ? 0 : 1
      const doneAt = done ? `datetime('now')` : 'NULL'
      ctx.db
        .prepare(`UPDATE reminders SET done = ?, done_at = ${done ? "datetime('now')" : 'NULL'}, updated_at = datetime('now') WHERE id = ?`)
        .run(done, id)
      return ctx.db.prepare('SELECT * FROM reminders WHERE id = ?').get(id)
    },

    deleteReminder: (_: unknown, { id }: { id: string }, ctx: Context) => {
      const user = requireAuth(ctx)
      const r = ctx.db.prepare('SELECT * FROM reminders WHERE id = ?').get(id) as unknown as DbReminder | null
      if (!r) throw new GraphQLError('Reminder not found')
      if (r.owner_id !== user.id) throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
      ctx.db.prepare('DELETE FROM reminders WHERE id = ?').run(id)
      return true
    },
  },
}
