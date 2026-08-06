import { useState } from 'react'
import { useQuery } from 'urql'
import { ArrowLeftIcon, ImagesIcon, FolderOpenIcon, UsersIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  IMMICH_ALBUMS_QUERY,
  IMMICH_ALBUM_QUERY,
  MEMBER_PHOTOS_QUERY,
  type GqlImmichAlbum,
  type GqlImmichAsset,
} from '@/lib/gql'
import { useAuth } from '@/contexts/auth-context'
import { getAccessToken } from '@/lib/auth'

const API_BASE = import.meta.env.VITE_API_URL?.replace('/graphql', '') ?? ''

function thumbnailUrl(assetId: string, size: 'thumbnail' | 'preview' = 'thumbnail') {
  const token = getAccessToken()
  const params = new URLSearchParams({ size })
  if (token) params.set('token', token)
  return `${API_BASE}/immich/thumbnail/${assetId}?${params}`
}

function personThumbnailUrl(personId: string) {
  const token = getAccessToken()
  return `${API_BASE}/immich/person/${personId}/thumbnail${token ? `?token=${token}` : ''}`
}

// ─── Shared types ─────────────────────────────────────────────────────────────

interface LinkedMember {
  id: string
  displayName: string
  alias: string | null
  accentColor: string
  avatarUrl: string | null
  immichPersonId: string
}

// ─── Lightbox ─────────────────────────────────────────────────────────────────

function Lightbox({ asset, onClose }: { asset: GqlImmichAsset; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4" onClick={onClose}>
      <img
        src={thumbnailUrl(asset.id, 'preview')}
        alt={asset.originalFileName}
        className="max-h-full max-w-full rounded object-contain"
        onClick={(e) => e.stopPropagation()}
      />
    </div>
  )
}

// ─── Photo grid ───────────────────────────────────────────────────────────────

function PhotoGrid({ assets }: { assets: GqlImmichAsset[] }) {
  const [lightboxAsset, setLightboxAsset] = useState<GqlImmichAsset | null>(null)
  if (!assets.length) return <Empty><EmptyDescription>No photos found</EmptyDescription></Empty>
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {assets.map((asset) => (
          <button
            key={asset.id}
            type="button"
            onClick={() => setLightboxAsset(asset)}
            className="group relative aspect-square overflow-hidden rounded-md bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <img
              src={thumbnailUrl(asset.id, 'thumbnail')}
              alt={asset.originalFileName}
              loading="lazy"
              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
            />
          </button>
        ))}
      </div>
      {lightboxAsset && <Lightbox asset={lightboxAsset} onClose={() => setLightboxAsset(null)} />}
    </>
  )
}

// ─── Album detail ─────────────────────────────────────────────────────────────

function AlbumDetail({ albumId, albumName, onBack }: { albumId: string; albumName: string; onBack: () => void }) {
  const [{ data, fetching, error }] = useQuery({ query: IMMICH_ALBUM_QUERY, variables: { id: albumId } })
  const assets = (data?.immichAlbum?.assets ?? []).filter((a: GqlImmichAsset) => a.type === 'IMAGE')

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon-sm" onClick={onBack} aria-label="Back">
          <ArrowLeftIcon className="size-4" />
        </Button>
        <h2 className="text-xl font-semibold">{albumName}</h2>
        {!fetching && <span className="text-sm text-muted-foreground">{assets.length} photos</span>}
      </div>
      {fetching ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {Array.from({ length: 18 }).map((_, i) => <Skeleton key={i} className="aspect-square rounded-md" />)}
        </div>
      ) : error ? (
        <p className="text-sm text-destructive">{error.graphQLErrors[0]?.message ?? 'Failed to load album'}</p>
      ) : (
        <PhotoGrid assets={assets} />
      )}
    </div>
  )
}

// ─── Albums tab ───────────────────────────────────────────────────────────────

function AlbumsTab() {
  const [{ data, fetching, error }] = useQuery({ query: IMMICH_ALBUMS_QUERY })
  const [selected, setSelected] = useState<GqlImmichAlbum | null>(null)

  if (selected) {
    return <AlbumDetail albumId={selected.id} albumName={selected.albumName} onBack={() => setSelected(null)} />
  }

  if (fetching) {
    return (
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} className="flex flex-col gap-2">
            <Skeleton className="aspect-square rounded-lg" />
            <Skeleton className="h-4 w-3/4 rounded" />
            <Skeleton className="h-3 w-1/2 rounded" />
          </div>
        ))}
      </div>
    )
  }

  if (error) {
    const msg = error.graphQLErrors[0]?.message
    return (
      <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
        {msg === 'Immich is not configured'
          ? 'Immich is not configured. Ask your family admin to add the connection details under Settings → Immich Photos.'
          : (msg ?? 'Failed to load albums')}
      </div>
    )
  }

  if (!data?.immichAlbums?.length) {
    return <Empty><EmptyDescription>No albums found in Immich</EmptyDescription></Empty>
  }

  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {data.immichAlbums.map((album: GqlImmichAlbum) => (
        <button
          key={album.id}
          type="button"
          onClick={() => setSelected(album)}
          className="group flex flex-col gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
        >
          <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-muted">
            {album.albumThumbnailAssetId ? (
              <img
                src={thumbnailUrl(album.albumThumbnailAssetId, 'preview')}
                alt={album.albumName}
                loading="lazy"
                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
              />
            ) : (
              <div className="flex h-full items-center justify-center">
                <FolderOpenIcon className="size-10 text-muted-foreground/40" />
              </div>
            )}
          </div>
          <div className="px-0.5">
            <p className="truncate text-sm font-medium">{album.albumName}</p>
            <p className="text-xs text-muted-foreground">{album.assetCount} photos</p>
          </div>
        </button>
      ))}
    </div>
  )
}

