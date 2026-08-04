import type { FastifyInstance } from 'fastify'
import { db } from '@family/db'
import type { DbFile, DbFolder, DbFamily, DbFamilyMember } from '@family/db'
import { authenticateDav, davUnauthorized } from './auth.js'
import { multistatus, davResponse, escapeXml } from './xml.js'
import { presignedGetUrl, presignedPutUrl, deleteObject, s3Key, getBucket } from '../s3/index.js'

const BASE = '/dav/webdav'

export async function registerWebDav(app: FastifyInstance) {
  app.options(`${BASE}/*`, async (_req, reply) => {
    reply
      .header('DAV', '1, 2')
      .header('Allow', 'OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, MKCOL')
      .code(200).send()
  })

  app.route({
    method: 'PROPFIND' as never,
    url: `${BASE}/*`,
    handler: async (req, reply) => {
      const user = await authenticateDav(req)
      if (!user) return davUnauthorized(reply, 'Family WebDAV')

      const path = ((req.params as { '*': string })['*'] ?? '').replace(/^\/+|\/+$/g, '')
      reply.header('Content-Type', 'application/xml; charset=utf-8').code(207)

      if (!path) {
        const memberships = db
          .prepare('SELECT f.* FROM families f JOIN family_members m ON f.id = m.family_id WHERE m.user_id = ?')
          .all(user.id) as unknown as DbFamily[]
        return reply.send(multistatus([
          davResponse(`${BASE}/`, `        <D:resourcetype><D:collection/></D:resourcetype>\n        <D:displayname>Files</D:displayname>`),
          ...memberships.map((f) =>
            davResponse(`${BASE}/${f.id}/`, `        <D:resourcetype><D:collection/></D:resourcetype>\n        <D:displayname>${escapeXml(f.name)}</D:displayname>`),
          ),
        ]))
      }

      const parts = path.split('/')
      const familyId = parts[0]
      const member = db
        .prepare('SELECT id FROM family_members WHERE family_id = ? AND user_id = ?')
        .get(familyId, user.id)
      if (!member) return reply.code(403).send()

      if (parts.length === 1) {
        const folders = db.prepare('SELECT * FROM folders WHERE family_id = ? AND parent_id IS NULL').all(familyId) as unknown as DbFolder[]
        const files = db.prepare('SELECT * FROM files WHERE family_id = ? AND folder_id IS NULL').all(familyId) as unknown as DbFile[]
        const fileRows = await Promise.all(files.map(async (f) => ({
          ...f,
          downloadUrl: await presignedGetUrl(f.s3_key),
        })))

        return reply.send(multistatus([
          davResponse(`${BASE}/${familyId}/`, `        <D:resourcetype><D:collection/></D:resourcetype>`),
          ...folders.map((f) =>
            davResponse(`${BASE}/${familyId}/${f.id}/`, [
              `        <D:resourcetype><D:collection/></D:resourcetype>`,
              `        <D:displayname>${escapeXml(f.name)}</D:displayname>`,
            ].join('\n')),
          ),
          ...fileRows.map((f) =>
            davResponse(`${BASE}/${familyId}/${f.id}`, [
              `        <D:resourcetype/>`,
              `        <D:displayname>${escapeXml(f.name)}</D:displayname>`,
              `        <D:getcontenttype>${escapeXml(f.mime_type)}</D:getcontenttype>`,
              `        <D:getcontentlength>${f.size}</D:getcontentlength>`,
              `        <D:getlastmodified>${new Date(f.updated_at).toUTCString()}</D:getlastmodified>`,
            ].join('\n')),
          ),
        ]))
      }

      return reply.code(404).send()
    },
  })

  app.get(`${BASE}/:familyId/:fileId`, async (req, reply) => {
    const user = await authenticateDav(req)
    if (!user) return davUnauthorized(reply, 'Family WebDAV')

    const { familyId, fileId } = req.params as { familyId: string; fileId: string }
    const member = db.prepare('SELECT id FROM family_members WHERE family_id = ? AND user_id = ?').get(familyId, user.id)
    if (!member) return reply.code(403).send()

    const file = db.prepare('SELECT * FROM files WHERE id = ? AND family_id = ?').get(fileId, familyId) as unknown as DbFile | null
    if (!file) return reply.code(404).send()

    const url = await presignedGetUrl(file.s3_key)
    reply.redirect(url, 302)
  })

  app.put(`${BASE}/:familyId/*`, async (req, reply) => {
    const user = await authenticateDav(req)
    if (!user) return davUnauthorized(reply, 'Family WebDAV')

    const { familyId } = req.params as { familyId: string; '*': string }
    const pathStr = ((req.params as { '*': string })['*'] ?? '').split('/')
    const fileName = pathStr[pathStr.length - 1] ?? 'upload'

    const member = db.prepare('SELECT id FROM family_members WHERE family_id = ? AND user_id = ?').get(familyId, user.id)
    if (!member) return reply.code(403).send()

    const contentType = (req.headers['content-type'] as string) ?? 'application/octet-stream'
    const contentLength = parseInt((req.headers['content-length'] as string) ?? '0', 10)
    const id = crypto.randomUUID()
    const key = s3Key(familyId, 'files', 'webdav', id, fileName)

    db.prepare('INSERT INTO files (id, family_id, uploaded_by, name, s3_key, bucket, size, mime_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, familyId, user.id, fileName, key, getBucket(), contentLength, contentType)

    const uploadUrl = await presignedPutUrl(key, contentType)
    reply.header('Location', uploadUrl).code(201).send()
  })

  app.delete(`${BASE}/:familyId/:resourceId`, async (req, reply) => {
    const user = await authenticateDav(req)
    if (!user) return davUnauthorized(reply, 'Family WebDAV')

    const { familyId, resourceId } = req.params as { familyId: string; resourceId: string }
    const member = db.prepare('SELECT id FROM family_members WHERE family_id = ? AND user_id = ?').get(familyId, user.id)
    if (!member) return reply.code(403).send()

    const file = db.prepare('SELECT * FROM files WHERE id = ? AND family_id = ?').get(resourceId, familyId) as unknown as DbFile | null
    if (file) {
      await deleteObject(file.s3_key)
      db.prepare('DELETE FROM files WHERE id = ?').run(resourceId)
      return reply.code(204).send()
    }

    const folder = db.prepare('SELECT id FROM folders WHERE id = ? AND family_id = ?').get(resourceId, familyId)
    if (folder) {
      db.prepare('DELETE FROM folders WHERE id = ?').run(resourceId)
      return reply.code(204).send()
    }

    reply.code(404).send()
  })

  app.route({
    method: 'MKCOL' as never,
    url: `${BASE}/:familyId/*`,
    handler: async (req, reply) => {
      const user = await authenticateDav(req)
      if (!user) return davUnauthorized(reply, 'Family WebDAV')

      const { familyId } = req.params as { familyId: string }
      const name = ((req.params as { '*': string })['*'] ?? '').replace(/\/+$/, '').split('/').pop() ?? 'New Folder'

      const member = db.prepare('SELECT id FROM family_members WHERE family_id = ? AND user_id = ?').get(familyId, user.id)
      if (!member) return reply.code(403).send()

      db.prepare('INSERT INTO folders (id, family_id, name, created_by) VALUES (?, ?, ?, ?)')
        .run(crypto.randomUUID(), familyId, name, user.id)
      reply.code(201).send()
    },
  })
}
