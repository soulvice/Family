import { useMemo, useState } from 'react'
import { useParams, useNavigate } from 'react-router'
import { useQuery } from 'urql'
import { format, parseISO, addDays } from 'date-fns'
import { ArrowLeftIcon, CakeIcon, TrophyIcon, CalendarDaysIcon, ImagesIcon, ActivityIcon } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { MEMBER_PROFILE_QUERY, MEMBER_PHOTOS_QUERY, type GqlImmichAsset } from '@/lib/gql'
import { PhotoLightbox } from '@/components/photo-lightbox'
import { expandDashboardEvents } from '@/lib/calendar-utils'
import { useAuth } from '@/contexts/auth-context'
import { useTimezone } from '@/contexts/timezone-context'
import { getAccessToken } from '@/lib/auth'
import { formatInTz } from '@/lib/tz'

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

const ROLE_LABELS: Record<string, string> = {
  OWNER: 'Owner',
  PARENT: 'Parent',
  GUARDIAN: 'Guardian',
  CHILD: 'Child',
}


function eventTimeLabel(start: string, allDay: boolean, tz: string): string {
  if (allDay) return 'All day'
  return formatInTz(start, 'h:mm a', tz)
}

function eventDayLabel(start: string, tz: string): string {
  const dateStr = formatInTz(start, 'yyyy-MM-dd', tz)
  return format(parseISO(dateStr), 'EEE, MMM d')
}

