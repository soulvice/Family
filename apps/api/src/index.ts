import 'dotenv/config'
import Fastify, { type FastifyRequest, type FastifyReply } from 'fastify'
import cors from '@fastify/cors'
import websocket from '@fastify/websocket'
import { createYoga } from 'graphql-yoga'
import { makeServer as makeGqlWsServer } from 'graphql-ws'
import { schema } from './graphql/schema.js'
import { createContext, createWsContext } from './context.js'
import { registerDavRoutes } from './dav/index.js'
import { registerAssetRoutes } from './asset.js'
import { registerImmichRoutes } from './immich.js'
import { registerLogRoutes } from './logs.js'
import { db } from '@family/db'
import type { DbFile } from '@family/db'
import { reconfigureS3, deleteObject } from './s3/index.js'
import { startEmailPoller } from './email/imap.js'
import { serverLogFile } from './logger.js'

// Apply any S3 config overrides stored in the DB (set via admin settings UI).
// Falls back to env vars (already loaded into the s3 module defaults) when no DB row exists.
{
  const keys = ['endpoint', 'bucket', 'region', 'access_key_id', 'secret_access_key'] as const
  const overrides: Record<string, string> = {}
  for (const k of keys) {
    const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(`s3.${k}`) as { value: string } | undefined
    if (row?.value) {
      const camel = k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()) as string
      overrides[camel] = row.value
    }
  }
  if (Object.keys(overrides).length > 0) reconfigureS3(overrides)
}

const PORT = Number(process.env.PORT ?? 6767)
const isDev = process.env.NODE_ENV !== 'production'

const app = Fastify({
  logger: {
    level: isDev ? 'debug' : 'info',
    transport: isDev
      ? {
          targets: [
            { target: 'pino-pretty', level: 'debug', options: {} },
            { target: 'pino/file', level: 'info', options: { destination: serverLogFile(), mkdir: true } },
          ],
        }
      : {
          target: 'pino/file',
          options: { destination: serverLogFile(), mkdir: true },
        },
  },
})

await app.register(cors, { origin: true, credentials: true })
await app.register(websocket)

const yoga = createYoga<{ cookieJar: string[] }>({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  schema: schema as any,
  context: ({ request, cookieJar }: { request: Request; cookieJar?: string[] }) =>
    createContext(request, cookieJar ?? []),
  graphqlEndpoint: '/graphql',
  landingPage: isDev,
  logging: {
    debug: (msg) => app.log.debug(msg),
    info: (msg) => app.log.info(msg),
    warn: (msg) => app.log.warn(msg),
    error: (msg) => app.log.error(msg),
  },
})

// @fastify/websocket v11 passes the raw ws.WebSocket as first arg (not a wrapped connection
// object), so the graphql-ws @fastify/websocket adapter breaks. Build the bridge manually.
interface RawWsSocket {
  protocol: string
  readyState: number  // 0=CONNECTING 1=OPEN 2=CLOSING 3=CLOSED
  send(data: string, cb: (err?: Error) => void): void
  close(code?: number, reason?: string): void
  on(event: string, listener: (...args: unknown[]) => void): void
  once(event: string, listener: (...args: unknown[]) => void): void
}

const WS_OPEN = 1

const gqlWsServer = makeGqlWsServer({
  schema,
  // Auth token comes via connectionParams (urql sends it there, not in upgrade headers)
  context: ({ connectionParams }: { connectionParams?: Record<string, unknown> }) => {
    const token = (connectionParams?.Authorization ?? connectionParams?.authorization) as string | undefined
    return createWsContext(token)
  },
})

