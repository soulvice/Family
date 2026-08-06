import { useMemo } from 'react'
import { useQuery } from 'urql'
import { format, isToday, isTomorrow, parseISO } from 'date-fns'
import { CalendarDaysIcon, CheckSquareIcon, TrophyIcon, CakeIcon } from 'lucide-react'
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from '@/components/ui/card'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { DASHBOARD_QUERY, type GqlCalendar, type GqlLeaderboardEntry, type GqlChore } from '@/lib/gql'
import { expandDashboardEvents, type DashboardEvent } from '@/lib/calendar-utils'
import { useAuth } from '@/contexts/auth-context'

interface BirthdayMemberRaw {
  alias: string | null
  user: { id: string; displayName: string; avatarUrl: string | null; accentColor: string; birthday: string | null }
}

function BirthdayBanner({ members }: { members: BirthdayMemberRaw[] }) {
  const today = new Date()
  const todayMo = today.getMonth() + 1
  const todayDy = today.getDate()

  const todayYr = today.getFullYear()
  const celebrants = members.filter((m) => {
    if (!m.user.birthday) return false
    const [yrStr, moStr, dyStr] = m.user.birthday.split('-')
    if (parseInt(yrStr!, 10) > todayYr) return false
    return parseInt(moStr!, 10) === todayMo && parseInt(dyStr!, 10) === todayDy
  })

  if (!celebrants.length) return null

  return (
    <div className="flex flex-col gap-3 rounded-xl border-2 px-5 py-4" style={{ borderColor: celebrants[0]!.user.accentColor + '66', background: celebrants[0]!.user.accentColor + '11' }}>
      <div className="flex items-center gap-2.5">
        <CakeIcon className="size-5 shrink-0" style={{ color: celebrants[0]!.user.accentColor }} />
        <span className="font-semibold text-base">
          {celebrants.length === 1
            ? `Happy birthday, ${celebrants[0]!.alias ?? celebrants[0]!.user.displayName}! 🎉`
            : `Happy birthday to ${celebrants.map((c) => c.alias ?? c.user.displayName).join(' & ')}! 🎉`}
        </span>
      </div>
      <div className="flex gap-3">
        {celebrants.map((c) => {
          const name = c.alias ?? c.user.displayName
          const initials = name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
          return (
            <div key={c.user.id} className="flex items-center gap-2">
              <Avatar className="size-9">
                {c.user.avatarUrl && <AvatarImage src={c.user.avatarUrl} alt={name} />}
                <AvatarFallback style={{ backgroundColor: `${c.user.accentColor}22`, color: c.user.accentColor }}>
                  {initials}
                </AvatarFallback>
              </Avatar>
              <span className="text-sm font-medium">{name}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function eventDateLabel(start: string): string {
  const d = parseISO(start)
  if (isToday(d)) return 'Today'
  if (isTomorrow(d)) return 'Tomorrow'
  return format(d, 'EEE, MMM d')
}

function UpcomingEvents({ calendars, days }: { calendars: GqlCalendar[]; days: number }) {
  const events: DashboardEvent[] = useMemo(
    () => expandDashboardEvents(calendars as Parameters<typeof expandDashboardEvents>[0], days),
    [calendars, days],
  )

  if (!events.length) {
    return <Empty className="py-6"><EmptyDescription>No upcoming events</EmptyDescription></Empty>
  }

  return (
    <ul className="flex flex-col divide-y">
      {events.map((e) => (
        <li key={e.id} className="flex items-start gap-3 py-3">
          <div
            className="mt-0.5 size-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: e.calendarColor }}
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{e.title}</p>
            <p className="text-xs text-muted-foreground">
              {eventDateLabel(e.start)}
              {!e.allDay && ` · ${format(parseISO(e.start), 'h:mm a')}`}
            </p>
          </div>
          <Badge variant="secondary" className="shrink-0 text-xs">{e.calendarLabel}</Badge>
        </li>
      ))}
    </ul>
  )
}

function Leaderboard({ entries }: { entries: GqlLeaderboardEntry[] }) {
  if (!entries.length) {
    return <Empty className="py-6"><EmptyDescription>No members yet</EmptyDescription></Empty>
  }
  const rankColors = ['text-amber-500', 'text-neutral-400', 'text-orange-700']

  return (
    <ul className="flex flex-col gap-2">
      {entries.slice(0, 5).map((entry) => {
        const name = entry.member.alias ?? entry.member.user.displayName
        const initials = name
          .split(' ')
          .map((n) => n[0])
          .join('')
          .toUpperCase()
          .slice(0, 2)
        return (
          <li key={entry.rank} className="flex items-center gap-3">
            <span className={`w-5 text-center text-sm font-bold ${rankColors[entry.rank - 1] ?? 'text-muted-foreground'}`}>
              {entry.rank}
            </span>
            <Avatar className="size-8 shrink-0">
              {entry.member.user.avatarUrl && (
                <AvatarImage src={entry.member.user.avatarUrl} alt={name} />
              )}
              <AvatarFallback className="text-xs">{initials}</AvatarFallback>
            </Avatar>
            <span className="flex-1 truncate text-sm">{name}</span>
            <span className="text-sm font-semibold">{entry.points} pts</span>
          </li>
        )
      })}
    </ul>
  )
}

function PendingChores({ chores }: { chores: GqlChore[] }) {
  const pending = chores.flatMap((c) =>
    c.assignments.filter((a) => a.status === 'PENDING').map(() => c),
  )
  const unique = [...new Map(pending.map((c) => [c.id, c])).values()]

  if (!unique.length) {
    return <Empty className="py-6"><EmptyDescription>All caught up!</EmptyDescription></Empty>
  }

  return (
    <ul className="flex flex-col divide-y">
      {unique.slice(0, 5).map((c) => (
        <li key={c.id} className="flex items-center gap-2 py-2.5 text-sm">
          <div className="size-1.5 rounded-full bg-amber-400" />
          {c.title}
        </li>
      ))}
    </ul>
  )
}

export function DashboardPage() {
  const { user } = useAuth()
  const [{ data, fetching, error }] = useQuery({
    query: DASHBOARD_QUERY,
  })

  const families = data?.myFamilies ?? []
  const firstFamily = families[0]
  const isLoading = fetching || (!data && !error)

  const upcomingDays = useMemo(() => {
    try {
      const v = parseInt(localStorage.getItem('upcoming-events-days') ?? '', 10)
      return Number.isFinite(v) && v > 0 ? v : 5
    } catch {
      return 5
    }
  }, [])

  const now = useMemo(() => new Date(), [])
  const greeting =
    now.getHours() < 12 ? 'Good morning' :
    now.getHours() < 17 ? 'Good afternoon' : 'Good evening'

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">
          {greeting}{user ? `, ${(user.memberships?.[0]?.alias ?? user.displayName).split(' ')[0]}` : ''}
        </h1>
        <p className="text-muted-foreground text-sm mt-0.5">
          {format(now, 'EEEE, MMMM d')}
        </p>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Card key={i}>
              <CardHeader><Skeleton className="h-5 w-32" /></CardHeader>
              <CardPanel className="flex flex-col gap-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-4 w-1/2" />
              </CardPanel>
            </Card>
          ))}
        </div>
      ) : error ? (
        <Card>
          <CardPanel>
            <Empty className="py-12">
              <EmptyDescription>Could not load dashboard. Please try refreshing.</EmptyDescription>
            </Empty>
          </CardPanel>
        </Card>
      ) : firstFamily ? (
        <>
        <BirthdayBanner members={(firstFamily as { members?: BirthdayMemberRaw[] }).members ?? []} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <CalendarDaysIcon className="size-4 text-muted-foreground" />
                <CardTitle className="text-base">Upcoming events</CardTitle>
              </div>
            </CardHeader>
            <CardPanel>
              <UpcomingEvents calendars={firstFamily.calendars} days={upcomingDays} />
            </CardPanel>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <TrophyIcon className="size-4 text-muted-foreground" />
                <CardTitle className="text-base">Leaderboard</CardTitle>
              </div>
              <CardDescription>{firstFamily.name}</CardDescription>
            </CardHeader>
            <CardPanel>
              <Leaderboard entries={firstFamily.leaderboard} />
            </CardPanel>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <CheckSquareIcon className="size-4 text-muted-foreground" />
                <CardTitle className="text-base">Pending chores</CardTitle>
              </div>
            </CardHeader>
            <CardPanel>
              <PendingChores chores={firstFamily.chores} />
            </CardPanel>
          </Card>
        </div>
        </>
      ) : (
        <Card>
          <CardPanel>
            <Empty className="py-12">
              <EmptyDescription>You're not in a family yet.</EmptyDescription>
            </Empty>
          </CardPanel>
        </Card>
      )}
    </div>
  )
}
