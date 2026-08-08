import { useEffect, useRef } from 'react'
import { useParams, useNavigate } from 'react-router'
import { DownloadIcon, LinkIcon, LogInIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/contexts/auth-context'

export function SharePage() {
  const { shortId } = useParams<{ shortId: string }>()
  const { user, loading } = useAuth()
  const navigate = useNavigate()
  const triggered = useRef(false)

  // Once auth is known and user is logged in, trigger the download automatically.
  useEffect(() => {
    if (loading || !user || triggered.current || !shortId) return
    triggered.current = true
    const a = document.createElement('a')
    a.href = `/f/${shortId}`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  }, [loading, user, shortId])

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <div className="size-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    )
  }

  if (!user) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground text-2xl font-bold shadow-lg">
            <LinkIcon className="size-6" />
          </div>
          <h1 className="text-xl font-semibold">Sign in to access this file</h1>
          <p className="text-sm text-muted-foreground max-w-xs">
            This shared file is only available to family members. Sign in to download it.
          </p>
        </div>
        <Button onClick={() => navigate(`/login?next=/share/${shortId}`)}>
          <LogInIcon className="size-4" />
          Sign in
        </Button>
      </div>
    )
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400">
          <DownloadIcon className="size-6" />
        </div>
        <h1 className="text-xl font-semibold">Your download should start shortly</h1>
        <p className="text-sm text-muted-foreground">If it doesn't, click the button below.</p>
      </div>
      <div className="flex gap-3">
        <Button variant="outline" onClick={() => navigate('/')}>Go home</Button>
        <Button onClick={() => { window.location.href = `/f/${shortId}` }}>
          <DownloadIcon className="size-4" /> Download again
        </Button>
      </div>
    </div>
  )
}
