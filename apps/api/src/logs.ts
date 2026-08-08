import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify'
import { db } from '@family/db'
import { verifyAccessToken } from './auth/jwt.js'
import { parseCookieHeader, REFRESH_COOKIE } from './context.js'
import { appendClientLogs, readLogLines, listLogDates } from './logger.js'

function authUser(request: FastifyRequest) {
  const auth = request.headers.authorization
  if (auth?.startsWith('Bearer ')) {
    try {
      const payload = verifyAccessToken(auth.slice(7))
      return db.prepare('SELECT * FROM users WHERE id = ?').get(payload.userId) as { id: string } | null
    } catch { /* expired/invalid */ }
  }
  const cookie = request.headers.cookie ?? null
  const rt = parseCookieHeader(cookie, REFRESH_COOKIE)
  if (rt) {
    const stored = db.prepare(
      "SELECT user_id FROM refresh_tokens WHERE token = ? AND expires_at > datetime('now')",
    ).get(rt) as { user_id: string } | undefined
    if (stored) {
      return db.prepare('SELECT * FROM users WHERE id = ?').get(stored.user_id) as { id: string } | null
    }
  }
  return null
}

function isOwner(userId: string): boolean {
  return !!db
    .prepare("SELECT id FROM family_members WHERE user_id = ? AND role = 'OWNER' LIMIT 1")
    .get(userId)
}

export async function registerLogRoutes(app: FastifyInstance) {
  // POST /logs/client — any authenticated user can submit client log entries
  app.post('/logs/client', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = authUser(request)
    if (!user) return reply.status(401).send({ error: 'Unauthorized' })

    const body = request.body as { entries?: unknown[] }
    if (!Array.isArray(body?.entries) || body.entries.length === 0) {
      return reply.status(400).send({ error: 'entries must be a non-empty array' })
    }

    // Tag each entry with userId before writing
    const tagged = body.entries.map((e) => ({
      ...(typeof e === 'object' && e !== null ? e : { raw: e }),
      userId: user.id,
    }))

    appendClientLogs(tagged)
    return reply.send({ ok: true })
  })

  // GET /logs/server?date=YYYY-MM-DD — owner only
  app.get('/logs/server', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = authUser(request)
    if (!user || !isOwner(user.id)) return reply.status(403).send({ error: 'Forbidden' })

    const { date } = request.query as { date?: string }
    const lines = readLogLines('server', date ?? new Date().toISOString().slice(0, 10))
    return reply.send({ lines })
  })

  // GET /logs/client?date=YYYY-MM-DD — owner only
  app.get('/logs/client', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = authUser(request)
    if (!user || !isOwner(user.id)) return reply.status(403).send({ error: 'Forbidden' })

    const { date } = request.query as { date?: string }
    const lines = readLogLines('client', date ?? new Date().toISOString().slice(0, 10))
    return reply.send({ lines })
  })

  // GET /logs/dates — owner only, returns list of available log dates
  app.get('/logs/dates', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = authUser(request)
    if (!user || !isOwner(user.id)) return reply.status(403).send({ error: 'Forbidden' })

    return reply.send({ dates: listLogDates() })
  })
}
