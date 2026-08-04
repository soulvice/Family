import { useState } from 'react'
import { useNavigate } from 'react-router'
import { UsersIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardFooter, CardHeader, CardPanel, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Form } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { toastManager } from '@/components/ui/toast'
import { urqlClient } from '@/lib/urql'
import { CREATE_FAMILY_MUTATION } from '@/lib/gql'

export function CreateFamilyPage() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    const data = new FormData(e.currentTarget)
    const name = String(data.get('name') ?? '').trim()
    if (!name) return

    setLoading(true)
    try {
      const result = await urqlClient.mutation(CREATE_FAMILY_MUTATION, { name }).toPromise()
      if (result.error || !result.data?.createFamily) {
        throw new Error(result.error?.graphQLErrors[0]?.message ?? 'Failed to create family')
      }
      toastManager.add({ title: `${name} created!`, description: 'Your family is ready.' })
      navigate(`/onboarding/invite?familyId=${result.data.createFamily.id}`, { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <div className="mb-3 flex size-12 items-center justify-center rounded-xl bg-primary/10">
            <UsersIcon className="size-6 text-primary" />
          </div>
          <CardTitle className="text-2xl">Name your family</CardTitle>
          <CardDescription>
            This is how everyone will identify the group. You can change it later.
          </CardDescription>
        </CardHeader>
        <CardPanel>
          <Form className="flex flex-col gap-4" onSubmit={handleSubmit}>
            <Field>
              <FieldLabel>Family name</FieldLabel>
              <Input
                name="name"
                type="text"
                placeholder="The Smith Family"
                autoFocus
                required
              />
              <FieldDescription>Keep it fun — it shows in the app</FieldDescription>
              {error && <FieldError>{error}</FieldError>}
            </Field>
            <Button type="submit" className="w-full" loading={loading}>
              Create family
            </Button>
          </Form>
        </CardPanel>
      </Card>
    </div>
  )
}
