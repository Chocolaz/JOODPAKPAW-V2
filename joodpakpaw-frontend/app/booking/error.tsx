'use client'

import { RouteErrorFallback } from '@/app/_components/RouteErrorFallback'

export default function BookingError({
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
      title="Booking page error"
      description="We couldn't load your booking summary right now. Please try again in a moment."
    />
  )
}
