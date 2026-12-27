'use client'

import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { MessageCircle } from 'lucide-react'

const TripChatModal = dynamic(() => import('./TripChatModal'), { ssr: false })

interface TripChatButtonProps {
    tripId: string
    tripName: string
    currentUserId?: string
    canPost: boolean
    isAdminOrOwner: boolean
    initialMessageCount?: number
}

export default function TripChatButton({
    tripId,
    tripName,
    currentUserId,
    canPost,
    isAdminOrOwner,
    initialMessageCount = 0,
}: TripChatButtonProps) {
    const [isOpen, setIsOpen] = useState(false)
    const [messageCount, setMessageCount] = useState(initialMessageCount)

    // Auto-open chat if navigated from a trip_chat push notification or notification bell (?chat=1)
    useEffect(() => {
        if (typeof window === 'undefined') return
        const params = new URLSearchParams(window.location.search)
        if (params.get('chat') === '1') {
            setIsOpen(true)
            params.delete('chat')
            const nextQuery = params.toString()
            const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`
            window.history.replaceState({}, '', nextUrl)
        }
    }, [])

    return (
        <>
            <button
                type="button"
                onClick={() => setIsOpen(true)}
                aria-label="Open Trip Chat"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs sm:text-sm font-bold text-indigo-700 ring-1 ring-inset ring-indigo-200 hover:bg-indigo-100 active:scale-95 transition-all whitespace-nowrap"
            >
                <MessageCircle className="h-4 w-4 text-indigo-600 shrink-0" />
                <span>Chat</span>
                {messageCount > 0 && (
                    <span className="inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-indigo-600 px-1 text-[10px] font-bold text-white">
                        {messageCount > 99 ? '99+' : messageCount}
                    </span>
                )}
            </button>

            {isOpen && (
                <TripChatModal
                    isOpen={isOpen}
                    onClose={() => setIsOpen(false)}
                    tripId={tripId}
                    tripName={tripName}
                    currentUserId={currentUserId}
                    initialCanPost={canPost}
                    initialIsAdminOrOwner={isAdminOrOwner}
                    onCountChange={setMessageCount}
                />
            )}
        </>
    )
}
