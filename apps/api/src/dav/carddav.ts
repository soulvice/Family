import type { FastifyInstance } from 'fastify'
import { db } from '@family/db'
import type { DbUser } from '@family/db'
import { authenticateDav, davUnauthorized } from './auth.js'
import { multistatus, davResponse, escapeXml } from './xml.js'

const BASE = '/dav/carddav'

function vcardFromUser(user: DbUser): string {
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${user.display_name}`,
    `EMAIL;TYPE=INTERNET:${user.email}`,
    `UID:${user.id}@family`,
    'END:VCARD',
  ]
  return lines.join('\r\n')
}

export async function registerCardDav(app: FastifyInstance) {
  app.options(`${BASE}/*`, async (_req, reply) => {
    reply
      .header('DAV', '1, 2, addressbook')
      .header('Allow', 'OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, REPORT')
      .code(200).send()
  })

  app.route({
    method: 'PROPFIND' as never,
    url: `${BASE}/*`,
    handler: async (req, reply) => {
      const user = await authenticateDav(req)
      if (!user) return davUnauthorized(reply, 'Family CardDAV')

      reply.header('Content-Type', 'application/xml; charset=utf-8').code(207)

      // Get all family members visible to this user
      const contacts = db
        .prepare(`
          SELECT DISTINCT u.* FROM users u
          JOIN family_members m2 ON u.id = m2.user_id
          JOIN family_members m1 ON m1.family_id = m2.family_id
          WHERE m1.user_id = ?
        `)
        .all(user.id) as unknown as DbUser[]

      return reply.send(multistatus([
        davResponse(`${BASE}/addressbooks/${user.id}/`, [
          `        <D:resourcetype><D:collection/><CR:addressbook/></D:resourcetype>`,
          `        <D:displayname>Family Contacts</D:displayname>`,
        ].join('\n')),
        ...contacts.map((u) =>
          davResponse(`${BASE}/addressbooks/${user.id}/contacts/${u.id}.vcf`, [
            `        <D:resourcetype/>`,
            `        <D:getcontenttype>text/vcard; charset=utf-8</D:getcontenttype>`,
            `        <D:getetag>"${u.updated_at}"</D:getetag>`,
          ].join('\n')),
        ),
      ]))
    },
  })

  app.get(`${BASE}/addressbooks/:userId/contacts/:contactId.vcf`, async (req, reply) => {
    const user = await authenticateDav(req)
    if (!user) return davUnauthorized(reply, 'Family CardDAV')

    const { contactId } = req.params as { userId: string; contactId: string }
    const contact = db.prepare('SELECT * FROM users WHERE id = ?').get(contactId) as unknown as DbUser | null
    if (!contact) return reply.code(404).send()

    reply
      .header('Content-Type', 'text/vcard; charset=utf-8')
      .header('ETag', `"${contact.updated_at}"`)
      .send(vcardFromUser(contact))
  })
}
