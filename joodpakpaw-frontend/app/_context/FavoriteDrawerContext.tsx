'use client'

import * as React from 'react'
import { FavoriteDrawer } from '@/app/_components/FavoriteDrawer'

interface OpenFavoriteDrawerOptions {
  propertyId: number
  currentFolderId?: number | null
  onSuccess?: (folderId?: number) => void
}

interface FavoriteDrawerContextValue {
  openFavoriteDrawer: (options: OpenFavoriteDrawerOptions) => void
  closeFavoriteDrawer: () => void
}

const FavoriteDrawerContext = React.createContext<
  FavoriteDrawerContextValue | undefined
>(undefined)

export function FavoriteDrawerProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const [isOpen, setIsOpen] = React.useState(false)
  const [activeOptions, setActiveOptions] =
    React.useState<OpenFavoriteDrawerOptions | null>(null)

  const openFavoriteDrawer = React.useCallback(
    (options: OpenFavoriteDrawerOptions) => {
      setActiveOptions(options)
      setIsOpen(true)
    },
    []
  )

  const closeFavoriteDrawer = React.useCallback(() => {
    setIsOpen(false)
  }, [])

  const value = React.useMemo(
    () => ({ openFavoriteDrawer, closeFavoriteDrawer }),
    [openFavoriteDrawer, closeFavoriteDrawer]
  )

  return (
    <FavoriteDrawerContext.Provider value={value}>
      {children}
      {activeOptions && (
        <FavoriteDrawer
          propertyId={activeOptions.propertyId}
          isOpen={isOpen}
          onOpenChange={setIsOpen}
          currentFolderId={activeOptions.currentFolderId}
          onSuccess={activeOptions.onSuccess}
        />
      )}
    </FavoriteDrawerContext.Provider>
  )
}

export function useFavoriteDrawer(): FavoriteDrawerContextValue {
  const ctx = React.useContext(FavoriteDrawerContext)
  if (!ctx) {
    throw new Error(
      'useFavoriteDrawer must be used within a FavoriteDrawerProvider'
    )
  }
  return ctx
}
