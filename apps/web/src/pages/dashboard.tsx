import { useMemo } from 'react'
import { useNavigate } from 'react-router'
import { useQuery } from 'urql'
import { format, parseISO } from 'date-fns'
import { CalendarDaysIcon, CheckSquareIcon, TrophyIcon, CakeIcon } from 'lucide-react'
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from '@/components/ui/card'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { DASHBOARD_QUERY, type GqlCalendar, type GqlLeaderboardEntry, type GqlChore } from '@/lib/gql'
import { expandDashboardEvents, type DashboardEvent } from '@/lib/calendar-utils'
import { useAuth } from '@/contexts/auth-context'
import { useTimezone } from '@/contexts/timezone-context'
import { formatInTz } from '@/lib/tz'

interface BirthdayMemberRaw {
  id: string
  role: string
  alias: string | null
  user: { id: string; displayName: string; avatarUrl: string | null; accentColor: string; birthday: string | null }
}

const ROLE_ORDER: Record<string, number> = { OWNER: 0, PARENT: 1, GUARDIAN: 1, CHILD: 2 }

function FamilyMembers({ members }: { members: BirthdayMemberRaw[] }) {
  const navigate = useNavigate()
  if (!members.length) return null
  const sorted = [...members].sort(
    (a, b) => (ROLE_ORDER[a.role] ?? 3) - (ROLE_ORDER[b.role] ?? 3),
  )
  return (
    <div className="grid grid-cols-5 gap-2 sm:flex sm:flex-wrap sm:gap-5">
      {sorted.map((m) => {
        const name = m.alias ?? m.user.displayName
        const firstName = name.split(' ')[0]!
        const initials = name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
        return (
          <button
            key={m.id}
            type="button"
            onClick={() => navigate(`/members/${m.id}`)}
            className="flex flex-col items-center gap-1.5 sm:gap-2 rounded-xl p-1.5 sm:p-2 hover:bg-muted/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Avatar
              className="size-12 sm:size-16 border-2"
              style={{ borderColor: m.user.accentColor + '88' }}
            >
              {m.user.avatarUrl && <AvatarImage src={m.user.avatarUrl} alt={name} />}
              <AvatarFallback
                style={{ backgroundColor: `${m.user.accentColor}22`, color: m.user.accentColor }}
                className="text-base sm:text-lg font-semibold"
              >
                {initials}
              </AvatarFallback>
            </Avatar>
            <span className="text-[11px] sm:text-xs font-medium text-center leading-tight">{firstName}</span>
          </button>
        )
      })}
    </div>
  )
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

function eventDateLabel(start: string, tz: string): string {
  const todayStr = formatInTz(new Date(), 'yyyy-MM-dd', tz)
  const tomorrowDate = new Date(); tomorrowDate.setDate(tomorrowDate.getDate() + 1)
  const tomorrowStr = formatInTz(tomorrowDate, 'yyyy-MM-dd', tz)
  const startStr = formatInTz(start, 'yyyy-MM-dd', tz)
  if (startStr === todayStr) return 'Today'
  if (startStr === tomorrowStr) return 'Tomorrow'
  return format(parseISO(startStr), 'EEE, MMM d')
}

function UpcomingEvents({ calendars, days }: { calendars: GqlCalendar[]; days: number }) {
  const tz = useTimezone()
  const events: DashboardEvent[] = useMemo(
    () => expandDashboardEvents(calendars as Parameters<typeof expandDashboardEvents>[0], days, tz),
    [calendars, days, tz],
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
              {eventDateLabel(e.start, tz)}
              {!e.allDay && ` · ${formatInTz(e.start, 'h:mm a', tz)}`}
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

function StatTile({ label, value, sub }: { label: string; value: number; sub: string }) {
  return (
    <div className="rounded-xl bg-card border border-border p-4">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-bold tracking-tight tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>
    </div>
  )
}

export function DashboardPage() {
  const { user } = useAuth()
  const tz = useTimezone()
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

  const pendingChoresCount = useMemo(() => {
    if (!firstFamily) return 0
    const pending = firstFamily.chores.flatMap((c: GqlChore) =>
      c.assignments.filter((a) => a.status === 'PENDING').map(() => c),
    )
    return [...new Map(pending.map((c: GqlChore) => [c.id, c])).values()].length
  }, [firstFamily])

  const upcomingEventCount = useMemo(() => {
    if (!firstFamily) return 0
    return expandDashboardEvents(firstFamily.calendars as Parameters<typeof expandDashboardEvents>[0], upcomingDays, tz).length
  }, [firstFamily, upcomingDays, tz])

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
        <FamilyMembers members={(firstFamily as { members?: BirthdayMemberRaw[] }).members ?? []} />
        <BirthdayBanner members={(firstFamily as { members?: BirthdayMemberRaw[] }).members ?? []} />

        {/* At-a-glance stats — visible on mobile where the cards aren't all visible at once */}
        <div className="grid grid-cols-2 gap-3 md:hidden">
          <StatTile label="Chores" value={pendingChoresCount} sub="pending" />
          <StatTile label="Events" value={upcomingEventCount} sub={`next ${upcomingDays} days`} />
        </div>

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
