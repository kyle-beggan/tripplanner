'use client'

import { useCallback, useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { MessageCircle } from 'lucide-react'
import { createClient } from '@/utils/supabase/client'
import { notifyUnreadChanged } from '@/lib/native'

const TripChatModal = dynamic(() => import('./TripChatModal'), { ssr: false })

interface TripChatButtonProps {
    tripId: string
    tripName: string
    currentUserId?: string
    canPost: boolean
    isAdminOrOwner: boolean
    initialUnreadCount?: number
}

export default function TripChatButton({
    tripId,
    tripName,
    currentUserId,
    canPost,
    isAdminOrOwner,
    initialUnreadCount = 0,
}: TripChatButtonProps) {
    const [isOpen, setIsOpen] = useState(false)
    const [unreadCount, setUnreadCount] = useState(initialUnreadCount)

    // Keep local state in sync if server re-renders with updated unread count while closed
    useEffect(() => {
        if (!isOpen) {
            setUnreadCount(initialUnreadCount)
        }
    }, [initialUnreadCount, isOpen])

    const openChat = useCallback(() => {
        setIsOpen(true)
        setUnreadCount(0)
        notifyUnreadChanged()
    }, [])

    // Auto-open chat if navigated from a trip_chat push notification or notification bell (?chat=1 or same-page event)
    useEffect(() => {
        if (typeof window === 'undefined') return
        const params = new URLSearchParams(window.location.search)
        if (params.get('chat') === '1') {
            openChat()
            params.delete('chat')
            const nextQuery = params.toString()
            const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`
            window.history.replaceState({}, '', nextUrl)
        }

        const onOpenChatEvent = (e: Event) => {
            const detail = (e as CustomEvent<{ tripId?: string }>).detail
            if (!detail?.tripId || detail.tripId === tripId) {
                openChat()
            }
        }
        window.addEventListener('lfg:open-trip-chat', onOpenChatEvent)
        return () => window.removeEventListener('lfg:open-trip-chat', onOpenChatEvent)
    }, [openChat, tripId])

    // Live unread counter while the chat modal is closed
    useEffect(() => {
        if (!currentUserId) return

        const supabase = createClient()
        const channel = supabase
            .channel(`trip-chat-unread-${tripId}`)
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'trip_messages',
                    filter: `trip_id=eq.${tripId}`,
                },
                (payload) => {
                    const incoming = payload.new as { user_id?: string } | undefined
                    if (incoming?.user_id && incoming.user_id !== currentUserId && !isOpen) {
                        setUnreadCount((prev) => prev + 1)
                    }
                }
            )
            .subscribe()

        return () => {
            void supabase.removeChannel(channel)
        }
    }, [tripId, currentUserId, isOpen])

    return (
        <>
            <button
                type="button"
                onClick={openChat}
                aria-label="Open Trip Chat"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs sm:text-sm font-bold text-indigo-700 ring-1 ring-inset ring-indigo-200 hover:bg-indigo-100 active:scale-95 transition-all whitespace-nowrap"
            >
                <MessageCircle className="h-4 w-4 text-indigo-600 shrink-0" />
                <span>Chat</span>
                {unreadCount > 0 && (
                    <span className="inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-indigo-600 px-1 text-[10px] font-bold text-white">
                        {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                )}
            </button>

            {isOpen && (
                <TripChatModal
                    isOpen={isOpen}
                    onClose={() => {
                        setIsOpen(false)
                        setUnreadCount(0)
                    }}
                    tripId={tripId}
                    tripName={tripName}
                    currentUserId={currentUserId}
                    initialCanPost={canPost}
                    initialIsAdminOrOwner={isAdminOrOwner}
                    onMessagesRead={() => {
                        setUnreadCount(0)
                        notifyUnreadChanged()
                    }}
                />
            )}
        </>
    )
}
