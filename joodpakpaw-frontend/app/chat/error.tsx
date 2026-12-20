'use client'

import { RouteErrorFallback } from '@/app/_components/RouteErrorFallback'

export default function ChatError({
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
      title="Unable to load messages"
      description="Your conversations couldn't be loaded right now. Please try again."
    />
  )
}
