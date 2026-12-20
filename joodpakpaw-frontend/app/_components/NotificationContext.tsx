'use client'

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  ReactNode,
} from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { useAuth } from './AuthContext'
import { connectSocket, disconnectSocket } from '@/lib/socket'
import { refreshAccessToken } from '@/lib/authenUtils'
import {
  getNotifications,
  deleteAllNotifications,
  deleteNotificationById,
  markNotificationAsRead,
  markAllNotificationsAsRead,
} from '@/lib/api'
import { AppNotification } from '@/types'
import { getNotificationRoute } from '@/app/notifications/_utils'

const READ_IDS_KEY_PREFIX = 'joodpakpaw_read_ids'
const MAX_STORED_READ_IDS = 500

interface NotificationContextType {
  notifications: AppNotification[]
  unreadCount: number
  isConnected: boolean | null
  isLoading: boolean
  markAsRead: (id: string) => void
  markAllAsRead: () => void
  deleteOne: (id: string) => Promise<void>
  clearAll: () => Promise<void>
}

const NotificationContext = createContext<NotificationContextType>({
  notifications: [],
  unreadCount: 0,
  isConnected: null,
  isLoading: false,
  markAsRead: () => {},
  markAllAsRead: () => {},
  deleteOne: async () => {},
  clearAll: async () => {},
})

export const useNotifications = () => useContext(NotificationContext)

function getReadIdsKey(userId?: number | null): string {
  return userId ? `${READ_IDS_KEY_PREFIX}_${userId}` : READ_IDS_KEY_PREFIX
}

function loadReadIds(userId?: number | null): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = localStorage.getItem(getReadIdsKey(userId))
    return new Set(raw ? (JSON.parse(raw) as string[]) : [])
  } catch {
    return new Set()
  }
}

function saveReadIds(ids: Set<string>, userId?: number | null) {
  try {
    const arr = [...ids]
    const trimmed =
      arr.length > MAX_STORED_READ_IDS
        ? arr.slice(arr.length - MAX_STORED_READ_IDS)
        : arr
    localStorage.setItem(getReadIdsKey(userId), JSON.stringify(trimmed))
  } catch {
    // ignore
  }
}

