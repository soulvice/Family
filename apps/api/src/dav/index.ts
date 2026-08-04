import type { FastifyInstance } from 'fastify'
import { registerCalDav } from './caldav.js'
import { registerCardDav } from './carddav.js'
import { registerWebDav } from './webdav.js'

export async function registerDavRoutes(app: FastifyInstance) {
  // Register custom HTTP methods needed for WebDAV
  app.addHttpMethod('PROPFIND', { hasBody: true })
  app.addHttpMethod('REPORT', { hasBody: true })
  app.addHttpMethod('PROPPATCH', { hasBody: true })
  app.addHttpMethod('MKCOL', { hasBody: false })

  // Parse text/xml and application/xml request bodies as strings
  app.addContentTypeParser(['text/xml', 'application/xml', 'text/calendar', 'text/vcard'],
    { parseAs: 'string' },
    (_req, body, done) => done(null, body),
  )

  await registerCalDav(app)
  await registerCardDav(app)
  await registerWebDav(app)
}
