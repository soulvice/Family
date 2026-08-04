import { useState } from 'react'
import { urqlClient } from '@/lib/urql'
import { UPDATE_PROFILE_MUTATION } from '@/lib/gql'
import { useAuth } from '@/contexts/auth-context'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from '@/components/ui/card'
import { Field, FieldLabel } from '@/components/ui/field'
import { cn } from '@/lib/utils'

const timezones = Intl.supportedValuesOf('timeZone')

// Group timezones by region prefix (e.g., "America", "Europe")
function groupTimezones(tzList: string[]) {
  const groups: Record<string, string[]> = {}
  for (const tz of tzList) {
    const slash = tz.indexOf('/')
    const region = slash >= 0 ? tz.slice(0, slash) : 'Other'
    ;(groups[region] ??= []).push(tz)
  }
  return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b))
}

const groupedTimezones = groupTimezones(timezones)

function TimezoneSelect({
  value,
  onChange,
}: {
  value: string
  onChange: (tz: string) => void
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        'w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground shadow-xs outline-none',
        'focus:border-ring focus:ring-[3px] focus:ring-ring/24',
        'dark:bg-input/32',
      )}
    >
      {groupedTimezones.map(([region, zones]) => (
        <optgroup key={region} label={region}>
          {zones.map((tz) => (
            <option key={tz} value={tz}>
              {tz.replace(/_/g, ' ')}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  )
}

export function LocaleSettingsPage() {
  const { user, refetchUser } = useAuth()
  const systemTz = Intl.DateTimeFormat().resolvedOptions().timeZone
  const [timezone, setTimezone] = useState(user?.timezone ?? systemTz)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  async function handleSave() {
    setSaving(true)
    setSaved(false)
    try {
      await urqlClient.mutation(UPDATE_PROFILE_MUTATION, { timezone }).toPromise()
      await refetchUser()
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } finally {
      setSaving(false)
    }
  }

  const changed = timezone !== (user?.timezone ?? systemTz)

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Timezone</CardTitle>
          <CardDescription>
            Override the timezone used for dates and times throughout the app. Your browser reports{' '}
            <strong>{systemTz}</strong>, which may be incorrect.
          </CardDescription>
        </CardHeader>
        <CardPanel className="flex flex-col gap-4">
          <Field>
            <FieldLabel>App timezone</FieldLabel>
            <TimezoneSelect value={timezone} onChange={setTimezone} />
          </Field>
          <div className="flex items-center gap-3">
            <Button
              onClick={handleSave}
              loading={saving}
              disabled={!changed}
            >
              {saved ? 'Saved!' : 'Save changes'}
            </Button>
            {changed && (
              <button
                type="button"
                className="text-sm text-muted-foreground hover:text-foreground transition-colors"
                onClick={() => setTimezone(user?.timezone ?? systemTz)}
              >
                Reset
              </button>
            )}
          </div>
        </CardPanel>
      </Card>
    </div>
  )
}
