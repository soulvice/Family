import { GraphQLError } from 'graphql'
import { getImapConfig, testImapConnection, runEmailPoll, restartEmailPoller } from '../../email/imap.js'
import type { Context } from '../../context.js'
import type { DbEmailIngestLog } from '@family/db'

function requireOwner(ctx: Context): void {
  if (!ctx.user) throw new GraphQLError('Unauthorized', { extensions: { code: 'UNAUTHORIZED' } })
  const isOwner = ctx.db
    .prepare("SELECT id FROM family_members WHERE user_id = ? AND role = 'OWNER' LIMIT 1")
    .get(ctx.user.id)
  if (!isOwner) throw new GraphQLError('Only family owners can perform this action', { extensions: { code: 'FORBIDDEN' } })
}

function setSetting(ctx: Context, key: string, value: string | null | undefined) {
  if (value == null || value === '') {
    ctx.db.prepare('DELETE FROM app_settings WHERE key = ?').run(key)
  } else {
    ctx.db
      .prepare("INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
      .run(key, value)
  }
}

function formatConfig(ctx: Context) {
  const cfg = getImapConfig()
  return {
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    passwordSet: !!(cfg.password ?? ctx.db.prepare('SELECT value FROM app_settings WHERE key = ?').get('imap.password')),
    mailbox: cfg.mailbox,
    pollIntervalMinutes: cfg.pollIntervalMinutes,
    enabled: cfg.enabled,
    targetCalendarId: cfg.targetCalendarId,
  }
}

export const emailResolvers = {
  Query: {
    imapConfig: (_: unknown, __: unknown, ctx: Context) => {
      requireOwner(ctx)
      return formatConfig(ctx)
    },

    emailIngestLog: (_: unknown, { limit = 50 }: { limit?: number }, ctx: Context) => {
      requireOwner(ctx)
      return (ctx.db
        .prepare('SELECT * FROM email_ingest_log ORDER BY processed_at DESC LIMIT ?')
        .all(Math.min(limit, 200)) as unknown as DbEmailIngestLog[])
        .map((r) => ({
          id: r.id,
          messageUid: r.message_uid,
          mailbox: r.mailbox,
          subject: r.subject,
          fromAddress: r.from_address,
          processedAt: r.processed_at,
          result: r.result,
          detail: r.detail,
        }))
    },

    allCalendars: (_: unknown, __: unknown, ctx: Context) => {
      requireOwner(ctx)
      return ctx.db.prepare('SELECT * FROM calendars ORDER BY name').all()
    },
  },

  Mutation: {
    updateImapConfig: (
      _: unknown,
      { input }: { input: Partial<{ host: string; port: number; user: string; password: string; mailbox: string; pollIntervalMinutes: number; enabled: boolean; targetCalendarId: string }> },
      ctx: Context,
    ) => {
      requireOwner(ctx)

      if ('host' in input) setSetting(ctx, 'imap.host', input.host)
      if ('port' in input) setSetting(ctx, 'imap.port', input.port != null ? String(input.port) : null)
      if ('user' in input) setSetting(ctx, 'imap.user', input.user)
      if ('password' in input && input.password) setSetting(ctx, 'imap.password', input.password)
      if ('mailbox' in input) setSetting(ctx, 'imap.mailbox', input.mailbox)
      if ('pollIntervalMinutes' in input) setSetting(ctx, 'imap.poll_interval_minutes', input.pollIntervalMinutes != null ? String(input.pollIntervalMinutes) : null)
      if ('enabled' in input) setSetting(ctx, 'imap.enabled', input.enabled != null ? String(input.enabled) : null)
      if ('targetCalendarId' in input) setSetting(ctx, 'imap.target_calendar_id', input.targetCalendarId)

      restartEmailPoller()
      return formatConfig(ctx)
    },

    testImapConnection: async (_: unknown, __: unknown, ctx: Context) => {
      requireOwner(ctx)
      return testImapConnection()
    },

    triggerEmailPoll: async (_: unknown, __: unknown, ctx: Context) => {
      requireOwner(ctx)
      const log = {
        info: (msg: unknown) => console.info('[email-ingest]', msg),
        error: (obj: unknown, msg?: string) => console.error('[email-ingest]', msg ?? '', obj),
      } as Parameters<typeof runEmailPoll>[0]
      try {
        return await runEmailPoll(log)
      } catch (err) {
        throw new GraphQLError(err instanceof Error ? err.message : String(err))
      }
    },
  },
}
