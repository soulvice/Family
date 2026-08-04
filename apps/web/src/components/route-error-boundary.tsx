import { isRouteErrorResponse, useRouteError, useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'

export function RouteErrorBoundary() {
  const error = useRouteError()
  const navigate = useNavigate()

  const is404 = isRouteErrorResponse(error) && error.status === 404

  const title = is404 ? 'Page not found' : 'Something went wrong'
  const description = is404
    ? "The page you're looking for doesn't exist or was moved."
    : error instanceof Error
      ? error.message
      : 'An unexpected error occurred.'

  return (
    <div className="flex h-screen flex-col items-center justify-center gap-6 p-6 text-center">
      <div className="flex flex-col items-center gap-2">
        <span className="text-5xl font-bold text-muted-foreground">{is404 ? '404' : '500'}</span>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="max-w-sm text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="flex gap-3">
        <Button variant="outline" onClick={() => navigate(-1)}>
          Go back
        </Button>
        <Button onClick={() => navigate('/', { replace: true })}>
          Home
        </Button>
      </div>
    </div>
  )
}
