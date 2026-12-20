'use client'

import { RouteErrorFallback } from '@/app/_components/RouteErrorFallback'

export default function ProfileError({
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
      title="Profile page error"
      description="We couldn't load your profile settings right now. Please try again."
    />
  )
}
