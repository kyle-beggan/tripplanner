'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Bell, CalendarPlus, CheckCheck, Clock, MessageCircle, MessageSquare, Pencil, Trash2, X } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import { createClient } from '@/utils/supabase/client'
import { isNativeApp, notifyUnreadChanged, syncAppBadge, triggerHaptic, UNREAD_CHANGED_EVENT } from '@/lib/native'

interface NotificationItem {
    id: string
    trip_id: string | null
    type: 'activity_added' | 'activity_updated' | 'activity_reminder' | 'trip_chat' | 'feedback_comment'
    title: string
    body: string
    url: string | null
    read_at: string | null
    created_at: string
}

export default function NotificationBell({ userId }: { userId?: string }) {
    const [isOpen, setIsOpen] = useState(false)
    const [items, setItems] = useState<NotificationItem[]>([])
    const [unreadCount, setUnreadCount] = useState(0)
    const [loading, setLoading] = useState(false)
    const dropdownRef = useRef<HTMLDivElement>(null)
    const seenIdsRef = useRef<Set<string>>(new Set())
    const router = useRouter()

    const fetchNotifications = useCallback(async () => {
        try {
            const res = await fetch('/api/notifications', { cache: 'no-store' })
            if (!res.ok) return
            const data = (await res.json()) as {
                notifications?: NotificationItem[]
                unreadCount?: number
            }
            const nextItems = data.notifications || []
            for (const n of nextItems) seenIdsRef.current.add(n.id)
            setItems(nextItems)
            const count = data.unreadCount || 0
            setUnreadCount(count)
            void syncAppBadge(count)
        } catch {
            // Ignore transient offline errors
        }
    }, [])

    useEffect(() => {
        void fetchNotifications()

        const onUnreadChanged = () => {
            void fetchNotifications()
        }
        const onVisible = () => {
            if (document.visibilityState === 'visible') {
                void fetchNotifications()
            }
        }

        const pollTimer = setInterval(() => {
            if (document.visibilityState === 'visible') {
                void fetchNotifications()
            }
        }, 30_000)

        window.addEventListener(UNREAD_CHANGED_EVENT, onUnreadChanged)
        document.addEventListener('visibilitychange', onVisible)

        // Live Supabase Realtime subscription for instant bell badge + in-app alert
        let cleanupChannel: (() => void) | undefined
        if (userId) {
            const supabase = createClient()
            const channel = supabase
                .channel(`user-notifications-${userId}`)
                .on(
                    'postgres_changes',
                    {
                        event: 'INSERT',
                        schema: 'public',
                        table: 'notifications',
                        filter: `user_id=eq.${userId}`,
                    },
                    (payload) => {
                        const incoming = payload.new as NotificationItem | undefined
                        if (!incoming?.id || seenIdsRef.current.has(incoming.id)) return
                        seenIdsRef.current.add(incoming.id)

                        setItems((prev) => [incoming, ...prev].slice(0, 30))
                        setUnreadCount((prev) => {
                            const next = prev + 1
                            void syncAppBadge(next)
                            return next
                        })

                        // On web (or when native push isn't handling foreground toast), show an in-app toast
                        if (!isNativeApp()) {
                            toast.info(`${incoming.title}: ${incoming.body}`, incoming.url ? {
                                action: {
                                    label: 'View',
                                    onClick: () => router.push(incoming.url!),
                                },
                            } : undefined)
                        }
                    }
                )
                .subscribe()

            cleanupChannel = () => {
                void supabase.removeChannel(channel)
            }
        }

        return () => {
            clearInterval(pollTimer)
            window.removeEventListener(UNREAD_CHANGED_EVENT, onUnreadChanged)
            document.removeEventListener('visibilitychange', onVisible)
            cleanupChannel?.()
        }
    }, [fetchNotifications, userId, router])

    useEffect(() => {
        if (!isOpen) return
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsOpen(false)
            }
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [isOpen])

    const handleToggleOpen = () => {
        void triggerHaptic('light')
        const next = !isOpen
        setIsOpen(next)
        if (next) {
            void fetchNotifications()
        }
    }

    const handleItemClick = async (item: NotificationItem) => {
        void triggerHaptic('light')
        setIsOpen(false)

        if (!item.read_at) {
            setItems((prev) =>
                prev.map((n) => (n.id === item.id ? { ...n, read_at: new Date().toISOString() } : n))
            )
            setUnreadCount((prev) => {
                const next = Math.max(0, prev - 1)
                void syncAppBadge(next)
                notifyUnreadChanged(next)
                return next
            })

            try {
                await fetch('/api/notifications', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id: item.id }),
                })
            } catch {
                // Best effort
            }
        }

        if (item.url) {
            try {
                const parsed = new URL(item.url, window.location.origin)
                const isSamePath = parsed.pathname === window.location.pathname
                const isActivityNotif =
                    item.type === 'activity_added' ||
                    item.type === 'activity_updated' ||
                    item.type === 'activity_reminder'

                // Fallback for older activity notifications saved before deep-link query params existed
                if (isActivityNotif && !parsed.searchParams.get('day') && !parsed.searchParams.get('title')) {
                    const quotedTitle = item.body?.match(/"([^"]+)"/)?.[1]
                    if (quotedTitle) {
                        parsed.searchParams.set('title', quotedTitle)
                    }
                }

                if (isSamePath && (parsed.searchParams.get('day') || parsed.searchParams.get('title'))) {
                    window.dispatchEvent(
                        new CustomEvent('lfg:open-activity', {
                            detail: {
                                tripId: item.trip_id,
                                leg: parsed.searchParams.get('leg'),
                                day: parsed.searchParams.get('day'),
                                activity: parsed.searchParams.get('activity'),
                                title: parsed.searchParams.get('title'),
                                time: parsed.searchParams.get('time'),
                                tab: parsed.searchParams.get('tab'),
                            },
                        })
                    )
                    return
                }
                if (isSamePath && parsed.searchParams.get('chat') === '1') {
                    window.dispatchEvent(new CustomEvent('lfg:open-trip-chat', { detail: { tripId: item.trip_id } }))
                    return
                }

                const targetUrl = `${parsed.pathname}${parsed.search}${parsed.hash}`
                router.push(targetUrl)
                return
            } catch {
                // Fall through to standard navigation
            }
            router.push(item.url)
        }
    }

    const handleMarkAllRead = async () => {
        if (unreadCount === 0 || loading) return
        void triggerHaptic('light')
        setLoading(true)
        try {
            const res = await fetch('/api/notifications', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ markAll: true }),
            })
            if (res.ok) {
                const now = new Date().toISOString()
                setItems((prev) => prev.map((n) => ({ ...n, read_at: n.read_at || now })))
                setUnreadCount(0)
                void syncAppBadge(0)
                notifyUnreadChanged(0)
            }
        } finally {
            setLoading(false)
        }
    }

    const readCount = items.filter((n) => Boolean(n.read_at)).length

    const handleClearRead = async () => {
        if (readCount === 0 || loading) return
        void triggerHaptic('light')
        setLoading(true)
        try {
            const res = await fetch('/api/notifications', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ clearRead: true }),
            })
            if (res.ok) {
                setItems((prev) => prev.filter((n) => !n.read_at))
                void triggerHaptic('success')
            } else {
                toast.error('Failed to clear read notifications')
            }
        } catch {
            toast.error('Failed to clear read notifications')
        } finally {
            setLoading(false)
        }
    }

    const handleClearSingle = async (e: React.MouseEvent, id: string) => {
        e.stopPropagation()
        void triggerHaptic('light')
        const previous = items
        setItems((prev) => prev.filter((n) => n.id !== id))
        try {
            const res = await fetch('/api/notifications', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id }),
            })
            if (!res.ok) {
                setItems(previous)
                toast.error('Failed to clear notification')
            }
        } catch {
            setItems(previous)
            toast.error('Failed to clear notification')
        }
    }

    const renderIcon = (item: NotificationItem) => {
        if (item.type === 'feedback_comment' || item.url?.startsWith('/feedback')) {
            return (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-100 text-sky-700">
                    <MessageSquare className="h-4 w-4" />
                </div>
            )
        }
        switch (item.type) {
            case 'activity_added':
                return (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-600">
                        <CalendarPlus className="h-4 w-4" />
                    </div>
                )
            case 'activity_updated':
                return (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                        <Pencil className="h-4 w-4" />
                    </div>
                )
            case 'activity_reminder':
                return (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                        <Clock className="h-4 w-4" />
                    </div>
                )
            case 'trip_chat':
                return (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-purple-100 text-purple-700">
                        <MessageCircle className="h-4 w-4" />
                    </div>
                )
        }
    }

    return (
        <div className="relative" ref={dropdownRef}>
            <button
                type="button"
                onClick={handleToggleOpen}
                aria-label="Notifications"
                className="relative flex h-9 w-9 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100 hover:text-indigo-600 transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2"
            >
                <Bell className="h-5 w-5" />
                {unreadCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white ring-2 ring-white">
                        {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                )}
            </button>

            {isOpen && (
                <div className="fixed left-3 right-3 top-[calc(3.75rem+env(safe-area-inset-top))] sm:absolute sm:left-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-96 origin-top-right rounded-2xl bg-white shadow-2xl ring-1 ring-black/5 border border-gray-100 overflow-hidden z-50 animate-in fade-in zoom-in-95 duration-150">
                    <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-gray-100 bg-gray-50/70">
                        <h3 className="text-sm font-bold text-gray-900">Notifications</h3>
                        <div className="flex items-center gap-3">
                            {unreadCount > 0 && (
                                <button
                                    type="button"
                                    onClick={handleMarkAllRead}
                                    disabled={loading}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800 disabled:opacity-50"
                                >
                                    <CheckCheck className="h-3.5 w-3.5" />
                                    Mark all read
                                </button>
                            )}
                            {readCount > 0 && (
                                <button
                                    type="button"
                                    onClick={handleClearRead}
                                    disabled={loading}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-gray-500 hover:text-red-600 disabled:opacity-50 transition-colors"
                                >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    Clear read
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="max-h-96 overflow-y-auto divide-y divide-gray-100">
                        {items.length === 0 ? (
                            <div className="py-10 px-6 text-center">
                                <Bell className="h-8 w-8 text-gray-200 mx-auto mb-2" />
                                <p className="text-sm font-medium text-gray-600">No notifications yet</p>
                                <p className="text-xs text-gray-400 mt-1">
                                    Activity updates, trip chats, and 30-minute reminders will show up here.
                                </p>
                            </div>
                        ) : (
                            items.map((item) => (
                                <div
                                    key={item.id}
                                    className={`flex items-start transition-colors hover:bg-gray-50 ${
                                        !item.read_at ? 'bg-indigo-50/40' : 'bg-white'
                                    }`}
                                >
                                    <button
                                        type="button"
                                        onClick={() => void handleItemClick(item)}
                                        className="flex-1 min-w-0 text-left px-4 py-3 flex items-start gap-3"
                                    >
                                        {renderIcon(item)}
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center justify-between gap-2">
                                                <p className="text-xs font-bold text-gray-900 truncate">
                                                    {item.title}
                                                </p>
                                                {!item.read_at && (
                                                    <span className="h-2 w-2 shrink-0 rounded-full bg-indigo-600" />
                                                )}
                                            </div>
                                            <p className="text-xs text-gray-600 mt-0.5 line-clamp-2 leading-relaxed">
                                                {item.body}
                                            </p>
                                            <p className="text-[10px] text-gray-400 mt-1">
                                                {formatDistanceToNow(new Date(item.created_at), { addSuffix: true })}
                                            </p>
                                        </div>
                                    </button>
                                    {item.read_at && (
                                        <button
                                            type="button"
                                            onClick={(e) => void handleClearSingle(e, item.id)}
                                            aria-label="Clear notification"
                                            title="Clear notification"
                                            className="mt-2.5 mr-2 p-1.5 rounded-full text-gray-300 hover:text-gray-600 hover:bg-gray-200/70 transition-colors shrink-0"
                                        >
                                            <X className="h-3.5 w-3.5" />
                                        </button>
                                    )}
                                </div>
                            ))
                        )}
                    </div>
                </div>
            )}
        </div>
    )
}
