import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify'
import { db } from '@family/db'
import type { DbUser, DbFile, DbMedication } from '@family/db'
import { streamObject, uploadStream } from './s3/index.js'
import { verifyAccessToken, verifyDownloadToken } from './auth/jwt.js'
import { parseCookieHeader, REFRESH_COOKIE } from './context.js'
import type { Readable } from 'node:stream'

function authUser(request: FastifyRequest): DbUser | null {
  const auth = request.headers.authorization
  if (auth?.startsWith('Bearer ')) {
    try {
      const payload = verifyAccessToken(auth.slice(7))
      return db.prepare('SELECT * FROM users WHERE id = ?').get(payload.userId) as unknown as DbUser | null
    } catch { /* expired/invalid */ }
  }
  // Fallback: refresh token cookie (sent automatically by browser)
  const cookie = request.headers.cookie ?? null
  const rt = parseCookieHeader(cookie, REFRESH_COOKIE)
  if (rt) {
    const stored = db.prepare(
      "SELECT user_id FROM refresh_tokens WHERE token = ? AND expires_at > datetime('now')",
    ).get(rt) as { user_id: string } | undefined
    if (stored) {
      return db.prepare('SELECT * FROM users WHERE id = ?').get(stored.user_id) as unknown as DbUser | null
    }
  }
  return null
}

async function sendAsset(reply: FastifyReply, key: string) {
  try {
    const { body, contentType, contentLength } = await streamObject(key)
    reply.header('Content-Type', contentType)
    if (contentLength != null) reply.header('Content-Length', contentLength)
    // Cache for 7 days — content is addressed by UUID key so changes = new key
    reply.header('Cache-Control', 'public, max-age=604800, immutable')
    return reply.send(body)
  } catch {
    return reply.status(404).send({ error: 'Not found' })
  }
}

