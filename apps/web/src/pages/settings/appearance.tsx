import { useState } from 'react'
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'

const DAY_OPTIONS = [3, 5, 7, 10, 14, 30]

function loadDays(): number {
  try {
    const v = parseInt(localStorage.getItem('upcoming-events-days') ?? '', 10)
    return Number.isFinite(v) && v > 0 ? v : 5
  } catch {
    return 5
  }
}

export function AppearanceSettingsPage() {
  const [upcomingDays, setUpcomingDays] = useState(loadDays)
  const [saved, setSaved] = useState(false)

  function handleSave() {
    localStorage.setItem('upcoming-events-days', String(upcomingDays))
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
          <CardDescription>Customize how the app looks and behaves</CardDescription>
        </CardHeader>
        <CardPanel>
          <div className="flex flex-col gap-6">
            <div className="flex items-start justify-between gap-4">
              <div className="flex flex-col gap-1">
                <p className="text-sm font-medium">Upcoming events window</p>
                <p className="text-sm text-muted-foreground">
                  How many days ahead to show on the dashboard
                </p>
              </div>
              <select
                value={upcomingDays}
                onChange={(e) => { setUpcomingDays(Number(e.target.value)); setSaved(false) }}
                className="w-28 rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-ring focus:ring-[3px] focus:ring-ring/24 dark:bg-input/32"
              >
                {DAY_OPTIONS.map((d) => (
                  <option key={d} value={d}>{d} days</option>
                ))}
              </select>
            </div>

            <div className="flex justify-end">
              <Button size="sm" onClick={handleSave}>
                {saved ? 'Saved!' : 'Save changes'}
              </Button>
            </div>
          </div>
        </CardPanel>
      </Card>
    </div>
  )
}
