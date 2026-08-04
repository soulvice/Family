import { GraphQLError } from 'graphql'
import { presignedPutUrl, presignedGetUrl, deleteObject, s3Key, getBucket } from '../../s3/index.js'
import type { Context } from '../../context.js'
import type { DbUser, DbFile, DbFolder } from '@family/db'

function requireAuth(ctx: Context): DbUser {
  if (!ctx.user) throw new GraphQLError('Unauthorized', { extensions: { code: 'UNAUTHORIZED' } })
  return ctx.user
}

function requireFamilyMember(ctx: Context, familyId: string) {
  const user = requireAuth(ctx)
  const member = ctx.db
    .prepare('SELECT id FROM family_members WHERE family_id = ? AND user_id = ?')
    .get(familyId, user.id)
  if (!member) throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
}

function mimeToExt(mime: string): string {
  const map: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
  }
  return map[mime] ?? 'jpg'
}

async function buildAvatarUpload(userId: string, mimeType: string, ctx: Context) {
  const id = crypto.randomUUID()
  const ext = mimeToExt(mimeType)
  const key = s3Key('avatars', userId, `${id}.${ext}`)
  const [uploadUrl, downloadUrl] = await Promise.all([presignedPutUrl(key, mimeType), presignedGetUrl(key)])

  ctx.db.prepare("UPDATE users SET avatar_url = ?, updated_at = datetime('now') WHERE id = ?").run(key, userId)

  return {
    file: {
      id,
      family_id: '',
      folder_id: null,
      uploaded_by: userId,
      name: `avatar.${ext}`,
      s3_key: key,
      bucket: getBucket(),
      size: 0,
      mime_type: mimeType,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      downloadUrl,
    },
    uploadUrl,
  }
}

