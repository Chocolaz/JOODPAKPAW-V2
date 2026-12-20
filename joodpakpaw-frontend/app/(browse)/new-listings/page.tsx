'use client'

import { useEffect, useState } from 'react'
import { Compass } from 'lucide-react'
import { getProperties } from '@/lib/api'
import { Property } from '@/types'
import { useAuth } from '@/app/_components/AuthContext'
import { useBrowseFilters } from '@/app/_hooks/useBrowseFilters'
import { BrowsePageLayout, PAGE_SIZE } from '../_components/BrowsePageLayout'

export default function NewListingsPage() {
  const [properties, setProperties] = useState<Property[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const { isAuthenticated } = useAuth()
  const { filters } = useBrowseFilters()

  const petTypesKey = filters.petTypes.join(',')

  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      if (active) setIsLoading(true)
    })
    getProperties(1, 500, {
      days: 30,
      petTypes: petTypesKey || undefined,
      minRating: filters.minRating || undefined,
      maxPrice: filters.maxPrice || undefined,
    })
      .then((res) => {
        if (active) setProperties(res.data)
      })
      .catch(console.error)
      .finally(() => {
        if (active) setIsLoading(false)
      })
    return () => {
      active = false
    }
  }, [isAuthenticated, petTypesKey, filters.minRating, filters.maxPrice])

  const filtered = properties

  return (
    <BrowsePageLayout
      title="New Listings"
      icon={<Compass className="w-5 h-5 text-deep-teal/70" strokeWidth={1.5} />}
      isLoading={isLoading}
      filtered={filtered}
      visibleCount={visibleCount}
      setVisibleCount={setVisibleCount}
      showHeartIcon={isAuthenticated}
      showPetPolicyChip={true}
    />
  )
}
