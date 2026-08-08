import { useEffect } from 'react'
import { useQuery } from 'urql'
import { format, parseISO } from 'date-fns'
import { XIcon, ExternalLinkIcon } from 'lucide-react'
import { IMMICH_BASE_URL_QUERY, type GqlImmichAsset } from '@/lib/gql'
import { getAccessToken } from '@/lib/auth'

const API_BASE = import.meta.env.VITE_API_URL?.replace('/graphql', '') ?? ''

function previewUrl(assetId: string) {
  const token = getAccessToken()
  const params = new URLSearchParams({ size: 'preview' })
  if (token) params.set('token', token)
  return `${API_BASE}/immich/thumbnail/${assetId}?${params}`
}

function formatPhotoDate(localDateTime: string | null): string | null {
  if (!localDateTime) return null
  try {
    return format(parseISO(localDateTime), 'MMMM d, yyyy · h:mm a')
  } catch {
    return null
  }
}

interface PhotoLightboxProps {
  asset: GqlImmichAsset
  onClose: () => void
}

export function PhotoLightbox({ asset, onClose }: PhotoLightboxProps) {
  const [{ data }] = useQuery({ query: IMMICH_BASE_URL_QUERY })
  const immichBaseUrl: string | null = data?.immichBaseUrl ?? null

  const immichWebUrl = immichBaseUrl
    ? `${immichBaseUrl.replace(/\/$/, '')}/photos/${asset.id}`
    : null

  // Close on Escape
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const dateLabel = formatPhotoDate(asset.localDateTime)

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/95"
      onClick={onClose}
    >
      {/* Top bar */}
      <div
        className="flex items-center justify-end px-4 py-3 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="text-white/70 hover:text-white transition-colors p-1"
          aria-label="Close"
        >
          <XIcon className="size-6" />
        </button>
      </div>

      {/* Image */}
      <div className="flex-1 flex items-center justify-center p-4 min-h-0">
        <img
          src={previewUrl(asset.id)}
          alt={asset.originalFileName}
          className="max-h-full max-w-full rounded object-contain"
          onClick={(e) => e.stopPropagation()}
        />
      </div>

      {/* Footer */}
      <div
        className="flex items-center justify-between gap-4 px-5 py-4 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-col gap-0.5 min-w-0">
          {dateLabel && (
            <p className="text-sm text-white/80">{dateLabel}</p>
          )}
          <p className="text-xs text-white/40 truncate">{asset.originalFileName}</p>
        </div>

        {immichWebUrl && (
          <a
            href={immichWebUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 shrink-0 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs text-white hover:bg-white/20 transition-colors"
          >
            <ExternalLinkIcon className="size-3.5" />
            Open in Immich
          </a>
        )}
      </div>
    </div>
  )
}
