import { GraphQLError } from 'graphql'
import { pubsub } from '../pubsub.js'
import type { Context } from '../../context.js'
import type { DbUser, DbCalendar, DbCalendarEvent } from '@family/db'

function requireAuth(ctx: Context): DbUser {
  if (!ctx.user) throw new GraphQLError('Unauthorized', { extensions: { code: 'UNAUTHORIZED' } })
  return ctx.user
}

function requireCalendarAccess(ctx: Context, calendarId: string): DbCalendar {
  const user = requireAuth(ctx)
  const calendar = ctx.db.prepare('SELECT * FROM calendars WHERE id = ?').get(calendarId) as unknown as DbCalendar | null
  if (!calendar) throw new GraphQLError('Calendar not found')
  const member = ctx.db
    .prepare('SELECT id FROM family_members WHERE family_id = ? AND user_id = ?')
    .get(calendar.family_id, user.id)
  if (!member) throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
  return calendar
}

export const calendarResolvers = {
  Query: {
    calendar: (_: unknown, { id }: { id: string }, ctx: Context) => {
      requireCalendarAccess(ctx, id)
      return ctx.db.prepare('SELECT * FROM calendars WHERE id = ?').get(id)
    },
  },

  Calendar: {
    calDavUid: (r: DbCalendar) => r.cal_dav_uid,
    createdAt: (r: DbCalendar) => r.created_at,
    updatedAt: (r: DbCalendar) => r.updated_at,
    family: (r: DbCalendar, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM families WHERE id = ?').get(r.family_id),
    owner: (r: DbCalendar, _: unknown, ctx: Context) =>
      r.owner_id ? ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.owner_id) : null,
    events: (
      r: DbCalendar,
      { from, to }: { from?: string; to?: string },
      ctx: Context,
    ) => {
      if (from && to) {
        return ctx.db
          .prepare('SELECT * FROM calendar_events WHERE calendar_id = ? AND start >= ? AND start <= ? ORDER BY start')
          .all(r.id, from, to)
      }
      return ctx.db
        .prepare('SELECT * FROM calendar_events WHERE calendar_id = ? ORDER BY start')
        .all(r.id)
    },
  },

  CalendarEvent: {
    allDay: (r: DbCalendarEvent) => r.all_day === 1,
    icalUid: (r: DbCalendarEvent) => r.ical_uid,
    calendarId: (r: DbCalendarEvent) => r.calendar_id,
    exceptions: (r: DbCalendarEvent) => r.exceptions ?? null,
    color: (r: DbCalendarEvent) => r.color ?? null,
    createdAt: (r: DbCalendarEvent) => r.created_at,
    updatedAt: (r: DbCalendarEvent) => r.updated_at,
    calendar: (r: DbCalendarEvent, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM calendars WHERE id = ?').get(r.calendar_id),
  },

  Mutation: {
    createCalendar: (
      _: unknown,
      { familyId, name, color, ownerId }: { familyId: string; name: string; color?: string; ownerId?: string },
      ctx: Context,
    ) => {
      const user = requireAuth(ctx)
      const member = ctx.db
        .prepare('SELECT id FROM family_members WHERE family_id = ? AND user_id = ?')
        .get(familyId, user.id)
      if (!member) throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })

      const id = crypto.randomUUID()
      const uid = crypto.randomUUID()
      ctx.db
        .prepare('INSERT INTO calendars (id, family_id, owner_id, name, color, cal_dav_uid) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, familyId, ownerId ?? null, name, color ?? '#3B82F6', uid)
      return ctx.db.prepare('SELECT * FROM calendars WHERE id = ?').get(id)
    },

    updateCalendar: (
      _: unknown,
      { id, name, color }: { id: string; name?: string; color?: string },
      ctx: Context,
    ) => {
      requireCalendarAccess(ctx, id)
      if (name) ctx.db.prepare("UPDATE calendars SET name = ?, updated_at = datetime('now') WHERE id = ?").run(name, id)
      if (color) ctx.db.prepare("UPDATE calendars SET color = ?, updated_at = datetime('now') WHERE id = ?").run(color, id)
      return ctx.db.prepare('SELECT * FROM calendars WHERE id = ?').get(id)
    },

    deleteCalendar: (_: unknown, { id }: { id: string }, ctx: Context) => {
      const calendar = requireCalendarAccess(ctx, id)
      if (calendar.owner_id)
        throw new GraphQLError('Member calendars cannot be deleted', { extensions: { code: 'FORBIDDEN' } })
      ctx.db.prepare('DELETE FROM calendars WHERE id = ?').run(id)
      return true
    },

    clearCalendar: (_: unknown, { id }: { id: string }, ctx: Context) => {
      requireCalendarAccess(ctx, id)
      ctx.db.prepare('DELETE FROM calendar_events WHERE calendar_id = ?').run(id)
      return true
    },

    createEvent: (
      _: unknown,
      { input }: { input: { calendarId: string; title: string; description?: string; location?: string; start: string; end: string; allDay?: boolean; recurrence?: string; color?: string } },
      ctx: Context,
    ) => {
      requireCalendarAccess(ctx, input.calendarId)
      const id = crypto.randomUUID()
      const icalUid = crypto.randomUUID()
      ctx.db
        .prepare(
          'INSERT INTO calendar_events (id, calendar_id, title, description, location, start, end, all_day, recurrence, color, ical_uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(id, input.calendarId, input.title, input.description ?? null, input.location ?? null, input.start, input.end, input.allDay ? 1 : 0, input.recurrence ?? null, input.color ?? null, icalUid)

      const event = ctx.db.prepare('SELECT * FROM calendar_events WHERE id = ?').get(id) as unknown as DbCalendarEvent
      pubsub.publish('EVENT_CHANGED', input.calendarId, { action: 'CREATED', event })
      return event
    },

    updateEvent: (
      _: unknown,
      { id, input }: { id: string; input: { calendarId?: string; title?: string; description?: string; location?: string; start?: string; end?: string; allDay?: boolean; recurrence?: string; color?: string } },
      ctx: Context,
    ) => {
      const existing = ctx.db.prepare('SELECT * FROM calendar_events WHERE id = ?').get(id) as unknown as DbCalendarEvent | null
      if (!existing) throw new GraphQLError('Event not found')
      requireCalendarAccess(ctx, existing.calendar_id)

      const movingCalendar = input.calendarId !== undefined && input.calendarId !== existing.calendar_id
      if (movingCalendar) requireCalendarAccess(ctx, input.calendarId!)

      const fields: string[] = ["updated_at = datetime('now')"]
      const vals: (string | number | bigint | null)[] = []
      if (input.calendarId !== undefined) { fields.push('calendar_id = ?'); vals.push(input.calendarId) }
      if (input.title !== undefined) { fields.push('title = ?'); vals.push(input.title) }
      if (input.description !== undefined) { fields.push('description = ?'); vals.push(input.description) }
      if (input.location !== undefined) { fields.push('location = ?'); vals.push(input.location) }
      if (input.start !== undefined) { fields.push('start = ?'); vals.push(input.start) }
      if (input.end !== undefined) { fields.push('end = ?'); vals.push(input.end) }
      if (input.allDay !== undefined) { fields.push('all_day = ?'); vals.push(input.allDay ? 1 : 0) }
      if (input.recurrence !== undefined) { fields.push('recurrence = ?'); vals.push(input.recurrence) }
      if (input.color !== undefined) { fields.push('color = ?'); vals.push(input.color) }
      vals.push(id)

      ctx.db.prepare(`UPDATE calendar_events SET ${fields.join(', ')} WHERE id = ?`).run(...vals)
      const event = ctx.db.prepare('SELECT * FROM calendar_events WHERE id = ?').get(id) as unknown as DbCalendarEvent

      if (movingCalendar) {
        // Tell old calendar subscribers the event is gone; tell new calendar subscribers it arrived
        pubsub.publish('EVENT_CHANGED', existing.calendar_id, { action: 'DELETED', event: existing })
        pubsub.publish('EVENT_CHANGED', input.calendarId!, { action: 'CREATED', event })
      } else {
        pubsub.publish('EVENT_CHANGED', existing.calendar_id, { action: 'UPDATED', event })
      }
      return event
    },

    deleteEvent: (_: unknown, { id }: { id: string }, ctx: Context) => {
      const existing = ctx.db.prepare('SELECT * FROM calendar_events WHERE id = ?').get(id) as unknown as DbCalendarEvent | null
      if (!existing) throw new GraphQLError('Event not found')
      requireCalendarAccess(ctx, existing.calendar_id)
      ctx.db.prepare('DELETE FROM calendar_events WHERE id = ?').run(id)
      pubsub.publish('EVENT_CHANGED', existing.calendar_id, { action: 'DELETED', event: existing })
      return true
    },

    deleteOccurrence: (_: unknown, { id, date }: { id: string; date: string }, ctx: Context) => {
      const existing = ctx.db.prepare('SELECT * FROM calendar_events WHERE id = ?').get(id) as unknown as DbCalendarEvent | null
      if (!existing) throw new GraphQLError('Event not found')
      requireCalendarAccess(ctx, existing.calendar_id)

      const exceptions: string[] = existing.exceptions ? JSON.parse(existing.exceptions) as string[] : []
      if (!exceptions.includes(date)) exceptions.push(date)

      ctx.db.prepare("UPDATE calendar_events SET exceptions = ?, updated_at = datetime('now') WHERE id = ?")
        .run(JSON.stringify(exceptions), id)

      const event = ctx.db.prepare('SELECT * FROM calendar_events WHERE id = ?').get(id) as unknown as DbCalendarEvent
      pubsub.publish('EVENT_CHANGED', existing.calendar_id, { action: 'UPDATED', event })
      return event
    },
  },
}