export async function registerAssetRoutes(app: FastifyInstance) {
  // File upload — proxied through API to avoid S3 CORS issues.
  // Scoped plugin so the catch-all content-type parser only applies here.
  app.register(async (sub) => {
    // Remove inherited parsers (json, text/plain) so ALL content types hit our handler as raw streams.
    sub.removeAllContentTypeParsers()
    sub.addContentTypeParser('*', (_req, payload, done) => done(null, payload))

    sub.put<{ Params: { fileId: string } }>('/upload/:fileId', { bodyLimit: 2 * 1024 * 1024 * 1024 }, async (request, reply) => {
      const caller = authUser(request)
      if (!caller) return reply.status(401).send({ error: 'Unauthorized' })

      const file = db.prepare('SELECT * FROM files WHERE id = ?').get(request.params.fileId) as unknown as DbFile | null
      if (!file) return reply.status(404).send({ error: 'Not found' })

      const member = db.prepare('SELECT role FROM family_members WHERE family_id = ? AND user_id = ?').get(file.family_id, caller.id)
      if (!member) return reply.status(403).send({ error: 'Forbidden' })

      await uploadStream(file.s3_key, request.body as Readable, file.mime_type, file.size)
      return reply.send({ ok: true })
    })
  })

  // ─── Short link route ───────────────────────────────────────────────────────
  // Members-only short links: /f/:shortId
  // Unauthenticated visitors are redirected to a React landing page that prompts login.
  app.get<{ Params: { shortId: string } }>('/f/:shortId', async (request, reply) => {
    const caller = authUser(request)
    if (!caller) return reply.redirect(`/share/${request.params.shortId}`)

    const link = db
      .prepare("SELECT * FROM file_links WHERE id = ? AND (expires_at IS NULL OR expires_at > datetime('now'))")
      .get(request.params.shortId) as { file_id: string } | null
    if (!link) return reply.status(404).send({ error: 'Link not found or expired' })

    const file = db.prepare('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL').get(link.file_id) as unknown as DbFile | null
    if (!file) return reply.status(404).send({ error: 'Not found' })

    const member = db.prepare('SELECT role FROM family_members WHERE family_id = ? AND user_id = ?').get(file.family_id, caller.id)
    if (!member) return reply.status(403).send({ error: 'Forbidden' })

    const filename = encodeURIComponent(file.name)
    reply.header('Content-Disposition', `attachment; filename="${filename}"; filename*=UTF-8''${filename}`)
    reply.header('Cache-Control', 'private, max-age=3600')
    return sendAsset(reply, file.s3_key)
  })

  // ─── File serve route ───────────────────────────────────────────────────────
  // URL format: /file/:fileId/<filename>  (filename is cosmetic — fileId drives lookup)
  // Auth: session (Bearer / cookie) OR short-lived download token (?tok=<jwt>)
  app.get<{ Params: { '*': string }; Querystring: { tok?: string } }>('/file/*', async (request, reply) => {
    const segments = request.params['*'].split('/')
    const fileId = segments[0]
    if (!fileId) return reply.status(400).send({ error: 'Missing file id' })

    const file = db.prepare('SELECT * FROM files WHERE id = ?').get(fileId) as unknown as DbFile | null
    if (!file) return reply.status(404).send({ error: 'Not found' })
    if ((file as DbFile & { deleted_at?: string | null }).deleted_at) return reply.status(404).send({ error: 'Not found' })

    // Auth: download token takes precedence (used for password-protected files)
    const tok = request.query.tok
    if (tok) {
      const payload = verifyDownloadToken(tok)
      if (!payload || payload.fileId !== fileId) return reply.status(403).send({ error: 'Invalid or expired download token' })
    } else {
      const caller = authUser(request)
      if (!caller) return reply.status(401).send({ error: 'Unauthorized' })

      const member = db.prepare('SELECT role FROM family_members WHERE family_id = ? AND user_id = ?').get(file.family_id, caller.id) as { role: string } | null
      if (!member) return reply.status(403).send({ error: 'Forbidden' })

      const restricted = (file as DbFile & { restricted_to_user_id?: string | null }).restricted_to_user_id
      if (restricted && restricted !== caller.id) {
        const privileged = ['OWNER', 'PARENT', 'GUARDIAN'].includes(member.role)
        if (!privileged) return reply.status(403).send({ error: 'Forbidden' })
      }
    }

    const filename = encodeURIComponent(file.name)
    reply.header('Content-Disposition', `attachment; filename="${filename}"; filename*=UTF-8''${filename}`)
    reply.header('Cache-Control', 'private, max-age=3600')
    return sendAsset(reply, file.s3_key)
  })

  // Avatar — no auth required; UUIDs are unguessable and avatars are non-sensitive
  app.get('/asset/avatar/:userId', async (request: FastifyRequest<{ Params: { userId: string } }>, reply: FastifyReply) => {
    const user = db.prepare('SELECT avatar_url FROM users WHERE id = ?').get(request.params.userId) as { avatar_url: string | null } | null
    if (!user?.avatar_url) return reply.status(404).send({ error: 'No avatar' })
    return sendAsset(reply, user.avatar_url)
  })

  // File — requires auth; caller must be a family member with access to the file
  app.get('/asset/file/:fileId', async (request: FastifyRequest<{ Params: { fileId: string } }>, reply: FastifyReply) => {
    const caller = authUser(request)
    if (!caller) return reply.status(401).send({ error: 'Unauthorized' })

    const file = db.prepare('SELECT * FROM files WHERE id = ?').get(request.params.fileId) as unknown as DbFile | null
    if (!file) return reply.status(404).send({ error: 'Not found' })

    // Trashed files are not accessible
    if ((file as DbFile & { deleted_at?: string | null }).deleted_at) {
      return reply.status(404).send({ error: 'Not found' })
    }

    // Verify caller is a member of the file's family
    const member = db.prepare('SELECT role FROM family_members WHERE family_id = ? AND user_id = ?').get(file.family_id, caller.id) as { role: string } | null
    if (!member) return reply.status(403).send({ error: 'Forbidden' })

    // Check member-level restriction (password check is at the GraphQL layer only)
    const restricted = (file as DbFile & { restricted_to_user_id?: string | null }).restricted_to_user_id
    if (restricted && restricted !== caller.id) {
      const privileged = ['OWNER', 'PARENT', 'GUARDIAN'].includes(member.role)
      if (!privileged) return reply.status(403).send({ error: 'Forbidden' })
    }

    reply.header('Content-Disposition', `attachment; filename="${encodeURIComponent(file.name)}"`)
    return sendAsset(reply, file.s3_key)
  })

  // Medication photo — requires auth; caller must be a privileged family member
  app.get('/asset/medication/:medicationId', async (request: FastifyRequest<{ Params: { medicationId: string } }>, reply: FastifyReply) => {
    const caller = authUser(request)
    if (!caller) return reply.status(401).send({ error: 'Unauthorized' })

    const med = db.prepare('SELECT * FROM medications WHERE id = ?').get(request.params.medicationId) as unknown as DbMedication | null
    if (!med?.photo_s3_key) return reply.status(404).send({ error: 'Not found' })

    const member = db.prepare(
      "SELECT role FROM family_members WHERE family_id = ? AND user_id = ? AND role IN ('OWNER','PARENT','GUARDIAN')",
    ).get(med.family_id, caller.id)
    if (!member) return reply.status(403).send({ error: 'Forbidden' })

    return sendAsset(reply, med.photo_s3_key)
  })
}
