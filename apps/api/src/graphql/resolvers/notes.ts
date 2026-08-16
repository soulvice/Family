import { GraphQLError } from 'graphql'
import { pubsub } from '../pubsub.js'
import type { Context } from '../../context.js'
import type { DbUser, DbFamilyMember, DbNote, DbNoteItem } from '@family/db'

const PARENT_ROLES = ['OWNER', 'PARENT', 'GUARDIAN'] as const

function requireAuth(ctx: Context): DbUser {
  if (!ctx.user) throw new GraphQLError('Unauthorized', { extensions: { code: 'UNAUTHORIZED' } })
  return ctx.user
}

function getMember(ctx: Context, familyId: string): DbFamilyMember {
  const user = requireAuth(ctx)
  const member = ctx.db
    .prepare('SELECT * FROM family_members WHERE family_id = ? AND user_id = ?')
    .get(familyId, user.id) as unknown as DbFamilyMember | null
  if (!member) throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
  return member
}

function isParent(role: string) {
  return (PARENT_ROLES as readonly string[]).includes(role)
}

function canSeeNote(note: DbNote, userId: string, role: string): boolean {
  switch (note.visibility) {
    case 'PRIVATE':  return note.created_by === userId
    case 'PARENTS':  return isParent(role)
    case 'MEMBER':   return note.created_by === userId || note.target_user_id === userId
    case 'CHILDREN': return note.created_by === userId || !isParent(role)
    case 'FAMILY':   return true
  }
}

function getNote(ctx: Context, noteId: string): { note: DbNote; member: DbFamilyMember } {
  const note = ctx.db.prepare('SELECT * FROM notes WHERE id = ?').get(noteId) as unknown as DbNote | null
  if (!note) throw new GraphQLError('Note not found')
  const user = requireAuth(ctx)
  const member = ctx.db
    .prepare('SELECT * FROM family_members WHERE family_id = ? AND user_id = ?')
    .get(note.family_id, user.id) as unknown as DbFamilyMember | null
  if (!member || !canSeeNote(note, user.id, member.role)) {
    throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
  }
  return { note, member }
}

function fetchNote(ctx: Context, noteId: string): DbNote {
  return ctx.db.prepare('SELECT * FROM notes WHERE id = ?').get(noteId) as unknown as DbNote
}

