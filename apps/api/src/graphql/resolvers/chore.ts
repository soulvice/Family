import { GraphQLError } from 'graphql'
import { pubsub } from '../pubsub.js'
import type { Context } from '../../context.js'
import type { DbUser, DbChore, DbChoreAssignment } from '@family/db'

function requireAuth(ctx: Context): DbUser {
  if (!ctx.user) throw new GraphQLError('Unauthorized', { extensions: { code: 'UNAUTHORIZED' } })
  return ctx.user
}

function requireFamilyRole(ctx: Context, familyId: string, roles: string[]) {
  const user = requireAuth(ctx)
  const member = ctx.db
    .prepare('SELECT * FROM family_members WHERE family_id = ? AND user_id = ?')
    .get(familyId, user.id) as unknown as { role: string } | null
  if (!member || !roles.includes(member.role)) {
    throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
  }
}

export const choreResolvers = {
  Chore: {
    pointValue: (r: DbChore) => r.point_value,
    createdAt: (r: DbChore) => r.created_at,
    family: (r: DbChore, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM families WHERE id = ?').get(r.family_id),
    assignments: (r: DbChore, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM chore_assignments WHERE chore_id = ?').all(r.id),
  },

  ChoreAssignment: {
    dueAt: (r: DbChoreAssignment) => r.due_at,
    completedAt: (r: DbChoreAssignment) => r.completed_at,
    approvedAt: (r: DbChoreAssignment) => r.approved_at,
    pointsAwarded: (r: DbChoreAssignment) => r.points_awarded,
    createdAt: (r: DbChoreAssignment) => r.created_at,
    chore: (r: DbChoreAssignment, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM chores WHERE id = ?').get(r.chore_id),
    assignee: (r: DbChoreAssignment, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.assignee_id),
  },

  Mutation: {
    createChore: (
      _: unknown,
      { familyId, title, description, pointValue, recurrence }: { familyId: string; title: string; description?: string; pointValue?: number; recurrence?: string },
      ctx: Context,
    ) => {
      requireFamilyRole(ctx, familyId, ['OWNER', 'PARENT', 'GUARDIAN'])
      const id = crypto.randomUUID()
      ctx.db
        .prepare('INSERT INTO chores (id, family_id, title, description, point_value, recurrence) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, familyId, title, description ?? null, pointValue ?? 10, recurrence ?? null)
      return ctx.db.prepare('SELECT * FROM chores WHERE id = ?').get(id)
    },

    updateChore: (
      _: unknown,
      { id, title, description, pointValue, recurrence }: { id: string; title?: string; description?: string; pointValue?: number; recurrence?: string },
      ctx: Context,
    ) => {
      const chore = ctx.db.prepare('SELECT * FROM chores WHERE id = ?').get(id) as unknown as DbChore | null
      if (!chore) throw new GraphQLError('Chore not found')
      requireFamilyRole(ctx, chore.family_id, ['OWNER', 'PARENT', 'GUARDIAN'])

      const fields: string[] = ["updated_at = datetime('now')"]
      const vals: (string | number | bigint | null)[] = []
      if (title !== undefined) { fields.push('title = ?'); vals.push(title) }
      if (description !== undefined) { fields.push('description = ?'); vals.push(description) }
      if (pointValue !== undefined) { fields.push('point_value = ?'); vals.push(pointValue) }
      if (recurrence !== undefined) { fields.push('recurrence = ?'); vals.push(recurrence) }
      vals.push(id)

      ctx.db.prepare(`UPDATE chores SET ${fields.join(', ')} WHERE id = ?`).run(...vals)
      return ctx.db.prepare('SELECT * FROM chores WHERE id = ?').get(id)
    },

    deleteChore: (_: unknown, { id }: { id: string }, ctx: Context) => {
      const chore = ctx.db.prepare('SELECT * FROM chores WHERE id = ?').get(id) as unknown as DbChore | null
      if (!chore) throw new GraphQLError('Chore not found')
      requireFamilyRole(ctx, chore.family_id, ['OWNER', 'PARENT', 'GUARDIAN'])
      ctx.db.prepare('DELETE FROM chores WHERE id = ?').run(id)
      return true
    },

    assignChore: (
      _: unknown,
      { choreId, assigneeId, dueAt }: { choreId: string; assigneeId: string; dueAt?: string },
      ctx: Context,
    ) => {
      const chore = ctx.db.prepare('SELECT * FROM chores WHERE id = ?').get(choreId) as unknown as DbChore | null
      if (!chore) throw new GraphQLError('Chore not found')
      requireFamilyRole(ctx, chore.family_id, ['OWNER', 'PARENT', 'GUARDIAN'])

      const id = crypto.randomUUID()
      ctx.db
        .prepare('INSERT INTO chore_assignments (id, chore_id, assignee_id, due_at, status) VALUES (?, ?, ?, ?, ?)')
        .run(id, choreId, assigneeId, dueAt ?? null, 'PENDING')

      const assignment = ctx.db.prepare('SELECT * FROM chore_assignments WHERE id = ?').get(id) as unknown as DbChoreAssignment
      pubsub.publish('CHORE_UPDATED', chore.family_id, { action: 'ASSIGNED', assignment })
      return assignment
    },

    completeChore: (_: unknown, { assignmentId }: { assignmentId: string }, ctx: Context) => {
      const user = requireAuth(ctx)
      const assignment = ctx.db
        .prepare('SELECT * FROM chore_assignments WHERE id = ?')
        .get(assignmentId) as unknown as DbChoreAssignment | null
      if (!assignment) throw new GraphQLError('Assignment not found')
      if (assignment.assignee_id !== user.id) throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
      if (assignment.status !== 'PENDING') throw new GraphQLError('Chore is not pending')

      ctx.db
        .prepare("UPDATE chore_assignments SET status = 'COMPLETED', completed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?")
        .run(assignmentId)

      const chore = ctx.db.prepare('SELECT * FROM chores WHERE id = ?').get(assignment.chore_id) as unknown as DbChore
      const updated = ctx.db.prepare('SELECT * FROM chore_assignments WHERE id = ?').get(assignmentId) as unknown as DbChoreAssignment
      pubsub.publish('CHORE_UPDATED', chore.family_id, { action: 'COMPLETED', assignment: updated })
      return updated
    },

    approveChore: (_: unknown, { assignmentId }: { assignmentId: string }, ctx: Context) => {
      const user = requireAuth(ctx)
      const assignment = ctx.db
        .prepare('SELECT * FROM chore_assignments WHERE id = ?')
        .get(assignmentId) as unknown as DbChoreAssignment | null
      if (!assignment) throw new GraphQLError('Assignment not found')

      const chore = ctx.db.prepare('SELECT * FROM chores WHERE id = ?').get(assignment.chore_id) as unknown as DbChore
      requireFamilyRole(ctx, chore.family_id, ['OWNER', 'PARENT', 'GUARDIAN'])
      if (assignment.status !== 'COMPLETED') throw new GraphQLError('Chore must be completed before approval')

      const points = chore.point_value
      ctx.db
        .prepare("UPDATE chore_assignments SET status = 'APPROVED', approved_at = datetime('now'), approved_by = ?, points_awarded = ?, updated_at = datetime('now') WHERE id = ?")
        .run(user.id, points, assignmentId)
      ctx.db
        .prepare('UPDATE family_members SET points = points + ? WHERE family_id = ? AND user_id = ?')
        .run(points, chore.family_id, assignment.assignee_id)

      const updated = ctx.db.prepare('SELECT * FROM chore_assignments WHERE id = ?').get(assignmentId) as unknown as DbChoreAssignment
      pubsub.publish('CHORE_UPDATED', chore.family_id, { action: 'APPROVED', assignment: updated })
      return updated
    },

    rejectChore: (_: unknown, { assignmentId }: { assignmentId: string }, ctx: Context) => {
      const assignment = ctx.db
        .prepare('SELECT * FROM chore_assignments WHERE id = ?')
        .get(assignmentId) as unknown as DbChoreAssignment | null
      if (!assignment) throw new GraphQLError('Assignment not found')

      const chore = ctx.db.prepare('SELECT * FROM chores WHERE id = ?').get(assignment.chore_id) as unknown as DbChore
      requireFamilyRole(ctx, chore.family_id, ['OWNER', 'PARENT', 'GUARDIAN'])

      ctx.db
        .prepare("UPDATE chore_assignments SET status = 'REJECTED', updated_at = datetime('now') WHERE id = ?")
        .run(assignmentId)

      const updated = ctx.db.prepare('SELECT * FROM chore_assignments WHERE id = ?').get(assignmentId) as unknown as DbChoreAssignment
      pubsub.publish('CHORE_UPDATED', chore.family_id, { action: 'REJECTED', assignment: updated })
      return updated
    },
  },
}
