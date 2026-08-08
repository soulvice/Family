import { createHash } from 'node:crypto'
import { GraphQLError } from 'graphql'
import { presignedPutUrl, deleteObject, s3Key, getBucket } from '../../s3/index.js'
import { signDownloadToken } from '../../auth/jwt.js'
import type { Context } from '../../context.js'
import type { DbUser, DbFile, DbFolder, DbFileLink } from '@family/db'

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

function isPrivilegedMember(ctx: Context, familyId: string): boolean {
  const user = ctx.user
  if (!user) return false
  const member = ctx.db
    .prepare("SELECT role FROM family_members WHERE family_id = ? AND user_id = ?")
    .get(familyId, user.id) as { role: string } | null
  if (!member) return false
  return ['OWNER', 'PARENT', 'GUARDIAN'].includes(member.role)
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
  const uploadUrl = await presignedPutUrl(key, mimeType)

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
      expires_at: null,
      deleted_at: null,
      password_hash: null,
      restricted_to_user_id: null,
      downloadUrl: `/asset/avatar/${userId}`,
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

    files: (_: unknown, { familyId, folderId }: { familyId: string; folderId?: string }, ctx: Context) => {
      requireFamilyMember(ctx, familyId)
      const user = requireAuth(ctx)
      const rows = ctx.db
        .prepare(
          `SELECT * FROM files
           WHERE family_id = ? AND (folder_id = ? OR (? IS NULL AND folder_id IS NULL))
             AND deleted_at IS NULL
             AND (restricted_to_user_id IS NULL OR restricted_to_user_id = ?)
           ORDER BY created_at DESC`,
        )
        .all(familyId, folderId ?? null, folderId ?? null, user.id) as unknown as DbFile[]
      return rows
    },

    trashedFiles: (_: unknown, { familyId }: { familyId: string }, ctx: Context) => {
      requireFamilyMember(ctx, familyId)
      const user = requireAuth(ctx)
      const privileged = isPrivilegedMember(ctx, familyId)
      let rows: DbFile[]
      if (privileged) {
        rows = ctx.db
          .prepare(
            "SELECT * FROM files WHERE family_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC",
          )
          .all(familyId) as unknown as DbFile[]
      } else {
        rows = ctx.db
          .prepare(
            "SELECT * FROM files WHERE family_id = ? AND deleted_at IS NOT NULL AND uploaded_by = ? ORDER BY deleted_at DESC",
          )
          .all(familyId, user.id) as unknown as DbFile[]
      }
      return rows
    },
  },

  Folder: {
    createdAt: (r: DbFolder) => r.created_at,
    family: (r: DbFolder, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM families WHERE id = ?').get(r.family_id),
    parent: (r: DbFolder, _: unknown, ctx: Context) =>
      r.parent_id ? ctx.db.prepare('SELECT * FROM folders WHERE id = ?').get(r.parent_id) : null,
    children: (r: DbFolder, _: unknown, ctx: Context) =>
      r.id === 'root'
        ? ctx.db.prepare('SELECT * FROM folders WHERE family_id = ? AND parent_id IS NULL ORDER BY name').all(r.family_id)
        : ctx.db.prepare('SELECT * FROM folders WHERE parent_id = ? ORDER BY name').all(r.id),
    files: (r: DbFolder, _: unknown, ctx: Context) => {
      const user = ctx.user
      const folderId = r.id === 'root' ? null : r.id
      const rows = ctx.db
        .prepare(
          `SELECT * FROM files
           WHERE family_id = ? AND (folder_id = ? OR (? IS NULL AND folder_id IS NULL))
             AND deleted_at IS NULL
             AND (restricted_to_user_id IS NULL OR restricted_to_user_id = ?)
           ORDER BY created_at DESC`,
        )
        .all(r.family_id, folderId, folderId, user?.id ?? '') as unknown as DbFile[]
      return rows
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
    downloadUrl: (r: DbFile) =>
      `/file/${r.id}/${encodeURIComponent(r.name)}`,
    expiresAt: (r: DbFile) => r.expires_at ?? null,
    deletedAt: (r: DbFile) => r.deleted_at ?? null,
    hasPassword: (r: DbFile) => !!r.password_hash,
    restrictedToMember: (r: DbFile, _: unknown, ctx: Context) => {
      if (!r.restricted_to_user_id) return null
      return ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.restricted_to_user_id) ?? null
    },
    links: (r: DbFile, _: unknown, ctx: Context) =>
      ctx.db
        .prepare("SELECT * FROM file_links WHERE file_id = ? AND (expires_at IS NULL OR expires_at > datetime('now')) ORDER BY created_at DESC")
        .all(r.id),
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
        .prepare(
          `INSERT INTO files (id, family_id, folder_id, uploaded_by, name, s3_key, bucket, size, mime_type, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+30 days'))`,
        )
        .run(id, familyId, folderId ?? null, user.id, name, key, getBucket(), size, mimeType)

      const file = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as unknown as DbFile
      return { file, uploadUrl: `/upload/${id}` }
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

    trashFile: (_: unknown, { id }: { id: string }, ctx: Context) => {
      const user = requireAuth(ctx)
      const file = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as unknown as DbFile | null
      if (!file) throw new GraphQLError('File not found', { extensions: { code: 'NOT_FOUND' } })
      requireFamilyMember(ctx, file.family_id)
      const privileged = isPrivilegedMember(ctx, file.family_id)
      if (!privileged && file.uploaded_by !== user.id) {
        throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
      }
      ctx.db.prepare("UPDATE files SET deleted_at = datetime('now') WHERE id = ?").run(id)
      const updated = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as unknown as DbFile
      return updated
    },

    restoreFile: (_: unknown, { id }: { id: string }, ctx: Context) => {
      const user = requireAuth(ctx)
      const file = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as unknown as DbFile | null
      if (!file) throw new GraphQLError('File not found', { extensions: { code: 'NOT_FOUND' } })
      requireFamilyMember(ctx, file.family_id)
      const privileged = isPrivilegedMember(ctx, file.family_id)
      if (!privileged && file.uploaded_by !== user.id) {
        throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
      }
      ctx.db
        .prepare("UPDATE files SET deleted_at = NULL, expires_at = datetime('now', '+30 days') WHERE id = ?")
        .run(id)
      const updated = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as unknown as DbFile
      return updated
    },

    permanentDeleteFile: async (_: unknown, { id }: { id: string }, ctx: Context) => {
      const user = requireAuth(ctx)
      const file = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as unknown as DbFile | null
      if (!file) throw new GraphQLError('File not found', { extensions: { code: 'NOT_FOUND' } })
      requireFamilyMember(ctx, file.family_id)
      const privileged = isPrivilegedMember(ctx, file.family_id)
      if (!privileged && file.uploaded_by !== user.id) {
        throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
      }
      await deleteObject(file.s3_key)
      ctx.db.prepare('DELETE FROM files WHERE id = ?').run(id)
      return true
    },

    setFilePassword: (_: unknown, { id, password }: { id: string; password?: string | null }, ctx: Context) => {
      const user = requireAuth(ctx)
      const file = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as unknown as DbFile | null
      if (!file) throw new GraphQLError('File not found', { extensions: { code: 'NOT_FOUND' } })
      requireFamilyMember(ctx, file.family_id)
      const privileged = isPrivilegedMember(ctx, file.family_id)
      if (!privileged && file.uploaded_by !== user.id) {
        throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
      }
      const passwordHash = password != null
        ? createHash('sha256').update(password + file.id).digest('hex')
        : null
      ctx.db
        .prepare("UPDATE files SET password_hash = ?, updated_at = datetime('now') WHERE id = ?")
        .run(passwordHash, id)
      const updated = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as unknown as DbFile
      return updated
    },

    setFileRestriction: (_: unknown, { id, userId }: { id: string; userId?: string | null }, ctx: Context) => {
      requireAuth(ctx)
      const file = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as unknown as DbFile | null
      if (!file) throw new GraphQLError('File not found', { extensions: { code: 'NOT_FOUND' } })
      requireFamilyMember(ctx, file.family_id)
      const privileged = isPrivilegedMember(ctx, file.family_id)
      if (!privileged) {
        throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
      }
      if (userId != null) {
        const targetMember = ctx.db
          .prepare('SELECT id FROM family_members WHERE family_id = ? AND user_id = ?')
          .get(file.family_id, userId)
        if (!targetMember) {
          throw new GraphQLError('User is not a family member', { extensions: { code: 'NOT_FOUND' } })
        }
      }
      ctx.db
        .prepare("UPDATE files SET restricted_to_user_id = ?, updated_at = datetime('now') WHERE id = ?")
        .run(userId ?? null, id)
      const updated = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as unknown as DbFile
      return updated
    },

    renameFile: (_: unknown, { id, name }: { id: string; name: string }, ctx: Context) => {
      const user = requireAuth(ctx)
      const file = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as unknown as DbFile | null
      if (!file) throw new GraphQLError('File not found', { extensions: { code: 'NOT_FOUND' } })
      requireFamilyMember(ctx, file.family_id)
      const privileged = isPrivilegedMember(ctx, file.family_id)
      if (!privileged && file.uploaded_by !== user.id) {
        throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
      }
      ctx.db
        .prepare("UPDATE files SET name = ?, updated_at = datetime('now') WHERE id = ?")
        .run(name, id)
      const updated = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as unknown as DbFile
      return updated
    },

    moveFile: (_: unknown, { id, folderId }: { id: string; folderId?: string | null }, ctx: Context) => {
      const user = requireAuth(ctx)
      const file = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as unknown as DbFile | null
      if (!file) throw new GraphQLError('File not found', { extensions: { code: 'NOT_FOUND' } })
      requireFamilyMember(ctx, file.family_id)
      const privileged = isPrivilegedMember(ctx, file.family_id)
      if (!privileged && file.uploaded_by !== user.id) {
        throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
      }
      if (folderId != null) {
        const folder = ctx.db
          .prepare('SELECT id FROM folders WHERE id = ? AND family_id = ?')
          .get(folderId, file.family_id)
        if (!folder) {
          throw new GraphQLError('Folder not found or not in same family', { extensions: { code: 'NOT_FOUND' } })
        }
      }
      ctx.db
        .prepare("UPDATE files SET folder_id = ?, updated_at = datetime('now') WHERE id = ?")
        .run(folderId ?? null, id)
      const updated = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as unknown as DbFile
      return updated
    },

    requestFileDownload: async (_: unknown, { id, password }: { id: string; password?: string | null }, ctx: Context) => {
      const user = requireAuth(ctx)
      const file = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(id) as unknown as DbFile | null
      if (!file) throw new GraphQLError('File not found', { extensions: { code: 'NOT_FOUND' } })
      requireFamilyMember(ctx, file.family_id)

      if (file.deleted_at) {
        throw new GraphQLError('File is in trash', { extensions: { code: 'FORBIDDEN' } })
      }

      if (file.password_hash) {
        const provided = password != null
          ? createHash('sha256').update(password + file.id).digest('hex')
          : null
        if (!provided || provided !== file.password_hash) {
          throw new GraphQLError('Incorrect password', { extensions: { code: 'FORBIDDEN' } })
        }
      }

      const privileged = isPrivilegedMember(ctx, file.family_id)
      if (file.restricted_to_user_id && file.restricted_to_user_id !== user.id && !privileged) {
        throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
      }

      // Return an in-app URL. Password-protected files get a short-lived token so the
      // GET /file route can serve them without a session (browser navigation doesn't carry Bearer).
      const base = `/file/${file.id}/${encodeURIComponent(file.name)}`
      return file.password_hash ? `${base}?tok=${signDownloadToken(file.id)}` : base
    },

    createFileLink: (_: unknown, { fileId, expiresIn }: { fileId: string; expiresIn?: number | null }, ctx: Context) => {
      const user = requireAuth(ctx)
      const file = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(fileId) as unknown as DbFile | null
      if (!file) throw new GraphQLError('File not found')
      requireFamilyMember(ctx, file.family_id)

      const id = Buffer.from(crypto.getRandomValues(new Uint8Array(6))).toString('base64url')
      const expiresAt = expiresIn != null
        ? new Date(Date.now() + expiresIn * 3600_000).toISOString()
        : null
      ctx.db.prepare(
        'INSERT INTO file_links (id, file_id, created_by, expires_at) VALUES (?, ?, ?, ?)',
      ).run(id, fileId, user.id, expiresAt)
      return ctx.db.prepare('SELECT * FROM file_links WHERE id = ?').get(id)
    },

    deleteFileLink: (_: unknown, { id }: { id: string }, ctx: Context) => {
      requireAuth(ctx)
      const link = ctx.db.prepare('SELECT * FROM file_links WHERE id = ?').get(id) as unknown as DbFileLink | null
      if (!link) throw new GraphQLError('Link not found')
      const file = ctx.db.prepare('SELECT * FROM files WHERE id = ?').get(link.file_id) as unknown as DbFile | null
      if (file) requireFamilyMember(ctx, file.family_id)
      ctx.db.prepare('DELETE FROM file_links WHERE id = ?').run(id)
      return true
    },
  },

  FileLink: {
    createdAt: (r: DbFileLink) => r.created_at,
    expiresAt: (r: DbFileLink) => r.expires_at ?? null,
    url: (r: DbFileLink) => `/f/${r.id}`,
    createdBy: (r: DbFileLink, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.created_by),
  },
}
