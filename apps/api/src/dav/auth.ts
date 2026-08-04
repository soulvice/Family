import { db } from '@family/db'
import type { DbUser } from '@family/db'
import { verifyPassword } from '../auth/password.js'
import type { FastifyRequest, FastifyReply } from 'fastify'

export async function authenticateDav(req: FastifyRequest): Promise<DbUser | null> {
  const authHeader = req.headers['authorization']
  if (!authHeader?.startsWith('Basic ')) return null

  let decoded: string
  try {
    decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf-8')
  } catch {
    return null
  }

  const colon = decoded.indexOf(':')
  if (colon === -1) return null

  const email = decoded.slice(0, colon)
  const password = decoded.slice(colon + 1)

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as unknown as DbUser | null
  if (!user) return null

  const valid = await verifyPassword(password, user.password_hash)
  return valid ? user : null
}

export function davUnauthorized(reply: FastifyReply, realm: string) {
  reply
    .header('WWW-Authenticate', `Basic realm="${realm}"`)
    .code(401)
    .send('Unauthorized')
}