export function MemberProfilePage() {
  const { memberId } = useParams<{ memberId: string }>()
  const navigate = useNavigate()
  const { user } = useAuth()
  const tz = useTimezone()

  const membership = user?.memberships?.[0]
  const familyId = membership?.family?.id ?? ''
  const role: string = (membership as any)?.role ?? 'CHILD'
  const isPrivileged = role === 'OWNER' || role === 'PARENT' || role === 'GUARDIAN'
  const now = useMemo(() => new Date(), [])

  const [{ data, fetching, error }] = useQuery({
    query: MEMBER_PROFILE_QUERY,
    variables: { familyId },
    pause: !familyId,
  })

  const member = useMemo(
    () => (data?.family?.members ?? []).find((m: { id: string }) => m.id === memberId),
    [data, memberId],
  )

  const rank = useMemo(() => {
    if (!member) return null
    return (data?.family?.leaderboard ?? []).find(
      (e: { member: { user: { id: string } } }) => e.member.user.id === member.user.id,
    )?.rank ?? null
  }, [data, member])

  const [{ data: photosData, fetching: photosFetching }] = useQuery({
    query: MEMBER_PHOTOS_QUERY,
    variables: { memberId: memberId ?? '' },
    pause: !memberId || !member?.immichPersonId,
  })

  const photos: GqlImmichAsset[] = useMemo(
    () => (photosData?.memberPhotos ?? []).filter((a: GqlImmichAsset) => a.type === 'IMAGE').slice(0, 12),
    [photosData],
  )

  const [lightboxAsset, setLightboxAsset] = useState<GqlImmichAsset | null>(null)

  const allEvents = useMemo(() => {
    if (!data?.family?.calendars || !member) return []
    // Only include calendars owned by this member's user
    type RawCalList = Parameters<typeof expandDashboardEvents>[0]
    const memberCalendars = (data.family.calendars as RawCalList)
      .filter((c) => c.owner?.id === member.user.id)
    return expandDashboardEvents(memberCalendars, 8, tz)
  }, [data, member, tz])

  const todayStr = formatInTz(now, 'yyyy-MM-dd', tz)
  const fiveDaysStr = formatInTz(addDays(now, 5), 'yyyy-MM-dd', tz)
  const todayEvents = allEvents.filter((e) => formatInTz(e.start, 'yyyy-MM-dd', tz) === todayStr)
  const upcomingEvents = allEvents.filter((e) => {
    const d = formatInTz(e.start, 'yyyy-MM-dd', tz)
    return d > todayStr && d <= fiveDaysStr
  })

  if (fetching && !data) {
    return (
      <div className="flex flex-col gap-6 max-w-2xl mx-auto">
        <div className="flex items-center gap-3">
          <Skeleton className="size-8 rounded-full" />
          <Skeleton className="h-6 w-40" />
        </div>
        <div className="flex items-center gap-4">
          <Skeleton className="size-24 rounded-full" />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-7 w-36" />
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-4 w-20" />
          </div>
        </div>
        <Skeleton className="h-40 rounded-xl" />
        <Skeleton className="h-32 rounded-xl" />
      </div>
    )
  }

  if (error || (!fetching && !member)) {
    return (
      <div className="flex flex-col gap-4 items-center justify-center py-24 text-center">
        <p className="text-muted-foreground">Member not found.</p>
        <Button variant="outline" onClick={() => navigate('/')}>Go home</Button>
      </div>
    )
  }

  if (!member) return null

  const name = member.alias ?? member.user.displayName
  const firstName = name.split(' ')[0]!
  const initials = name.split(' ').map((n: string) => n[0]).join('').toUpperCase().slice(0, 2)
  const color = member.user.accentColor

  const birthdayStr = member.user.birthday
    ? format(parseISO(member.user.birthday), 'MMMM d')
    : null

  return (
    <>
      {lightboxAsset && <PhotoLightbox asset={lightboxAsset} onClose={() => setLightboxAsset(null)} />}

      <div className="flex flex-col gap-6 max-w-2xl mx-auto">
        {/* Back nav */}
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon-sm" onClick={() => navigate(-1)} aria-label="Back">
            <ArrowLeftIcon className="size-4" />
          </Button>
          <span className="text-sm text-muted-foreground">Back</span>
        </div>

        {/* Hero */}
        <div
          className="flex items-center gap-5 rounded-2xl p-5"
          style={{ background: `${color}11`, border: `1px solid ${color}33` }}
        >
          <div className="relative shrink-0">
            {member.immichPersonId ? (
              <div className="size-24 rounded-full overflow-hidden border-4" style={{ borderColor: `${color}66` }}>
                <img
                  src={personThumbnailUrl(member.immichPersonId)}
                  alt={name}
                  className="size-full object-cover"
                  onError={(e) => { e.currentTarget.style.display = 'none' }}
                />
                <Avatar className="size-full absolute inset-0">
                  <AvatarImage src={member.user.avatarUrl ?? ''} />
                  <AvatarFallback style={{ backgroundColor: `${color}22`, color }} className="text-2xl font-bold">
                    {initials}
                  </AvatarFallback>
                </Avatar>
              </div>
            ) : (
              <Avatar className="size-24 border-4" style={{ borderColor: `${color}66` }}>
                {member.user.avatarUrl && <AvatarImage src={member.user.avatarUrl} alt={name} />}
                <AvatarFallback style={{ backgroundColor: `${color}22`, color }} className="text-2xl font-bold">
                  {initials}
                </AvatarFallback>
              </Avatar>
            )}
          </div>

          <div className="flex flex-col gap-1.5 min-w-0">
            <h1 className="text-2xl font-bold leading-tight">{name}</h1>
            <Badge
              variant="secondary"
              className="w-fit text-xs"
              style={{ backgroundColor: `${color}22`, color, borderColor: `${color}44` }}
            >
              {ROLE_LABELS[member.role] ?? member.role}
            </Badge>
            <div className="flex items-center gap-3 mt-0.5 text-sm text-muted-foreground flex-wrap">
              {rank !== null && (
                <span className="flex items-center gap-1">
                  <TrophyIcon className="size-3.5" style={{ color }} />
                  <span style={{ color }} className="font-semibold">{member.points} pts</span>
                  <span>· #{rank}</span>
                </span>
              )}
              {birthdayStr && (
                <span className="flex items-center gap-1">
                  <CakeIcon className="size-3.5" />
                  {birthdayStr}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Photos */}
        {member.immichPersonId && (
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold flex items-center gap-2">
                <ImagesIcon className="size-4 text-muted-foreground" />
                Photos of {firstName}
              </h2>
              <Button
                variant="ghost"
                size="sm"
                className="text-xs"
                onClick={() => navigate('/photos')}
              >
                See all
              </Button>
            </div>

            {photosFetching ? (
              <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                {Array.from({ length: 12 }).map((_, i) => (
                  <Skeleton key={i} className="aspect-square rounded-lg" />
                ))}
              </div>
            ) : photos.length === 0 ? (
              <Empty className="py-4">
                <EmptyDescription>No photos found in Immich</EmptyDescription>
              </Empty>
            ) : (
              <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                {photos.map((asset) => (
                  <button
                    key={asset.id}
                    type="button"
                    onClick={() => setLightboxAsset(asset)}
                    className="group aspect-square overflow-hidden rounded-lg bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
            )}
          </section>
        )}

        {/* Health */}
        {isPrivileged && (
          <section className="flex flex-col gap-3">
            <h2 className="font-semibold flex items-center gap-2">
              <ActivityIcon className="size-4 text-muted-foreground" />
              Health
            </h2>
            <button
              type="button"
              onClick={() => navigate('/health')}
              className="flex items-center gap-3 rounded-xl border px-4 py-3 text-left hover:bg-muted/30 transition-colors"
            >
              <ActivityIcon className="size-5 text-primary shrink-0" />
              <div>
                <p className="text-sm font-medium">View health data</p>
                <p className="text-xs text-muted-foreground">Medications, dosage logs, and biometrics</p>
              </div>
            </button>
          </section>
        )}

        {/* Calendar */}
        <section className="flex flex-col gap-4">
          <h2 className="font-semibold flex items-center gap-2">
            <CalendarDaysIcon className="size-4 text-muted-foreground" />
            Family schedule
          </h2>

          {/* Today */}
          <div className="flex flex-col gap-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Today</p>
            {todayEvents.length === 0 ? (
              <p className="text-sm text-muted-foreground py-2">Nothing on today</p>
            ) : (
              <ul className="flex flex-col divide-y rounded-xl border overflow-hidden">
                {todayEvents.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 px-3 py-2.5">
                    <div className="size-2 shrink-0 rounded-full" style={{ backgroundColor: e.calendarColor }} />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{e.title}</p>
                      <p className="text-xs text-muted-foreground">{e.calendarLabel}</p>
                    </div>
                    <span className="text-xs text-muted-foreground shrink-0">
                      {eventTimeLabel(e.start, e.allDay, tz)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Next 5 days */}
          <div className="flex flex-col gap-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Next 5 days</p>
            {upcomingEvents.length === 0 ? (
              <p className="text-sm text-muted-foreground py-2">Nothing coming up</p>
            ) : (
              <ul className="flex flex-col divide-y rounded-xl border overflow-hidden">
                {upcomingEvents.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 px-3 py-2.5">
                    <div className="size-2 shrink-0 rounded-full" style={{ backgroundColor: e.calendarColor }} />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{e.title}</p>
                      <p className="text-xs text-muted-foreground">{eventDayLabel(e.start, tz)} · {e.calendarLabel}</p>
                    </div>
                    <span className="text-xs text-muted-foreground shrink-0">
                      {eventTimeLabel(e.start, e.allDay, tz)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </>
  )
}
