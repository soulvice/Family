import { useState } from 'react'
import { useQuery, useMutation } from 'urql'
import { ImageIcon, CheckCircle2Icon, AlertCircleIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from '@/components/ui/card'
import { Field, FieldLabel } from '@/components/ui/field'
import { Form } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { IMMICH_CONFIG_QUERY, UPDATE_IMMICH_CONFIG_MUTATION, type GqlImmichConfig } from '@/lib/gql'

const API_BASE = import.meta.env.VITE_API_URL?.replace('/graphql', '') ?? ''

function ImmichConfigForm({ config }: { config: GqlImmichConfig }) {
  const [, updateConfig] = useMutation(UPDATE_IMMICH_CONFIG_MUTATION)
  const [apiKeyChanged, setApiKeyChanged] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saveSuccess, setSaveSuccess] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setSaveError(null)
    setSaveSuccess(false)
    setTestResult(null)
    const data = new FormData(e.currentTarget)
    const input: Record<string, string | undefined> = {
      url: String(data.get('url') ?? '').trim() || undefined,
    }
    if (apiKeyChanged) input.apiKey = String(data.get('apiKey') ?? '').trim() || undefined
    setSaving(true)
    const result = await updateConfig({ input })
    setSaving(false)
    if (result.error) {
      setSaveError(result.error.graphQLErrors[0]?.message ?? 'Failed to save')
    } else {
      setSaveSuccess(true)
      setApiKeyChanged(false)
      setTimeout(() => setSaveSuccess(false), 3000)
    }
  }

  async function handleTest(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setTestResult(null)
    setTesting(true)
    try {
      const res = await fetch(`${API_BASE}/immich/wallpaper`, { credentials: 'include' })
      setTestResult(
        res.status === 204
          ? { ok: false, message: 'No images returned — check URL and API key' }
          : res.ok
          ? { ok: true, message: 'Connection successful' }
          : { ok: false, message: `Immich returned ${res.status}` },
      )
    } catch {
      setTestResult({ ok: false, message: 'Could not reach Immich server' })
    } finally {
      setTesting(false)
    }
  }

  return (
    <Form className="flex flex-col gap-4" onSubmit={handleSubmit}>
      <Field>
        <FieldLabel>Immich URL</FieldLabel>
        <Input
          name="url"
          type="url"
          placeholder="http://192.168.1.100:2283"
          defaultValue={config.url ?? ''}
        />
      </Field>

      <Separator />

      <Field>
        <FieldLabel>
          API Key
          {config.apiKeySet && !apiKeyChanged && (
            <span className="ml-1.5 font-normal text-muted-foreground">(currently set)</span>
          )}
        </FieldLabel>
        <Input
          name="apiKey"
          type="password"
          placeholder={config.apiKeySet && !apiKeyChanged ? '••••••••••••••••' : 'Paste your Immich API key'}
          autoComplete="new-password"
          onChange={() => setApiKeyChanged(true)}
        />
      </Field>

      <p className="text-xs text-muted-foreground">
        Generate an API key in Immich under Account Settings → API Keys.
      </p>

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
        <div className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${testResult.ok ? 'bg-green-500/10 text-green-700 dark:text-green-400' : 'bg-destructive/10 text-destructive'}`}>
          {testResult.ok ? <CheckCircle2Icon className="size-4 shrink-0" /> : <AlertCircleIcon className="size-4 shrink-0" />}
          {testResult.message}
        </div>
      )}

      <div className="flex items-center gap-2 justify-end">
        <Button type="button" variant="outline" loading={testing} onClick={(e) => handleTest(e as unknown as React.FormEvent<HTMLFormElement>)}>
          Test connection
        </Button>
        <Button type="submit" loading={saving}>Save</Button>
      </div>
    </Form>
  )
}

export function ImmichSettingsPage() {
  const [{ data, fetching, error }] = useQuery({ query: IMMICH_CONFIG_QUERY })

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ImageIcon className="size-5" />
            Immich Photos
          </CardTitle>
          <CardDescription>
            Connect your Immich instance to display a photo album and use family photos as the login screen wallpaper.
          </CardDescription>
        </CardHeader>
        <CardPanel>
          {fetching ? (
            <div className="flex justify-center py-6">
              <div className="size-5 animate-spin rounded-full border-2 border-muted-foreground border-t-foreground" />
            </div>
          ) : error ? (
            <p className="text-sm text-destructive">{error.graphQLErrors[0]?.message ?? 'Failed to load config'}</p>
          ) : data?.immichConfig ? (
            <ImmichConfigForm config={data.immichConfig} />
          ) : null}
        </CardPanel>
      </Card>
    </div>
  )
}
