'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useNormalizedPathname } from '@/app/_hooks/useNormalizedPathname'
import { useAuth } from '@/app/_components/AuthContext'
import { BottomNav } from '@/app/_components/BottomNav'
import { DesktopNav } from '@/app/_components/DesktopNav'
import { AuthWrapper } from '@/app/_components/AuthWrapper'
import { Toaster } from '@/components/ui/sonner'
import { BookingProvider } from '@/app/_context/BookingContext'
import { FavoriteDrawerProvider } from '@/app/_context/FavoriteDrawerContext'
import { AuthModalProvider } from '@/app/_components/AuthModalProvider'
import { NotificationProvider } from '@/app/_components/NotificationContext'
import { ChatProvider } from '@/app/_components/ChatContext'

function AdminGuard() {
  const pathname = usePathname()
  const router = useRouter()
  const { user, loading } = useAuth()
  const isAdminUser = user?.role.some((r) => r.name === 'admin') ?? false
  const isAdminPath = pathname.startsWith('/admin')
  const isAuthenPath = pathname.startsWith('/authen')

  useEffect(() => {
    if (loading) return
    if (isAdminUser && !isAdminPath && !isAuthenPath) {
      router.replace('/admin/dashboard')
    }
  }, [isAdminUser, isAdminPath, isAuthenPath, loading, router])

  return null
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const normalizedPath = useNormalizedPathname()
  const isAdmin = normalizedPath.startsWith('/admin')
  const showBottomNav =
    !normalizedPath.startsWith('/authen') &&
    !isAdmin &&
    !normalizedPath.startsWith('/chat/')

  return (
    <AuthWrapper>
      <AdminGuard />
      <AuthModalProvider>
        <NotificationProvider>
          <ChatProvider>
            <BookingProvider>
              <FavoriteDrawerProvider>
                <DesktopNav />
                <div
                  className={`flex flex-col min-h-screen w-full${isAdmin ? '' : ` max-w-[1440px] mx-auto${normalizedPath.startsWith('/authen') || normalizedPath.startsWith('/booking') ? '' : ' lg:pt-16 xl:pt-[72px]'}`}`}
                >
                  <main className="flex-1">{children}</main>
                  {showBottomNav && <BottomNav />}
                </div>
                <Toaster />
              </FavoriteDrawerProvider>
            </BookingProvider>
          </ChatProvider>
        </NotificationProvider>
      </AuthModalProvider>
    </AuthWrapper>
  )
}
