import { Skeleton } from '@/components/ui/skeleton'

export default function DetailLoading() {
  return (
    <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <Skeleton className="h-8 w-2/3 max-w-md rounded-lg" />
      <Skeleton className="h-4 w-1/3 max-w-xs rounded-md" />
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <Skeleton className="md:col-span-2 h-72 md:h-80 rounded-2xl" />
        <Skeleton className="hidden md:block h-80 rounded-2xl" />
        <Skeleton className="hidden md:block h-80 rounded-2xl" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </div>
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    </div>
  )
}