function wsHandler(socket: RawWsSocket, request: FastifyRequest) {
  const closed = gqlWsServer.opened(
    {
      protocol: socket.protocol,
      // Always resolve — send errors on a closing socket are expected and harmless.
      // A rejection here becomes an unhandled promise rejection that kills the process.
      send: (data: string) =>
        new Promise<void>((resolve) => {
          if (socket.readyState !== WS_OPEN) { resolve(); return }
          socket.send(data, () => resolve())
        }),
      close: (code?: number, reason?: string) => socket.close(code, reason),
      // graphql-ws passes an async function as cb; we must catch its promise or any
      // error inside (context setup, subscription resolver, etc.) crashes the process.
      onMessage: (cb: (data: string) => void) => {
        socket.on('message', (data) => {
          Promise.resolve((cb as (d: string) => unknown)(String(data))).catch((err: unknown) => {
            app.log.error({ err }, 'WS message handler error (non-fatal)')
          })
        })
      },
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { request } as any,
  )
  socket.once('close', (...args: unknown[]) => {
    const [code, reason] = args as [number, Buffer]
    // closed() is async; catch its promise so cleanup errors don't crash the process
    Promise.resolve(
      typeof closed === 'function' ? closed(code, reason?.toString() ?? '') : undefined,
    ).catch((err: unknown) => {
      app.log.error({ err }, 'WS close cleanup error (non-fatal)')
    })
  })
}

async function yogaHandler(req: FastifyRequest, reply: FastifyReply) {
  const cookieJar: string[] = []
  const response = await yoga.handleNodeRequestAndResponse(req, reply, { cookieJar })
  for (const cookie of cookieJar) reply.header('Set-Cookie', cookie)
  response.headers.forEach((value, key) => reply.header(key, value))
  reply.status(response.status)
  return reply.send(response.body)
}

// GET: HTTP queries + WebSocket upgrades (wsHandler must be on a GET-only route)
app.route({ url: '/graphql', method: 'GET', handler: yogaHandler, wsHandler })

// POST + OPTIONS: mutations and CORS preflight
app.route({ url: '/graphql', method: ['POST', 'OPTIONS'], handler: yogaHandler })

app.get('/', (_, reply) => reply.redirect('/graphql'))
app.get('/health', async () => ({ ok: true }))
app.get('/version', async () => ({ version: process.env.APP_VERSION ?? 'dev' }))

await registerDavRoutes(app)
await registerAssetRoutes(app)
await registerImmichRoutes(app)
await registerLogRoutes(app)

try {
  await app.listen({ port: PORT, host: '0.0.0.0' })
  app.log.info(`GraphQL:  http://localhost:${PORT}/graphql`)
  app.log.info(`CalDAV:   http://localhost:${PORT}/dav/caldav`)
  app.log.info(`CardDAV:  http://localhost:${PORT}/dav/carddav`)
  app.log.info(`WebDAV:   http://localhost:${PORT}/dav/webdav`)
  startEmailPoller(app.log as Parameters<typeof startEmailPoller>[0])
} catch (err) {
  app.log.error(err)
  process.exit(1)
}

// Size-based retention: small files kept ~1 year, large files (~512 MiB) kept ~30 days.
// retention = min_age + (min_age - max_age) * ((size / max_size) - 1)^3
const RETENTION_MIN_DAYS = 30
const RETENTION_MAX_DAYS = 365
const RETENTION_MAX_BYTES = 512 * 1024 * 1024

function fileRetentionDays(sizeBytes: number): number {
  const ratio = sizeBytes / RETENTION_MAX_BYTES - 1
  const raw = RETENTION_MIN_DAYS + (RETENTION_MIN_DAYS - RETENTION_MAX_DAYS) * Math.pow(ratio, 3)
  return Math.round(Math.max(RETENTION_MIN_DAYS, Math.min(RETENTION_MAX_DAYS, raw)))
}

// File expiry and trash cleanup — runs every hour
setInterval(async () => {
  try {
    // 1. Move explicitly-expired files to trash
    db.prepare(
      "UPDATE files SET deleted_at = datetime('now') WHERE expires_at < datetime('now') AND deleted_at IS NULL",
    ).run()

    // 2. Auto-expire files with no explicit expiry using the size-retention formula
    const noExpiry = db.prepare(
      "SELECT id, size, created_at FROM files WHERE expires_at IS NULL AND deleted_at IS NULL",
    ).all() as Array<{ id: string; size: number; created_at: string }>

    const now = Date.now()
    for (const f of noExpiry) {
      const retMs = fileRetentionDays(f.size) * 86_400_000
      if (new Date(f.created_at).getTime() + retMs < now) {
        db.prepare("UPDATE files SET deleted_at = datetime('now') WHERE id = ?").run(f.id)
      }
    }

    // 3. Permanently delete files that have been in trash for >10 days
    const stale = db.prepare(
      "SELECT * FROM files WHERE deleted_at < datetime('now', '-10 days')",
    ).all() as unknown as DbFile[]

    for (const file of stale) {
      try {
        await deleteObject(file.s3_key)
      } catch { /* best effort */ }
      db.prepare('DELETE FROM files WHERE id = ?').run(file.id)
    }
  } catch (err) {
    console.error('[file-cleanup]', err)
  }
}, 60 * 60 * 1000) // every hour
