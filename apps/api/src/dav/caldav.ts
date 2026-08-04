import type { FastifyInstance } from 'fastify'
import { db } from '@family/db'
import type { DbCalendar, DbCalendarEvent, DbReminder, DbUser } from '@family/db'
import { authenticateDav, davUnauthorized } from './auth.js'
import { multistatus, davResponse, escapeXml } from './xml.js'
import { eventToIcal, parseIcalEvent, reminderToIcal, parseIcalTodo } from './ical.js'

const BASE = '/dav/caldav'

function calendarHref(userId: string, calUid: string) {
  return `${BASE}/calendars/${userId}/${calUid}/`
}

function eventHref(userId: string, calUid: string, eventUid: string) {
  return `${BASE}/calendars/${userId}/${calUid}/${eventUid}.ics`
}

function remindersHref(userId: string) {
  return `${BASE}/reminders/${userId}/`
}

function reminderHref(userId: string, icalUid: string) {
  return `${BASE}/reminders/${userId}/${icalUid}.ics`
}

function calendarProps(cal: DbCalendar): string {
  return [
    `        <D:resourcetype><D:collection/><C:calendar/></D:resourcetype>`,
    `        <D:displayname>${escapeXml(cal.name)}</D:displayname>`,
    `        <CS:calendar-color>${escapeXml(cal.color)}</CS:calendar-color>`,
    `        <C:supported-calendar-component-set><C:comp name="VEVENT"/></C:supported-calendar-component-set>`,
  ].join('\n')
}

const remindersCollectionProps = [
  `        <D:resourcetype><D:collection/><C:calendar/></D:resourcetype>`,
  `        <D:displayname>Reminders</D:displayname>`,
  `        <C:supported-calendar-component-set><C:comp name="VTODO"/></C:supported-calendar-component-set>`,
].join('\n')

