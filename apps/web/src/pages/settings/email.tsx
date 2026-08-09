import { useRef, useState } from 'react'
import { useQuery, useMutation } from 'urql'
import { useTimezone } from '@/contexts/timezone-context'
import { formatInTz } from '@/lib/tz'
import { MailIcon, CheckCircle2Icon, AlertCircleIcon, RefreshCwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from '@/components/ui/card'
import { Field, FieldLabel } from '@/components/ui/field'
import { Form } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectPopup,
  SelectItem,
} from '@/components/ui/select'
import {
  IMAP_CONFIG_QUERY,
  UPDATE_IMAP_CONFIG_MUTATION,
  TEST_IMAP_CONNECTION_MUTATION,
  TRIGGER_EMAIL_POLL_MUTATION,
  EMAIL_INGEST_LOG_QUERY,
  type GqlImapConfig,
  type GqlEmailIngestEntry,
  type GqlCalendarForPicker,
} from '@/lib/gql'

// ─── Config form ──────────────────────────────────────────────────────────────

function ImapConfigForm({
  config,
  calendars,
}: {
  config: GqlImapConfig
  calendars: GqlCalendarForPicker[]
}) {
  const formRef = useRef<HTMLFormElement>(null)
  const [, updateConfig] = useMutation(UPDATE_IMAP_CONFIG_MUTATION)
  const [, testConnection] = useMutation(TEST_IMAP_CONNECTION_MUTATION)
  const [enabled, setEnabled] = useState(config.enabled)
  const [passwordChanged, setPasswordChanged] = useState(false)
  const [targetCalendarId, setTargetCalendarId] = useState<string | null>(config.targetCalendarId ?? null)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saveSuccess, setSaveSuccess] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null)

  function buildInput(data: FormData) {
    const input: Record<string, string | number | boolean | undefined> = {
      host: String(data.get('host') ?? '').trim() || undefined,
      port: Number(data.get('port') ?? 993),
      user: String(data.get('user') ?? '').trim() || undefined,
      mailbox: String(data.get('mailbox') ?? '').trim() || 'INBOX',
      pollIntervalMinutes: Number(data.get('pollIntervalMinutes') ?? 5),
      enabled,
      targetCalendarId: targetCalendarId || undefined as string | undefined,
    }
    if (passwordChanged) {
      input.password = String(data.get('password') ?? '').trim() || undefined
    }
    return input
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setSaveError(null)
    setSaveSuccess(false)
    setTestResult(null)
    setSaving(true)
    const result = await updateConfig({ input: buildInput(new FormData(e.currentTarget)) })
    setSaving(false)
    if (result.error) {
      setSaveError(result.error.graphQLErrors[0]?.message ?? 'Failed to save')
    } else {
      setSaveSuccess(true)
      setPasswordChanged(false)
      setTimeout(() => setSaveSuccess(false), 3000)
    }
  }

  async function handleTest() {
    setTestResult(null)
    setTesting(true)
    if (formRef.current) {
      const saveResult = await updateConfig({ input: buildInput(new FormData(formRef.current)) })
      if (saveResult.error) {
        setTestResult({ ok: false, message: saveResult.error.graphQLErrors[0]?.message ?? 'Failed to save config' })
        setTesting(false)
        return
      }
    }
    const result = await testConnection({})
    setTesting(false)
    if (result.error) {
      setTestResult({ ok: false, message: result.error.graphQLErrors[0]?.message ?? result.error.message })
      return
    }
    const errorMsg = result.data?.testImapConnection
    setTestResult(
      errorMsg
        ? { ok: false, message: errorMsg }
        : { ok: true, message: 'Connection successful' },
    )
  }

  return (
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    <Form ref={formRef as any} className="flex flex-col gap-4" onSubmit={handleSubmit}>
      <Field className="flex items-center justify-between">
        <div>
          <FieldLabel className="mb-0">Enable polling</FieldLabel>
          <p className="text-xs text-muted-foreground mt-0.5">Automatically check for new emails on the configured interval</p>
        </div>
        <Switch checked={enabled} onCheckedChange={setEnabled} />
      </Field>

      <Separator />

      <div className="grid grid-cols-[1fr_120px] gap-4">
        <Field>
          <FieldLabel>IMAP Host</FieldLabel>
          <Input
            name="host"
            placeholder="imap.fastmail.com"
            defaultValue={config.host ?? ''}
          />
        </Field>
        <Field>
          <FieldLabel>Port</FieldLabel>
          <Input
            name="port"
            type="number"
            placeholder="993"
            defaultValue={config.port}
          />
        </Field>
      </div>

      <Field>
        <FieldLabel>Username / Email</FieldLabel>
        <Input
          name="user"
          type="email"
          placeholder="you@example.com"
          defaultValue={config.user ?? ''}
          autoComplete="off"
        />
      </Field>

      <Field>
        <FieldLabel>
          App Password
          {config.passwordSet && !passwordChanged && (
            <span className="ml-1.5 font-normal text-muted-foreground">(currently set)</span>
          )}
        </FieldLabel>
        <Input
          name="password"
          type="password"
          placeholder={config.passwordSet && !passwordChanged ? '••••••••••••••••' : 'Enter app password'}
          autoComplete="new-password"
          onChange={() => setPasswordChanged(true)}
        />
        <p className="text-xs text-muted-foreground">
          Use a Fastmail app password, not your login password.
          Create one at Fastmail → Settings → Privacy &amp; Security → App Passwords.
        </p>
      </Field>

      <Separator />

      <div className="grid grid-cols-2 gap-4">
        <Field>
          <FieldLabel>Mailbox / Folder</FieldLabel>
          <Input
            name="mailbox"
            placeholder="INBOX"
            defaultValue={config.mailbox}
          />
        </Field>
        <Field>
          <FieldLabel>Poll interval (minutes)</FieldLabel>
          <Input
            name="pollIntervalMinutes"
            type="number"
            min="1"
            max="1440"
            defaultValue={config.pollIntervalMinutes}
          />
        </Field>
      </div>

      <Field>
        <FieldLabel>
          Target calendar for ICS events
        </FieldLabel>
        <Select value={targetCalendarId ?? ''} onValueChange={(v) => setTargetCalendarId(v || null)}>
          <SelectTrigger>
            <SelectValue placeholder="Select a calendar..." />
          </SelectTrigger>
          <SelectPopup>
            <SelectItem value="">No calendar selected</SelectItem>
            {calendars.map((cal) => (
              <SelectItem key={cal.id} value={cal.id}>
                <span className="flex items-center gap-2">
                  <span
                    className="inline-block size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: cal.color }}
                  />
                  <span className="text-muted-foreground text-xs">{cal.family.name} /</span>
                  {cal.name}
                </span>
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        <p className="text-xs text-muted-foreground">
          Calendar events from forwarded emails (.ics attachments) will be added here.
        </p>
      </Field>

      {saveError && (
        <div className="flex items-center gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <AlertCircleIcon className="size-4 shrink-0" />
          {saveError}
        </div>
      )}

      {saveSuccess && (
        <div className="flex items-center gap-2 rounded-lg bg-green-500/10 px-3 py-2 text-sm text-green-700 dark:text-green-400">
          <CheckCircle2Icon className="size-4 shrink-0" />
          Configuration saved
        </div>
      )}

      {testResult && (
        <div className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm ${testResult.ok ? 'bg-green-500/10 text-green-700 dark:text-green-400' : 'bg-destructive/10 text-destructive'}`}>
          {testResult.ok
            ? <CheckCircle2Icon className="size-4 shrink-0 mt-0.5" />
            : <AlertCircleIcon className="size-4 shrink-0 mt-0.5" />}
          <span className="break-all">{testResult.message}</span>
        </div>
      )}

      <div className="flex items-center gap-2 justify-end">
        <Button type="button" variant="outline" loading={testing} onClick={handleTest}>
          Test connection
        </Button>
        <Button type="submit" loading={saving}>
          Save
        </Button>
      </div>
    </Form>
  )
}

// ─── Activity log ─────────────────────────────────────────────────────────────

const RESULT_STYLES: Record<string, string> = {
  calendar_event: 'bg-green-500/10 text-green-700 dark:text-green-400',
  ignored: 'bg-muted text-muted-foreground',
  no_calendar: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  error: 'bg-destructive/10 text-destructive',
}

const RESULT_LABELS: Record<string, string> = {
  calendar_event: 'Event created',
  ignored: 'Ignored',
  no_calendar: 'No calendar',
  error: 'Error',
}

function ActivityLog() {
  const tz = useTimezone()
  const [{ data, fetching }, refetch] = useQuery({ query: EMAIL_INGEST_LOG_QUERY, variables: { limit: 30 } })
  const [, triggerPoll] = useMutation(TRIGGER_EMAIL_POLL_MUTATION)
  const [polling, setPolling] = useState(false)
  const [pollResult, setPollResult] = useState<string | null>(null)

  async function handlePollNow() {
    setPolling(true)
    setPollResult(null)
    const result = await triggerPoll({})
    setPolling(false)
    if (result.error) {
      setPollResult(`Error: ${result.error.graphQLErrors[0]?.message ?? result.error.message}`)
    } else {
      const count = result.data?.triggerEmailPoll ?? 0
      setPollResult(count === 0 ? 'No new messages found' : `Processed ${count} message${count === 1 ? '' : 's'}`)
      refetch({ requestPolicy: 'network-only' })
    }
  }

  const entries: GqlEmailIngestEntry[] = data?.emailIngestLog ?? []

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        {pollResult && (
          <p className="text-sm text-muted-foreground">{pollResult}</p>
        )}
        {!pollResult && <span />}
        <Button variant="outline" size="sm" loading={polling} onClick={handlePollNow}>
          <RefreshCwIcon className="size-3.5" />
          Poll now
        </Button>
      </div>

      {fetching ? (
        <div className="flex justify-center py-6">
          <div className="size-5 animate-spin rounded-full border-2 border-muted-foreground border-t-foreground" />
        </div>
      ) : entries.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No emails processed yet</p>
      ) : (
        <div className="divide-y rounded-lg border overflow-hidden">
          {entries.map((entry) => (
            <div key={entry.id} className="flex items-start gap-3 bg-card px-4 py-3 text-sm">
              <div className="flex-1 min-w-0">
                <p className="font-medium truncate">{entry.subject ?? <span className="text-muted-foreground italic">No subject</span>}</p>
                <p className="text-xs text-muted-foreground truncate">{entry.fromAddress ?? '—'}</p>
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${RESULT_STYLES[entry.result] ?? RESULT_STYLES.ignored}`}>
                  {RESULT_LABELS[entry.result] ?? entry.result}
                </span>
                <span className="text-xs text-muted-foreground">
                  {formatInTz(entry.processedAt.replace(' ', 'T') + 'Z', 'MMM d, HH:mm', tz)}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export function EmailSettingsPage() {
  const [{ data, fetching, error }] = useQuery({ query: IMAP_CONFIG_QUERY })

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MailIcon className="size-5" />
            Email Ingest
          </CardTitle>
          <CardDescription>
            Forward emails to a dedicated mailbox and the app will automatically import calendar events from .ics attachments.
          </CardDescription>
        </CardHeader>
        <CardPanel>
          {fetching ? (
            <div className="flex justify-center py-6">
              <div className="size-5 animate-spin rounded-full border-2 border-muted-foreground border-t-foreground" />
            </div>
          ) : error ? (
            <p className="text-sm text-destructive">
              {error.graphQLErrors[0]?.message ?? 'Failed to load config'}
            </p>
          ) : data?.imapConfig ? (
            <ImapConfigForm config={data.imapConfig} calendars={data.allCalendars ?? []} />
          ) : null}
        </CardPanel>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent Activity</CardTitle>
          <CardDescription>
            Last 30 emails processed. Use &quot;Poll now&quot; to manually trigger a check.
          </CardDescription>
        </CardHeader>
        <CardPanel>
          <ActivityLog />
        </CardPanel>
      </Card>
    </div>
  )
}