export const fileResolvers = {
  Query: {
    folder: (_: unknown, { familyId, id }: { familyId: string; id?: string }, ctx: Context) => {
      requireFamilyMember(ctx, familyId)
      if (!id) {
        return { id: 'root', family_id: familyId, name: 'Files', parent_id: null, created_by: '', created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
      }
      return ctx.db.prepare('SELECT * FROM folders WHERE id = ? AND family_id = ?').get(id, familyId)
    },

    files: async (_: unknown, { familyId, folderId }: { familyId: string; folderId?: string }, ctx: Context) => {
      requireFamilyMember(ctx, familyId)
      const rows = ctx.db
        .prepare('SELECT * FROM files WHERE family_id = ? AND folder_id IS ?')
        .all(familyId, folderId ?? null) as unknown as DbFile[]
      return Promise.all(rows.map(async (f) => ({ ...f, downloadUrl: await presignedGetUrl(f.s3_key) })))
    },
  },

  Folder: {
    createdAt: (r: DbFolder) => r.created_at,
    family: (r: DbFolder, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM families WHERE id = ?').get(r.family_id),
    parent: (r: DbFolder, _: unknown, ctx: Context) =>
      r.parent_id ? ctx.db.prepare('SELECT * FROM folders WHERE id = ?').get(r.parent_id) : null,
    children: (r: DbFolder, _: unknown, ctx: Context) =>
      r.id === 'root' ? [] : ctx.db.prepare('SELECT * FROM folders WHERE parent_id = ?').all(r.id),
    files: async (r: DbFolder, _: unknown, ctx: Context) => {
      const rows = ctx.db
        .prepare('SELECT * FROM files WHERE family_id = ? AND folder_id IS ?')
        .all(r.family_id, r.id === 'root' ? null : r.id) as unknown as DbFile[]
      return Promise.all(rows.map(async (f) => ({ ...f, downloadUrl: await presignedGetUrl(f.s3_key) })))
    },
  },

  File: {
    mimeType: (r: DbFile) => r.mime_type,
    uploadedBy: (r: DbFile, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.uploaded_by),
    folder: (r: DbFile, _: unknown, ctx: Context) =>
      r.folder_id ? ctx.db.prepare('SELECT * FROM folders WHERE id = ?').get(r.folder_id) : null,
    family: (r: DbFile, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM families WHERE id = ?').get(r.family_id),
    createdAt: (r: DbFile) => r.created_at,
    downloadUrl: (r: DbFile & { downloadUrl?: string }) =>
      r.downloadUrl ?? presignedGetUrl(r.s3_key),
  },

  Mutation: {
    createFolder: (
      _: unknown,
      { familyId, name, parentId }: { familyId: string; name: string; parentId?: string },
      ctx: Context,
    ) => {
      const user = requireAuth(ctx)
      requireFamilyMember(ctx, familyId)
      const id = crypto.randomUUID()
      ctx.db
        .prepare('INSERT INTO folders (id, family_id, name, parent_id, created_by) VALUES (?, ?, ?, ?, ?)')
        .run(id, familyId, name, parentId ?? null, user.id)
      return ctx.db.prepare('SELECT * FROM folders WHERE id = ?').get(id)
    },

    deleteFolder: (_: unknown, { id }: { id: string }, ctx: Context) => {
      const folder = ctx.db.prepare('SELECT * FROM folders WHERE id = ?').get(id) as unknown as DbFolder | null
      if (!folder) throw new GraphQLError('Folder not found')
      requireFamilyMember(ctx, folder.family_id)
      ctx.db.prepare('DELETE FROM folders WHERE id = ?').run(id)
      return true
    },

    requestUpload: async (
      _: unknown,
      { familyId, name, mimeType, size, folderId }: { familyId: string; name: string; mimeType: string; size: number; folderId?: string },
      ctx: Context,
    ) => {
      const user = requireAuth(ctx)
      requireFamilyMember(ctx, familyId)

      const id = crypto.randomUUID()
      const key = s3Key(familyId, 'files', folderId ?? 'root', id, name)
      ctx.db
        .prepare('INSERT INTO files (id, family_id, folder_id, uploaded_by, name, s3_key, bucket, size, mime_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, familyId, folderId ?? null, user.id, name, key, getBucket(), size, mimeType)

      const file = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as unknown as DbFile
      const [uploadUrl, downloadUrl] = await Promise.all([presignedPutUrl(key, mimeType), presignedGetUrl(key)])
      return { file: { ...file, downloadUrl }, uploadUrl }
    },

    deleteFile: async (_: unknown, { id }: { id: string }, ctx: Context) => {
      const file = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as unknown as DbFile | null
      if (!file) throw new GraphQLError('File not found')
      requireFamilyMember(ctx, file.family_id)
      await deleteObject(file.s3_key)
      ctx.db.prepare('DELETE FROM files WHERE id = ?').run(id)
      return true
    },

    shareFile: (_: unknown, { fileId, sharedWithId, canWrite }: { fileId: string; sharedWithId?: string; canWrite?: boolean }, ctx: Context) => {
      const file = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(fileId) as unknown as DbFile | null
      if (!file) throw new GraphQLError('File not found')
      requireFamilyMember(ctx, file.family_id)
      ctx.db
        .prepare('INSERT INTO file_shares (id, file_id, shared_with_id, can_write) VALUES (?, ?, ?, ?)')
        .run(crypto.randomUUID(), fileId, sharedWithId ?? null, canWrite ? 1 : 0)
      return true
    },

    requestAvatarUpload: async (_: unknown, { mimeType = 'image/jpeg' }: { mimeType?: string }, ctx: Context) => {
      const user = requireAuth(ctx)
      return buildAvatarUpload(user.id, mimeType, ctx)
    },

    adminRequestAvatarUpload: async (_: unknown, { userId, mimeType = 'image/jpeg' }: { userId: string; mimeType?: string }, ctx: Context) => {
      const caller = requireAuth(ctx)
      const isOwner = ctx.db
        .prepare("SELECT id FROM family_members WHERE user_id = ? AND role = 'OWNER' LIMIT 1")
        .get(caller.id)
      if (!isOwner) throw new GraphQLError('Only family owners can perform this action', { extensions: { code: 'FORBIDDEN' } })
      const target = ctx.db.prepare('SELECT id FROM users WHERE id = ?').get(userId)
      if (!target) throw new GraphQLError('User not found', { extensions: { code: 'NOT_FOUND' } })
      return buildAvatarUpload(userId, mimeType, ctx)
    },
  },
}