// ─── Member photos ────────────────────────────────────────────────────────────

function MemberPhotosView({ member, onBack }: { member: LinkedMember; onBack: () => void }) {
  const [{ data, fetching, error }] = useQuery({ query: MEMBER_PHOTOS_QUERY, variables: { memberId: member.id } })
  const assets: GqlImmichAsset[] = data?.memberPhotos ?? []
  const name = member.alias ?? member.displayName

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon-sm" onClick={onBack} aria-label="Back">
          <ArrowLeftIcon className="size-4" />
        </Button>
        <img
          src={personThumbnailUrl(member.immichPersonId)}
          alt={name}
          className="size-8 rounded-full object-cover ring-2"
          style={{ '--tw-ring-color': member.accentColor } as React.CSSProperties}
          onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none' }}
        />
        <h2 className="text-xl font-semibold">{name}</h2>
        {!fetching && <span className="text-sm text-muted-foreground">{assets.length} photos</span>}
      </div>
      {fetching ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {Array.from({ length: 18 }).map((_, i) => <Skeleton key={i} className="aspect-square rounded-md" />)}
        </div>
      ) : error ? (
        <p className="text-sm text-destructive">{error.graphQLErrors[0]?.message ?? 'Failed to load photos'}</p>
      ) : (
        <PhotoGrid assets={assets} />
      )}
    </div>
  )
}

// ─── People tab ───────────────────────────────────────────────────────────────

const FAMILY_MEMBERS_FOR_PHOTOS = `
  query FamilyMembersForPhotos($familyId: ID!) {
    family(id: $familyId) {
      members {
        id
        alias
        immichPersonId
        user { id displayName avatarUrl accentColor }
      }
    }
  }
`

function PeopleTab() {
  const { user } = useAuth()
  const familyId = user?.memberships?.[0]?.family?.id
  const [{ data, fetching }] = useQuery({
    query: FAMILY_MEMBERS_FOR_PHOTOS,
    variables: { familyId: familyId ?? '' },
    pause: !familyId,
  })
  const [selectedMember, setSelectedMember] = useState<LinkedMember | null>(null)

  if (selectedMember) {
    return <MemberPhotosView member={selectedMember} onBack={() => setSelectedMember(null)} />
  }

  type RawMember = {
    id: string
    alias: string | null
    immichPersonId: string | null
    user: { id: string; displayName: string; avatarUrl: string | null; accentColor: string }
  }

  const members: LinkedMember[] = (data?.family?.members ?? [] as RawMember[])
    .filter((m: RawMember) => m.immichPersonId)
    .map((m: RawMember) => ({
      id: m.id,
      displayName: m.user.displayName,
      alias: m.alias,
      accentColor: m.user.accentColor,
      avatarUrl: m.user.avatarUrl,
      immichPersonId: m.immichPersonId!,
    }))

  if (fetching) {
    return (
      <div className="flex flex-wrap gap-6">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex flex-col items-center gap-2">
            <Skeleton className="size-20 rounded-full" />
            <Skeleton className="h-4 w-16 rounded" />
          </div>
        ))}
      </div>
    )
  }

  if (!members.length) {
    return (
      <Empty>
        <EmptyDescription>
          No members linked to Immich faces yet. Go to Settings → Family, edit a member, and choose their Immich face.
        </EmptyDescription>
      </Empty>
    )
  }

  return (
    <div className="flex flex-wrap gap-6">
      {members.map((m) => {
        const name = m.alias ?? m.displayName
        const initials = name.split(' ').map((n: string) => n[0]).join('').toUpperCase().slice(0, 2)
        return (
          <button
            key={m.id}
            type="button"
            onClick={() => setSelectedMember(m)}
            className="flex flex-col items-center gap-2 group rounded-xl p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring hover:bg-muted/60 transition-colors"
          >
            <div className="rounded-full p-0.5" style={{ boxShadow: `0 0 0 2px ${m.accentColor}` }}>
              <div className="size-20 rounded-full overflow-hidden bg-muted relative">
                <img
                  src={personThumbnailUrl(m.immichPersonId)}
                  alt={name}
                  className="size-full object-cover group-hover:scale-105 transition-transform duration-200"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none'
                  }}
                />
                <Avatar className="size-full absolute inset-0">
                  <AvatarImage src={m.avatarUrl ?? ''} />
                  <AvatarFallback style={{ backgroundColor: `${m.accentColor}22`, color: m.accentColor }}>
                    {initials}
                  </AvatarFallback>
                </Avatar>
              </div>
            </div>
            <span className="text-sm font-medium">{name}</span>
          </button>
        )
      })}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

type Tab = 'albums' | 'people'

const TABS = [
  { id: 'albums' as const, label: 'Albums', icon: FolderOpenIcon },
  { id: 'people' as const, label: 'People', icon: UsersIcon },
]

export function PhotosPage() {
  const [tab, setTab] = useState<Tab>('albums')

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <ImagesIcon className="size-5 text-muted-foreground" />
        <h1 className="text-2xl font-semibold tracking-tight">Photos</h1>
      </div>

      <div className="flex gap-1 border-b border-border">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex items-center gap-1.5 px-4 py-2 text-sm font-medium border-b-2 transition-colors -mb-px ${
              tab === id
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <Icon className="size-4" />
            {label}
          </button>
        ))}
      </div>

      {tab === 'albums' ? <AlbumsTab /> : <PeopleTab />}
    </div>
  )
}
