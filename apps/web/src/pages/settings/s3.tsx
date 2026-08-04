import { useRef, useState } from 'react'
import { useQuery, useMutation } from 'urql'
import { CheckCircle2Icon, AlertCircleIcon, DatabaseIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from '@/components/ui/card'
import { Field, FieldLabel } from '@/components/ui/field'
import { Form } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { S3_CONFIG_QUERY, UPDATE_S3_CONFIG_MUTATION, TEST_S3_CONNECTION_MUTATION, type GqlS3Config } from '@/lib/gql'

function S3ConfigForm({ config }: { config: GqlS3Config }) {
  const [, updateConfig] = useMutation(UPDATE_S3_CONFIG_MUTATION)
  const [, testConnection] = useMutation(TEST_S3_CONNECTION_MUTATION)
  const formRef = useRef<HTMLFormElement>(null)
  const [secretChanged, setSecretChanged] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saveSuccess, setSaveSuccess] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null)

  function buildInput(data: FormData) {
    const input: Record<string, string | undefined> = {
      endpoint: String(data.get('endpoint') ?? '').trim() || undefined,
      bucket: String(data.get('bucket') ?? '').trim() || undefined,
      region: String(data.get('region') ?? '').trim() || undefined,
      accessKeyId: String(data.get('accessKeyId') ?? '').trim() || undefined,
    }
    if (secretChanged) {
      input.secretAccessKey = String(data.get('secretAccessKey') ?? '').trim() || undefined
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
      setTimeout(() => setSaveSuccess(false), 3000)
    }
  }

  async function handleTest() {
    setTestResult(null)
    setTesting(true)

    // Save current form values first so the test runs against what's on screen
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
    const errorMsg = result.data?.testS3Connection
    setTestResult(
      errorMsg
        ? { ok: false, message: errorMsg }
        : { ok: true, message: 'Connection successful' },
    )
  }

  return (
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    <Form ref={formRef as any} className="flex flex-col gap-4" onSubmit={handleSubmit}>
      <Field>
        <FieldLabel>
          Endpoint URL
          <span className="ml-1.5 font-normal text-muted-foreground">(leave blank for AWS S3)</span>
        </FieldLabel>
        <Input
          name="endpoint"
          type="url"
          placeholder="https://minio.example.com"
          defaultValue={config.endpoint ?? ''}
        />
      </Field>

      <div className="grid grid-cols-2 gap-4">
        <Field>
          <FieldLabel>Bucket</FieldLabel>
          <Input name="bucket" placeholder="family-files" defaultValue={config.bucket} required />
        </Field>
        <Field>
          <FieldLabel>Region</FieldLabel>
          <Input name="region" placeholder="us-east-1" defaultValue={config.region} required />
        </Field>
      </div>

      <Separator />

      <Field>
        <FieldLabel>Access Key ID</FieldLabel>
        <Input
          name="accessKeyId"
          placeholder="AKIAIOSFODNN7EXAMPLE"
          defaultValue={config.accessKeyId ?? ''}
          autoComplete="off"
        />
      </Field>

      <Field>
        <FieldLabel>
          Secret Access Key
          {config.secretAccessKeySet && !secretChanged && (
            <span className="ml-1.5 font-normal text-muted-foreground">(currently set)</span>
          )}
        </FieldLabel>
        <Input
          name="secretAccessKey"
          type="password"
          placeholder={config.secretAccessKeySet && !secretChanged ? '••••••••••••••••' : 'Enter secret key'}
          autoComplete="new-password"
          onChange={() => setSecretChanged(true)}
        />
      </Field>

      <p className="text-xs text-muted-foreground">
        Leave fields blank to fall back to environment variables (
        <code className="font-mono">AWS_ACCESS_KEY_ID</code>,{' '}
        <code className="font-mono">S3_BUCKET</code>, etc.).
        Changes take effect immediately — no restart required.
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
        <div className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm ${testResult.ok ? 'bg-green-500/10 text-green-700 dark:text-green-400' : 'bg-destructive/10 text-destructive'}`}>
          {testResult.ok
            ? <CheckCircle2Icon className="size-4 shrink-0 mt-0.5" />
            : <AlertCircleIcon className="size-4 shrink-0 mt-0.5" />
          }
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

export function S3SettingsPage() {
  const [{ data, fetching, error }] = useQuery({ query: S3_CONFIG_QUERY })

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <DatabaseIcon className="size-5" />
            S3 Storage
          </CardTitle>
          <CardDescription>
            Configure your S3-compatible storage backend for file uploads and avatars.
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
          ) : data?.s3Config ? (
            <S3ConfigForm config={data.s3Config} />
          ) : null}
        </CardPanel>
      </Card>
    </div>
  )
}
