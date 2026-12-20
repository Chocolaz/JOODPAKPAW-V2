'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { AlertTriangle, Home, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface RouteErrorFallbackProps {
  error: Error & { digest?: string }
  reset: () => void
  title?: string
  description?: string
  backHref?: string
  backLabel?: string
}

export function RouteErrorFallback({
  error,
  reset,
  title = 'Unable to load this section',
  description = 'An unexpected error occurred while loading this page. Try again or return home.',
  backHref = '/',
  backLabel = 'Back to home',
}: RouteErrorFallbackProps) {
  useEffect(() => {
    console.error('[JoodPakPaw RouteError]', error)
  }, [error])

  return (
    <div className="min-h-[60vh] w-full flex flex-col items-center justify-center px-4 sm:px-6 py-12">
      <div className="w-full max-w-md rounded-xl bg-white border border-gray-200/80 shadow-xs p-6 sm:p-8 flex flex-col items-center text-center">
        <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-lg bg-off-white border border-gray-200/80">
          <AlertTriangle
            className="h-5 w-5 text-deep-teal"
            strokeWidth={1.5}
            aria-hidden="true"
          />
        </div>
        <h2 className="font-baloo2 baloo2 font-semibold text-deep-teal">
          {title}
        </h2>
        <p className="mt-2.5 text-sm text-neutral-gray leading-relaxed">
          {description}
        </p>
        {error.digest && (
          <p className="mt-3 text-xs text-gray-500 font-mono tabular-nums">
            Ref: {error.digest}
          </p>
        )}
        <div className="mt-6 flex w-full flex-col sm:flex-row gap-3">
          <Button
            type="button"
            onClick={() => reset()}
            className="min-h-[44px] flex-1 rounded-lg bg-deep-teal text-white hover:bg-deep-teal/90 transition-colors duration-150 cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            Try again
          </Button>
          <Button
            asChild
            variant="outline"
            className="min-h-[44px] flex-1 rounded-lg border-gray-200 bg-white text-gray-700 hover:bg-gray-50 transition-colors duration-150"
          >
            <Link href={backHref}>
              <Home className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              {backLabel}
            </Link>
          </Button>
        </div>
      </div>
    </div>
  )
}
