import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify'
import { init, searchRandom, AssetTypeEnum, getAssetThumbnailPath, getPeopleThumbnailPath } from '@immich/sdk'
import { getImmichConfig } from './graphql/resolvers/immich.js'
import { verifyAccessToken } from './auth/jwt.js'

function authUser(request: FastifyRequest): boolean {
  // Bearer header (sent by urql / fetch calls)
  const auth = request.headers.authorization
  if (auth?.startsWith('Bearer ')) {
    try { verifyAccessToken(auth.slice(7)); return true } catch { /* invalid */ }
  }
  // ?token= query param — used by <img src> which can't send custom headers
  const qToken = (request.query as Record<string, string>)?.token
  if (qToken) {
    try { verifyAccessToken(qToken); return true } catch { /* invalid */ }
  }
  return false
}

function initSdk(): { apiBase: string; apiKey: string } | null {
  const { url, apiKey } = getImmichConfig()
  if (!url || !apiKey) return null
  const base = url.replace(/\/$/, '')
  const apiBase = base.endsWith('/api') ? base : `${base}/api`
  init({ baseUrl: apiBase, apiKey })
  return { apiBase, apiKey }
}

async function proxyThumbnail(assetId: string, size: string, reply: FastifyReply) {
  const cfg = initSdk()
  if (!cfg) return reply.status(503).send({ error: 'Immich not configured' })

  // getAssetThumbnailPath returns /assets/:id/thumbnail (relative to /api)
  const thumbnailUrl = `${cfg.apiBase}${getAssetThumbnailPath(assetId)}?size=${size}`
  const res = await fetch(thumbnailUrl, { headers: { 'x-api-key': cfg.apiKey } }).catch(() => null)
  if (!res?.ok) return reply.status(res?.status ?? 502).send({ error: 'Immich error' })

  const ct = res.headers.get('content-type') ?? 'image/jpeg'
  reply.header('Content-Type', ct)
  reply.header('Cache-Control', 'public, max-age=86400')
  return reply.send(Buffer.from(await res.arrayBuffer()))
}

export async function registerImmichRoutes(app: FastifyInstance) {
  // Public — used by the login page wallpaper (no auth needed, API key stays server-side)
  app.get('/immich/wallpaper', async (_request: FastifyRequest, reply: FastifyReply) => {
    const cfg = initSdk()
    if (!cfg) return reply.status(204).send()

    const result = await searchRandom({ randomSearchDto: { type: AssetTypeEnum.Image, size: 5 } }).catch(() => null)
    if (!result?.length) return reply.status(204).send()

    const pick = result[Math.floor(Math.random() * result.length)]!
    return proxyThumbnail(pick.id, 'preview', reply)
  })

  // Authenticated — face thumbnail for a named person
  app.get(
    '/immich/person/:personId/thumbnail',
    async (request: FastifyRequest<{ Params: { personId: string }; Querystring: { token?: string } }>, reply: FastifyReply) => {
      if (!authUser(request)) return reply.status(401).send({ error: 'Unauthorized' })
      const cfg = initSdk()
      if (!cfg) return reply.status(503).send({ error: 'Immich not configured' })
      const url = `${cfg.apiBase}${getPeopleThumbnailPath(request.params.personId)}`
      const res = await fetch(url, { headers: { 'x-api-key': cfg.apiKey } }).catch(() => null)
      if (!res?.ok) return reply.status(res?.status ?? 502).send({ error: 'Immich error' })
      const ct = res.headers.get('content-type') ?? 'image/jpeg'
      reply.header('Content-Type', ct)
      reply.header('Cache-Control', 'public, max-age=3600')
      return reply.send(Buffer.from(await res.arrayBuffer()))
    },
  )

  // Authenticated — used by the in-app photos page
  app.get(
    '/immich/thumbnail/:assetId',
    async (request: FastifyRequest<{ Params: { assetId: string }; Querystring: { size?: string; token?: string } }>, reply: FastifyReply) => {
      if (!authUser(request)) return reply.status(401).send({ error: 'Unauthorized' })
      const size = request.query.size === 'thumbnail' ? 'thumbnail' : 'preview'
      return proxyThumbnail(request.params.assetId, size, reply)
    },
  )
}
