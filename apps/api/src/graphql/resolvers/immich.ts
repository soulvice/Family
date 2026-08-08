import { GraphQLError } from 'graphql'
import { db } from '@family/db'
import { init, getAllAlbums, getAlbumInfo, searchAssets, getAllPeople, AssetTypeEnum } from '@immich/sdk'
import type { Context } from '../../context.js'
import type { DbUser, DbFamilyMember } from '@family/db'

function requireOwner(ctx: Context): DbUser {
  if (!ctx.user) throw new GraphQLError('Unauthorized', { extensions: { code: 'UNAUTHORIZED' } })
  const isOwner = ctx.db
    .prepare("SELECT id FROM family_members WHERE user_id = ? AND role = 'OWNER' LIMIT 1")
    .get(ctx.user.id)
  if (!isOwner)
    throw new GraphQLError('Only family owners can perform this action', { extensions: { code: 'FORBIDDEN' } })
  return ctx.user
}

function requireAuth(ctx: Context): DbUser {
  if (!ctx.user) throw new GraphQLError('Unauthorized', { extensions: { code: 'UNAUTHORIZED' } })
  return ctx.user
}

export function getImmichConfig(): { url: string | null; apiKey: string | null } {
  const url = (db.prepare('SELECT value FROM app_settings WHERE key = ?').get('immich.url') as { value: string } | undefined)?.value ?? null
  const apiKey = (db.prepare('SELECT value FROM app_settings WHERE key = ?').get('immich.api_key') as { value: string } | undefined)?.value ?? null
  return { url, apiKey }
}

export function initSdk(): string {
  const { url, apiKey } = getImmichConfig()
  if (!url || !apiKey) throw new GraphQLError('Immich is not configured')
  const base = url.replace(/\/$/, '')
  const apiBase = base.endsWith('/api') ? base : `${base}/api`
  init({ baseUrl: apiBase, apiKey })
  return apiBase
}

async function fetchAllAssets(query: Parameters<typeof searchAssets>[0]['metadataSearchDto']) {
  const items: Array<{ id: string; originalFileName: string; type: string; localDateTime: string | null }> = []
  let page = 1
  while (true) {
    const result = await searchAssets({ metadataSearchDto: { ...query, page, size: 250 } })
    items.push(...result.assets.items.map((a) => ({
      id: a.id,
      originalFileName: a.originalFileName,
      type: a.type,
      localDateTime: a.localDateTime ?? null,
    })))
    if (!result.assets.nextPage) break
    page++
  }
  return items
}

export const immichResolvers = {
  Query: {
    immichConfig: (_: unknown, __: unknown, ctx: Context) => {
      requireOwner(ctx)
      const { url, apiKey } = getImmichConfig()
      return { url, apiKeySet: !!apiKey }
    },

    immichBaseUrl: (_: unknown, __: unknown, ctx: Context) => {
      requireAuth(ctx)
      return getImmichConfig().url
    },

    immichAlbums: async (_: unknown, __: unknown, ctx: Context) => {
      requireAuth(ctx)
      initSdk()
      const albums = await getAllAlbums({})
      return albums.map((a) => ({
        id: a.id,
        albumName: a.albumName,
        description: a.description ?? null,
        albumThumbnailAssetId: a.albumThumbnailAssetId ?? null,
        assetCount: a.assetCount,
      }))
    },

    immichAlbum: async (_: unknown, { id }: { id: string }, ctx: Context) => {
      requireAuth(ctx)
      initSdk()
      const album = await getAlbumInfo({ id })
      const assets = await fetchAllAssets({ albumIds: [id], type: AssetTypeEnum.Image })
      return {
        id: album.id,
        albumName: album.albumName,
        description: album.description ?? null,
        albumThumbnailAssetId: album.albumThumbnailAssetId ?? null,
        assets,
      }
    },

    immichPeople: async (_: unknown, __: unknown, ctx: Context) => {
      requireAuth(ctx)
      initSdk()
      const allPeople: Array<{ id: string; name: string; isHidden: boolean }> = []
      let page = 1
      while (true) {
        const result = await getAllPeople({ page, size: 100, withHidden: false })
        allPeople.push(...result.people.map((p) => ({ id: p.id, name: p.name, isHidden: p.isHidden })))
        if (!result.hasNextPage) break
        page++
      }
      return allPeople.filter((p) => p.name) // only named people
    },

    memberPhotos: async (_: unknown, { memberId }: { memberId: string }, ctx: Context) => {
      requireAuth(ctx)
      const member = ctx.db
        .prepare('SELECT * FROM family_members WHERE id = ?')
        .get(memberId) as unknown as DbFamilyMember | null
      if (!member?.immich_person_id) return []
      initSdk()
      return fetchAllAssets({ personIds: [member.immich_person_id], type: AssetTypeEnum.Image })
    },
  },

  Mutation: {
    updateImmichConfig: (_: unknown, { input }: { input: { url?: string | null; apiKey?: string | null } }, ctx: Context) => {
      requireOwner(ctx)
      function set(key: string, value: string | null | undefined) {
        if (value == null || value === '') {
          ctx.db.prepare('DELETE FROM app_settings WHERE key = ?').run(key)
        } else {
          ctx.db
            .prepare("INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
            .run(key, value)
        }
      }
      if ('url' in input) set('immich.url', input.url)
      if ('apiKey' in input) set('immich.api_key', input.apiKey)
      const { url, apiKey } = getImmichConfig()
      return { url, apiKeySet: !!apiKey }
    },

    linkMemberToImmich: (_: unknown, { memberId, immichPersonId }: { memberId: string; immichPersonId?: string | null }, ctx: Context) => {
      requireOwner(ctx)
      ctx.db
        .prepare('UPDATE family_members SET immich_person_id = ? WHERE id = ?')
        .run(immichPersonId ?? null, memberId)
      return ctx.db.prepare('SELECT * FROM family_members WHERE id = ?').get(memberId)
    },
  },
}
