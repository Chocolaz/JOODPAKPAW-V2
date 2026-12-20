'use client'

import { RouteErrorFallback } from '@/app/_components/RouteErrorFallback'

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <RouteErrorFallback
      error={error}
      reset={reset}
      title="Admin panel error"
      description="We ran into an error while loading this admin view. Please retry."
      backHref="/admin/dashboard"
      backLabel="Dashboard"
    />
  )
}