function parseNotification(
  raw: unknown,
  readIds: Set<string>
): AppNotification {
  const data =
    typeof raw === 'string'
      ? (JSON.parse(raw) as Record<string, unknown>)
      : (raw as Record<string, unknown>)

  const id = String(data?.id ?? Date.now())

  const referenceId =
    typeof data?.referenceId === 'number'
      ? data.referenceId
      : typeof data?.referenceId === 'string'
        ? parseInt(data.referenceId, 10) || undefined
        : undefined

  return {
    id,
    type: String(data?.type ?? 'info'),
    category: String(data?.category ?? 'general'),
    title: String(data?.title ?? 'Notification'),
    message: String(data?.message ?? ''),
    isRead: readIds.has(id) || Boolean(data?.isRead ?? false),
    receivedAt: String(data?.createdAt ?? new Date().toISOString()),
    referenceId,
    referenceTable:
      typeof data?.referenceTable === 'string'
        ? data.referenceTable
        : undefined,
    roleName:
      typeof data?.roleName === 'string' ? data.roleName : undefined,
    actionName:
      typeof data?.actionName === 'string' ? data.actionName : undefined,
  }
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const router = useRouter()
  const { isAuthenticated, user, refreshAuth } = useAuth()
  const userId = user?.id ?? null
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [isConnected, setIsConnected] = useState<boolean | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [reconnectKey, setReconnectKey] = useState(0)

  const unreadCount = notifications.filter((n) => !n.isRead).length

  const fetchNotifications = useCallback(async () => {
    setIsLoading(true)
    try {
      const readIds = loadReadIds(userId)
      const response = await getNotifications()
      const parsed = response.notifications.map((n) =>
        parseNotification(n, readIds)
      )
      setNotifications(parsed)
    } catch {
      // Keep existing state on error
    } finally {
      setIsLoading(false)
    }
  }, [userId])

  useEffect(() => {
    if (!isAuthenticated) {
      queueMicrotask(() => setNotifications([]))
      return
    }
    fetchNotifications()
  }, [isAuthenticated, fetchNotifications])

  const addNotification = useCallback((raw: unknown) => {
    try {
      const readIds = loadReadIds(userId)
      const notification = parseNotification(raw, readIds)
      setNotifications((prev) => {
        if (prev.some((n) => n.id === notification.id)) return prev
        return [notification, ...prev]
      })
    } catch {
      // ignore malformed data
    }
  }, [userId])

  const markAsRead = useCallback((id: string) => {
    const readIds = loadReadIds(userId)
    readIds.add(id)
    saveReadIds(readIds, userId)
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
    )
    markNotificationAsRead(id).catch(() => {})
  }, [userId])

  const markAllAsRead = useCallback(() => {
    setNotifications((prev) => {
      const readIds = loadReadIds(userId)
      prev.forEach((n) => readIds.add(n.id))
      saveReadIds(readIds, userId)
      return prev.map((n) => ({ ...n, isRead: true }))
    })
    markAllNotificationsAsRead().catch(() => {})
  }, [userId])

  const deleteOne = useCallback(async (id: string) => {
    await deleteNotificationById(id)
    setNotifications((prev) => prev.filter((n) => n.id !== id))
  }, [])

  const clearAll = useCallback(async () => {
    await deleteAllNotifications()
    setNotifications([])
  }, [])

  useEffect(() => {
    if (!isAuthenticated) {
      disconnectSocket()
      queueMicrotask(() => setIsConnected(null))
      return
    }

    queueMicrotask(() => setIsConnected(null))
    const socket = connectSocket()
    if (!socket) return

    let cancelled = false
    let disconnectTimer: ReturnType<typeof setTimeout> | null = null
    let authRetryCount = 0
    let hasFetchedForConnect = false

    const scheduleAuthRefresh = (delayMs: number) => {
      if (disconnectTimer || cancelled) return
      disconnectTimer = setTimeout(async () => {
        disconnectTimer = null
        if (cancelled) return
        const newToken = await refreshAccessToken()
        if (cancelled) return
        disconnectSocket()
        if (newToken) {
          setReconnectKey((k) => k + 1)
        } else {
          setIsConnected(false)
        }
      }, delayMs)
    }

    const onConnect = () => {
      authRetryCount = 0
      if (disconnectTimer) {
        clearTimeout(disconnectTimer)
        disconnectTimer = null
      }
      setIsConnected(true)
      if (!hasFetchedForConnect) {
        hasFetchedForConnect = true
        fetchNotifications()
      }
    }
    const onDisconnect = () => {
      hasFetchedForConnect = false
      scheduleAuthRefresh(4000)
    }
    const onConnectError = (err: Error) => {
      const msg = String(err?.message || '')
      if (
        (msg.includes('A-3005') || msg.toLowerCase().includes('token') || msg.toLowerCase().includes('unauthorized')) &&
        authRetryCount < 3
      ) {
        authRetryCount += 1
        scheduleAuthRefresh(authRetryCount * 2000)
      }
    }
    const onNotification = (data: unknown) => {
      try {
        const readIds = loadReadIds(userId)
        const notif = parseNotification(data, readIds)
        addNotification(data)

        const route = getNotificationRoute(notif)
        toast(notif.title, {
          description: notif.message,
          action: route
            ? {
                label: 'View',
                onClick: () => router.push(`${route}?from=toast`),
              }
            : undefined,
        })

        const govEvents = [
          'kyc_approved',
          'kyc_rejected',
          'property_banned',
          'property_unbanned',
          'account_banned',
          'account_unbanned',
        ]
        const rawObj =
          typeof data === 'object' && data !== null
            ? (data as Record<string, unknown>)
            : {}
        const eventName = String(
          rawObj.actionName ??
            rawObj.type ??
            notif.actionName ??
            notif.type ??
            ''
        )
        if (govEvents.includes(eventName)) {
          refreshAuth().catch(() => {})
        }
      } catch {
        // ignore malformed notification payload
      }
    }

    socket.on('connect', onConnect)
    socket.on('connected', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('connect_error', onConnectError)
    socket.on('notification', onNotification)

    if (socket.connected) {
      queueMicrotask(() => setIsConnected(true))
    }

    return () => {
      cancelled = true
      if (disconnectTimer) clearTimeout(disconnectTimer)
      socket.off('connect', onConnect)
      socket.off('connected', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('connect_error', onConnectError)
      socket.off('notification', onNotification)
    }
  }, [
    isAuthenticated,
    userId,
    reconnectKey,
    addNotification,
    fetchNotifications,
    refreshAuth,
    router,
  ])

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        isConnected,
        isLoading,
        markAsRead,
        markAllAsRead,
        deleteOne,
        clearAll,
      }}
    >
      {children}
    </NotificationContext.Provider>
  )
}