export async function registerCalDav(app: FastifyInstance) {
  app.options(`${BASE}/*`, async (_req, reply) => {
    reply
      .header('DAV', '1, 2, calendar-access')
      .header('Allow', 'OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, REPORT')
      .code(200).send()
  })

  app.route({
    method: 'PROPFIND' as never,
    url: `${BASE}/*`,
    handler: async (req, reply) => {
      const user = await authenticateDav(req)
      if (!user) return davUnauthorized(reply, 'Family CalDAV')

      const path = (req.params as { '*': string })['*'] ?? ''
      reply.header('Content-Type', 'application/xml; charset=utf-8').code(207)

      if (!path || path === '' || path.startsWith('principals/')) {
        return reply.send(multistatus([
          davResponse(`${BASE}/calendars/${user.id}/`, [
            `        <D:resourcetype><D:collection/><C:calendar-home-set/></D:resourcetype>`,
            `        <D:displayname>${escapeXml(user.display_name)}</D:displayname>`,
            `        <C:calendar-home-set><D:href>${BASE}/calendars/${user.id}/</D:href></C:calendar-home-set>`,
            `        <D:current-user-principal><D:href>${BASE}/principals/${user.id}/</D:href></D:current-user-principal>`,
          ].join('\n')),
        ]))
      }

      const calHomeMatch = path.match(/^calendars\/([^/]+)\/?$/)
      if (calHomeMatch) {
        const calendars = db
          .prepare(`
            SELECT c.* FROM calendars c
            JOIN family_members m ON c.family_id = m.family_id
            WHERE m.user_id = ? AND (c.owner_id = ? OR c.owner_id IS NULL)
          `)
          .all(user.id, user.id) as unknown as DbCalendar[]

        return reply.send(multistatus([
          ...calendars.map((cal) => davResponse(calendarHref(user.id, cal.cal_dav_uid), calendarProps(cal))),
          davResponse(remindersHref(user.id), remindersCollectionProps),
        ]))
      }

      const remindersHomeMatch = path.match(/^reminders\/([^/]+)\/?$/)
      if (remindersHomeMatch) {
        const reminders = db.prepare('SELECT * FROM reminders WHERE owner_id = ?').all(user.id) as unknown as DbReminder[]
        return reply.send(multistatus([
          davResponse(remindersHref(user.id), remindersCollectionProps),
          ...reminders.map((r) =>
            davResponse(reminderHref(user.id, r.ical_uid), [
              `        <D:resourcetype/>`,
              `        <D:getcontenttype>text/calendar; charset=utf-8</D:getcontenttype>`,
              `        <D:getetag>"${r.updated_at}"</D:getetag>`,
            ].join('\n')),
          ),
        ]))
      }

      const calMatch = path.match(/^calendars\/([^/]+)\/([^/]+)\/?$/)
      if (calMatch) {
        const [, , calUid] = calMatch
        const calendar = db.prepare('SELECT * FROM calendars WHERE cal_dav_uid = ?').get(calUid) as unknown as DbCalendar | null
        if (!calendar) return reply.code(404).send()

        const events = db.prepare('SELECT * FROM calendar_events WHERE calendar_id = ?').all(calendar.id) as unknown as DbCalendarEvent[]
        return reply.send(multistatus([
          davResponse(calendarHref(user.id, calUid), calendarProps(calendar)),
          ...events.map((e) =>
            davResponse(eventHref(user.id, calUid, e.ical_uid), [
              `        <D:resourcetype/>`,
              `        <D:getcontenttype>text/calendar; charset=utf-8</D:getcontenttype>`,
              `        <D:getetag>"${e.updated_at}"</D:getetag>`,
            ].join('\n')),
          ),
        ]))
      }

      return reply.code(404).send()
    },
  })

  app.route({
    method: 'REPORT' as never,
    url: `${BASE}/calendars/:userId/:calUid/`,
    handler: async (req, reply) => {
      const user = await authenticateDav(req)
      if (!user) return davUnauthorized(reply, 'Family CalDAV')

      const { calUid } = req.params as { userId: string; calUid: string }
      const calendar = db.prepare('SELECT * FROM calendars WHERE cal_dav_uid = ?').get(calUid) as unknown as DbCalendar | null
      if (!calendar) return reply.code(404).send()

      const events = db.prepare('SELECT * FROM calendar_events WHERE calendar_id = ?').all(calendar.id) as unknown as DbCalendarEvent[]
      reply.header('Content-Type', 'application/xml; charset=utf-8').code(207)
      return reply.send(multistatus(
        events.map((e) =>
          davResponse(eventHref(user.id, calUid, e.ical_uid), [
            `        <D:resourcetype/>`,
            `        <D:getcontenttype>text/calendar; charset=utf-8</D:getcontenttype>`,
            `        <D:getetag>"${e.updated_at}"</D:getetag>`,
            `        <C:calendar-data>${escapeXml(eventToIcal(e))}</C:calendar-data>`,
          ].join('\n')),
        ),
      ))
    },
  })

  // ─── Reminders (VTODO) ──────────────────────────────────────────────────────

  app.route({
    method: 'REPORT' as never,
    url: `${BASE}/reminders/:userId/`,
    handler: async (req, reply) => {
      const user = await authenticateDav(req)
      if (!user) return davUnauthorized(reply, 'Family CalDAV')

      const reminders = db.prepare('SELECT * FROM reminders WHERE owner_id = ?').all(user.id) as unknown as DbReminder[]
      reply.header('Content-Type', 'application/xml; charset=utf-8').code(207)
      return reply.send(multistatus(
        reminders.map((r) =>
          davResponse(reminderHref(user.id, r.ical_uid), [
            `        <D:resourcetype/>`,
            `        <D:getcontenttype>text/calendar; charset=utf-8</D:getcontenttype>`,
            `        <D:getetag>"${r.updated_at}"</D:getetag>`,
            `        <C:calendar-data>${escapeXml(reminderToIcal(r))}</C:calendar-data>`,
          ].join('\n')),
        ),
      ))
    },
  })

  app.get(`${BASE}/reminders/:userId/:icalUid.ics`, async (req, reply) => {
    const user = await authenticateDav(req)
    if (!user) return davUnauthorized(reply, 'Family CalDAV')

    const { icalUid } = req.params as { userId: string; icalUid: string }
    const reminder = db.prepare('SELECT * FROM reminders WHERE ical_uid = ? AND owner_id = ?').get(icalUid, user.id) as unknown as DbReminder | null
    if (!reminder) return reply.code(404).send()

    reply
      .header('Content-Type', 'text/calendar; charset=utf-8')
      .header('ETag', `"${reminder.updated_at}"`)
      .send(reminderToIcal(reminder))
  })

  app.put(`${BASE}/reminders/:userId/:icalUid.ics`, async (req, reply) => {
    const user = await authenticateDav(req)
    if (!user) return davUnauthorized(reply, 'Family CalDAV')

    const { icalUid } = req.params as { userId: string; icalUid: string }
    const body = req.body as string
    const parsed = parseIcalTodo(body)
    const uid = parsed.ical_uid || icalUid

    const existing = db.prepare('SELECT id FROM reminders WHERE ical_uid = ? AND owner_id = ?').get(uid, user.id)
    if (existing) {
      const fields: string[] = ["updated_at = datetime('now')"]
      const vals: (string | number | bigint | null)[] = []
      if (parsed.title) { fields.push('title = ?'); vals.push(parsed.title) }
      if (parsed.notes !== undefined) { fields.push('notes = ?'); vals.push(parsed.notes) }
      if (parsed.due_at !== undefined) { fields.push('due_at = ?'); vals.push(parsed.due_at) }
      if (parsed.done !== undefined) { fields.push('done = ?'); vals.push(parsed.done) }
      if (parsed.done_at !== undefined) { fields.push('done_at = ?'); vals.push(parsed.done_at) }
      vals.push(uid, user.id)
      db.prepare(`UPDATE reminders SET ${fields.join(', ')} WHERE ical_uid = ? AND owner_id = ?`).run(...vals)
      return reply.code(204).send()
    }

    db.prepare(
      'INSERT INTO reminders (id, owner_id, title, notes, due_at, done, done_at, ical_uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      crypto.randomUUID(), user.id,
      parsed.title ?? 'Untitled', parsed.notes ?? null, parsed.due_at ?? null,
      parsed.done ?? 0, parsed.done_at ?? null, uid,
    )
    reply.header('Location', reminderHref(user.id, uid)).code(201).send()
  })

  app.delete(`${BASE}/reminders/:userId/:icalUid.ics`, async (req, reply) => {
    const user = await authenticateDav(req)
    if (!user) return davUnauthorized(reply, 'Family CalDAV')

    const { icalUid } = req.params as { userId: string; icalUid: string }
    const reminder = db.prepare('SELECT id FROM reminders WHERE ical_uid = ? AND owner_id = ?').get(icalUid, user.id)
    if (!reminder) return reply.code(404).send()

    db.prepare('DELETE FROM reminders WHERE ical_uid = ? AND owner_id = ?').run(icalUid, user.id)
    reply.code(204).send()
  })

  // ─── Events (VEVENT) ─────────────────────────────────────────────────────────

  app.get(`${BASE}/calendars/:userId/:calUid/:eventUid.ics`, async (req, reply) => {
    const user = await authenticateDav(req)
    if (!user) return davUnauthorized(reply, 'Family CalDAV')

    const { eventUid } = req.params as { userId: string; calUid: string; eventUid: string }
    const event = db.prepare('SELECT * FROM calendar_events WHERE ical_uid = ?').get(eventUid) as unknown as DbCalendarEvent | null
    if (!event) return reply.code(404).send()

    reply
      .header('Content-Type', 'text/calendar; charset=utf-8')
      .header('ETag', `"${event.updated_at}"`)
      .send(eventToIcal(event))
  })

  app.put(`${BASE}/calendars/:userId/:calUid/:eventUid.ics`, async (req, reply) => {
    const user = await authenticateDav(req)
    if (!user) return davUnauthorized(reply, 'Family CalDAV')

    const { calUid, eventUid } = req.params as { userId: string; calUid: string; eventUid: string }
    const calendar = db.prepare('SELECT * FROM calendars WHERE cal_dav_uid = ?').get(calUid) as unknown as DbCalendar | null
    if (!calendar) return reply.code(404).send()

    const body = req.body as string
    const parsed = parseIcalEvent(body)
    const uid = parsed.ical_uid || eventUid

    const existing = db.prepare('SELECT id FROM calendar_events WHERE ical_uid = ?').get(uid)
    if (existing) {
      const fields: string[] = ["updated_at = datetime('now')"]
      const vals: (string | number | bigint | null)[] = []
      if (parsed.title) { fields.push('title = ?'); vals.push(parsed.title) }
      if (parsed.description !== undefined) { fields.push('description = ?'); vals.push(parsed.description) }
      if (parsed.location !== undefined) { fields.push('location = ?'); vals.push(parsed.location) }
      if (parsed.start) { fields.push('start = ?'); vals.push(parsed.start) }
      if (parsed.end) { fields.push('end = ?'); vals.push(parsed.end) }
      if (parsed.all_day !== undefined) { fields.push('all_day = ?'); vals.push(parsed.all_day ? 1 : 0) }
      if (parsed.recurrence !== undefined) { fields.push('recurrence = ?'); vals.push(parsed.recurrence) }
      vals.push(uid)
      db.prepare(`UPDATE calendar_events SET ${fields.join(', ')} WHERE ical_uid = ?`).run(...vals)
      return reply.code(204).send()
    }

    db.prepare(
      'INSERT INTO calendar_events (id, calendar_id, title, description, location, start, end, all_day, recurrence, ical_uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      crypto.randomUUID(), calendar.id,
      parsed.title ?? 'Untitled', parsed.description ?? null, parsed.location ?? null,
      parsed.start ?? new Date().toISOString(), parsed.end ?? new Date().toISOString(),
      parsed.all_day ? 1 : 0, parsed.recurrence ?? null, uid,
    )
    reply.header('Location', eventHref(user.id, calUid, uid)).code(201).send()
  })

  app.delete(`${BASE}/calendars/:userId/:calUid/:eventUid.ics`, async (req, reply) => {
    const user = await authenticateDav(req)
    if (!user) return davUnauthorized(reply, 'Family CalDAV')

    const { eventUid } = req.params as { userId: string; calUid: string; eventUid: string }
    const event = db.prepare('SELECT id FROM calendar_events WHERE ical_uid = ?').get(eventUid)
    if (!event) return reply.code(404).send()

    db.prepare('DELETE FROM calendar_events WHERE ical_uid = ?').run(eventUid)
    reply.code(204).send()
  })
}