export const noteResolvers = {
  Query: {
    notes: (_: unknown, { familyId }: { familyId: string }, ctx: Context) => {
      const user = requireAuth(ctx)
      const member = getMember(ctx, familyId)
      const all = ctx.db
        .prepare('SELECT * FROM notes WHERE family_id = ? ORDER BY pinned DESC, updated_at DESC')
        .all(familyId) as unknown as DbNote[]
      return all.filter((n) => canSeeNote(n, user.id, member.role))
    },
  },

  Note: {
    familyId: (r: DbNote) => r.family_id,
    createdBy: (r: DbNote, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.created_by),
    targetUser: (r: DbNote, _: unknown, ctx: Context) =>
      r.target_user_id ? ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.target_user_id) : null,
    pinned: (r: DbNote) => r.pinned === 1,
    items: (r: DbNote, _: unknown, ctx: Context) =>
      ctx.db
        .prepare('SELECT * FROM note_items WHERE note_id = ? ORDER BY position, created_at')
        .all(r.id),
    createdAt: (r: DbNote) => r.created_at,
    updatedAt: (r: DbNote) => r.updated_at,
  },

  NoteItem: {
    noteId: (r: DbNoteItem) => r.note_id,
    checked: (r: DbNoteItem) => r.checked === 1,
    checkedBy: (r: DbNoteItem, _: unknown, ctx: Context) =>
      r.checked_by ? ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.checked_by) : null,
    checkedAt: (r: DbNoteItem) => r.checked_at,
    createdAt: (r: DbNoteItem) => r.created_at,
  },

  Mutation: {
    createNote: (
      _: unknown,
      { input }: { input: { familyId: string; title?: string; content?: string; type: 'NOTE' | 'LIST'; visibility: string; targetUserId?: string; color?: string } },
      ctx: Context,
    ) => {
      const user = requireAuth(ctx)
      const member = getMember(ctx, input.familyId)

      // Only parents can address notes to specific members or share with all children
      if ((input.visibility === 'PARENTS' || input.visibility === 'MEMBER' || input.visibility === 'CHILDREN') && !isParent(member.role)) {
        throw new GraphQLError('Only parents can create notes with this visibility', { extensions: { code: 'FORBIDDEN' } })
      }
      if (input.visibility === 'MEMBER' && !input.targetUserId) {
        throw new GraphQLError('targetUserId required for MEMBER visibility')
      }

      const id = crypto.randomUUID()
      ctx.db
        .prepare('INSERT INTO notes (id, family_id, created_by, title, content, type, visibility, target_user_id, color) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, input.familyId, user.id, input.title ?? null, input.content ?? null, input.type, input.visibility, input.targetUserId ?? null, input.color ?? null)

      const note = fetchNote(ctx, id)
      pubsub.publish('NOTE_CHANGED', input.familyId, { action: 'CREATED', note })
      return note
    },

    updateNote: (
      _: unknown,
      { id, input }: { id: string; input: { title?: string; content?: string; visibility?: string; targetUserId?: string; color?: string; pinned?: boolean } },
      ctx: Context,
    ) => {
      const { note, member } = getNote(ctx, id)
      const user = requireAuth(ctx)
      if (note.created_by !== user.id) throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })

      if (input.visibility && (input.visibility === 'PARENTS' || input.visibility === 'MEMBER' || input.visibility === 'CHILDREN') && !isParent(member.role)) {
        throw new GraphQLError('Only parents can use this visibility', { extensions: { code: 'FORBIDDEN' } })
      }

      const fields: string[] = ["updated_at = datetime('now')"]
      const vals: (string | number | null)[] = []
      if (input.title !== undefined)      { fields.push('title = ?');          vals.push(input.title ?? null) }
      if (input.content !== undefined)    { fields.push('content = ?');        vals.push(input.content ?? null) }
      if (input.visibility !== undefined) { fields.push('visibility = ?');     vals.push(input.visibility) }
      if (input.targetUserId !== undefined){ fields.push('target_user_id = ?'); vals.push(input.targetUserId ?? null) }
      if (input.color !== undefined)      { fields.push('color = ?');          vals.push(input.color ?? null) }
      if (input.pinned !== undefined)     { fields.push('pinned = ?');         vals.push(input.pinned ? 1 : 0) }
      vals.push(id)

      ctx.db.prepare(`UPDATE notes SET ${fields.join(', ')} WHERE id = ?`).run(...vals)
      const updated = fetchNote(ctx, id)
      pubsub.publish('NOTE_CHANGED', note.family_id, { action: 'UPDATED', note: updated })
      return updated
    },

    deleteNote: (_: unknown, { id }: { id: string }, ctx: Context) => {
      const { note } = getNote(ctx, id)
      const user = requireAuth(ctx)
      if (note.created_by !== user.id) throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
      ctx.db.prepare('DELETE FROM notes WHERE id = ?').run(id)
      pubsub.publish('NOTE_CHANGED', note.family_id, { action: 'DELETED', note })
      return true
    },

    addNoteItem: (
      _: unknown,
      { noteId, content, position }: { noteId: string; content: string; position?: number },
      ctx: Context,
    ) => {
      const { note, member: _m } = getNote(ctx, noteId)
      const user = requireAuth(ctx)
      // Only the creator (or a parent) can add items to a note
      if (note.created_by !== user.id && !isParent(_m.role)) {
        throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
      }
      if (note.type !== 'LIST') throw new GraphQLError('Items can only be added to LIST notes')

      // Auto-position at end if not specified
      const pos = position ?? (() => {
        const last = ctx.db
          .prepare('SELECT COALESCE(MAX(position), -1) as m FROM note_items WHERE note_id = ?')
          .get(noteId) as { m: number }
        return last.m + 1
      })()

      const id = crypto.randomUUID()
      ctx.db
        .prepare('INSERT INTO note_items (id, note_id, content, position) VALUES (?, ?, ?, ?)')
        .run(id, noteId, content, pos)
      ctx.db.prepare("UPDATE notes SET updated_at = datetime('now') WHERE id = ?").run(noteId)
      pubsub.publish('NOTE_CHANGED', note.family_id, { action: 'UPDATED', note: fetchNote(ctx, noteId) })
      return ctx.db.prepare('SELECT * FROM note_items WHERE id = ?').get(id)
    },

    updateNoteItem: (
      _: unknown,
      { id, content, checked, position }: { id: string; content?: string; checked?: boolean; position?: number },
      ctx: Context,
    ) => {
      const item = ctx.db.prepare('SELECT * FROM note_items WHERE id = ?').get(id) as unknown as DbNoteItem | null
      if (!item) throw new GraphQLError('Item not found')
      const { note } = getNote(ctx, item.note_id)
      const user = requireAuth(ctx)

      const fields: string[] = []
      const vals: (string | number | null)[] = []
      if (content !== undefined)  { fields.push('content = ?');    vals.push(content) }
      if (position !== undefined) { fields.push('position = ?');   vals.push(position) }
      if (checked !== undefined) {
        fields.push('checked = ?')
        vals.push(checked ? 1 : 0)
        fields.push('checked_by = ?')
        vals.push(checked ? user.id : null)
        fields.push('checked_at = ?')
        vals.push(checked ? new Date().toISOString() : null)
      }
      if (fields.length === 0) return item
      vals.push(id)
      ctx.db.prepare(`UPDATE note_items SET ${fields.join(', ')} WHERE id = ?`).run(...vals)
      ctx.db.prepare("UPDATE notes SET updated_at = datetime('now') WHERE id = ?").run(item.note_id)
      pubsub.publish('NOTE_CHANGED', note.family_id, { action: 'UPDATED', note: fetchNote(ctx, item.note_id) })
      return ctx.db.prepare('SELECT * FROM note_items WHERE id = ?').get(id)
    },

    deleteNoteItem: (_: unknown, { id }: { id: string }, ctx: Context) => {
      const item = ctx.db.prepare('SELECT * FROM note_items WHERE id = ?').get(id) as unknown as DbNoteItem | null
      if (!item) throw new GraphQLError('Item not found')
      const { note, member } = getNote(ctx, item.note_id)
      const user = requireAuth(ctx)
      if (note.created_by !== user.id && !isParent(member.role)) {
        throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
      }
      ctx.db.prepare('DELETE FROM note_items WHERE id = ?').run(id)
      ctx.db.prepare("UPDATE notes SET updated_at = datetime('now') WHERE id = ?").run(item.note_id)
      pubsub.publish('NOTE_CHANGED', note.family_id, { action: 'UPDATED', note: fetchNote(ctx, item.note_id) })
      return true
    },
  },
}
