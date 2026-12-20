'use client'

import { RouteErrorFallback } from '@/app/_components/RouteErrorFallback'

export default function DetailError({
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
      title="Could not load property"
      description="Something went wrong while loading this stay's details. Please try again or browse other pet-friendly stays."
    />
  )
}
