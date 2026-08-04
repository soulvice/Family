import { GraphQLError } from 'graphql'
import { getS3Config, reconfigureS3, testConnection, type S3Config } from '../../s3/index.js'
import type { Context } from '../../context.js'
import type { DbUser } from '@family/db'

function requireOwner(ctx: Context): DbUser {
  if (!ctx.user) throw new GraphQLError('Unauthorized', { extensions: { code: 'UNAUTHORIZED' } })
  const isOwner = ctx.db
    .prepare("SELECT id FROM family_members WHERE user_id = ? AND role = 'OWNER' LIMIT 1")
    .get(ctx.user.id)
  if (!isOwner)
    throw new GraphQLError('Only family owners can perform this action', { extensions: { code: 'FORBIDDEN' } })
  return ctx.user
}

function dbGetSetting(ctx: Context, key: string): string | undefined {
  const row = ctx.db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined
  return row?.value
}

function dbSetSetting(ctx: Context, key: string, value: string | null | undefined) {
  if (value == null || value === '') {
    ctx.db.prepare('DELETE FROM app_settings WHERE key = ?').run(key)
  } else {
    ctx.db
      .prepare("INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
      .run(key, value)
  }
}

function formatConfig(cfg: S3Config, ctx: Context) {
  return {
    endpoint: cfg.endpoint ?? null,
    bucket: cfg.bucket,
    region: cfg.region,
    accessKeyId: cfg.accessKeyId ?? null,
    secretAccessKeySet: !!(cfg.secretAccessKey ?? dbGetSetting(ctx, 's3.secret_access_key')),
  }
}

export const settingsResolvers = {
  Query: {
    s3Config: (_: unknown, __: unknown, ctx: Context) => {
      requireOwner(ctx)
      return formatConfig(getS3Config(), ctx)
    },
  },

  Mutation: {
    updateS3Config: (_: unknown, { input }: { input: Partial<S3Config & { secretAccessKey?: string }> }, ctx: Context) => {
      requireOwner(ctx)

      const fields: Array<[string, keyof typeof input]> = [
        ['s3.endpoint', 'endpoint'],
        ['s3.bucket', 'bucket'],
        ['s3.region', 'region'],
        ['s3.access_key_id', 'accessKeyId'],
        ['s3.secret_access_key', 'secretAccessKey'],
      ]

      for (const [key, field] of fields) {
        if (field in input) dbSetSetting(ctx, key, input[field] as string | undefined)
      }

      const partial: Partial<S3Config> = {}
      if ('endpoint' in input) partial.endpoint = input.endpoint || undefined
      if ('bucket' in input && input.bucket) partial.bucket = input.bucket
      if ('region' in input && input.region) partial.region = input.region
      if ('accessKeyId' in input) partial.accessKeyId = input.accessKeyId || undefined
      if ('secretAccessKey' in input) partial.secretAccessKey = (input as { secretAccessKey?: string }).secretAccessKey || undefined

      reconfigureS3(partial)

      return formatConfig(getS3Config(), ctx)
    },

    testS3Connection: async (_: unknown, __: unknown, ctx: Context) => {
      requireOwner(ctx)
      return testConnection()
    },
  },
}
