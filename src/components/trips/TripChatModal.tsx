'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
    X,
    Send,
    Loader2,
    MessageCircle,
    MoreHorizontal,
    Flag,
    Ban,
    Trash2,
    Lock,
    ShieldAlert,
    UserCheck,
    SmilePlus,
} from 'lucide-react'
import { format, isToday, isYesterday } from 'date-fns'
import { toast } from 'sonner'
import { createClient } from '@/utils/supabase/client'
import { triggerHaptic } from '@/lib/native'
import ConfirmationModal from '@/components/ui/ConfirmationModal'
import { useModalViewportLock } from '@/hooks/useModalViewportLock'

const QUICK_REACTIONS = ['👍', '❤️', '😂', '🔥', '😮', '🎉'] as const

interface ChatReaction {
    emoji: string
    count: number
    reactedByMe: boolean
    users: string[]
}

interface ChatSender {
    full_name: string
    first_name: string | null
    avatar_url: string | null
    username: string | null
}

interface ChatMessage {
    id: string
    trip_id: string
    user_id: string
    content: string
    created_at: string
    sender: ChatSender
    reactions?: ChatReaction[]
}

interface BlockedUser {
    id: string
    full_name: string
    avatar_url: string | null
}

interface TripChatModalProps {
    isOpen: boolean
    onClose: () => void
    tripId: string
    tripName: string
    currentUserId?: string
    initialCanPost: boolean
    initialIsAdminOrOwner: boolean
    onMessagesRead?: () => void
}

function formatDayHeading(iso: string): string {
    const dt = new Date(iso)
    if (isToday(dt)) return 'Today'
    if (isYesterday(dt)) return 'Yesterday'
    return format(dt, 'EEE, MMM d')
}

function formatMessageTime(iso: string): string {
    return format(new Date(iso), 'h:mm a')
}

export default function TripChatModal({
    isOpen,
    onClose,
    tripId,
    tripName,
    currentUserId,
    initialCanPost,
    initialIsAdminOrOwner,
    onMessagesRead,
}: TripChatModalProps) {
    const [messages, setMessages] = useState<ChatMessage[]>([])
    const [blockedUsers, setBlockedUsers] = useState<BlockedUser[]>([])
    const [canPost, setCanPost] = useState(initialCanPost)
    const [isAdminOrOwner, setIsAdminOrOwner] = useState(initialIsAdminOrOwner)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [draft, setDraft] = useState('')
    const [sending, setSending] = useState(false)
    const [openMenuId, setOpenMenuId] = useState<string | null>(null)
    const [openReactionPickerId, setOpenReactionPickerId] = useState<string | null>(null)
    const [showBlockedPanel, setShowBlockedPanel] = useState(false)
    const [messageToDelete, setMessageToDelete] = useState<ChatMessage | null>(null)
    const [deletingMessage, setDeletingMessage] = useState(false)

    const dialogRef = useRef<HTMLDivElement>(null)
    const scrollContainerRef = useRef<HTMLDivElement>(null)
    const bottomRef = useRef<HTMLDivElement>(null)
    const prevCountRef = useRef<number>(0)
    const isConfirmOpenRef = useRef<boolean>(false)

    useEffect(() => {
        isConfirmOpenRef.current = Boolean(messageToDelete)
    }, [messageToDelete])

    const viewport = useModalViewportLock(isOpen)

    // Move focus into the dialog container without scrolling the viewport, and handle Escape
    useEffect(() => {
        if (!isOpen || typeof document === 'undefined') return

        dialogRef.current?.focus({ preventScroll: true })

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !isConfirmOpenRef.current) {
                onClose()
            }
        }
        document.addEventListener('keydown', handleKeyDown)
        return () => {
            document.removeEventListener('keydown', handleKeyDown)
        }
    }, [isOpen, onClose])

    const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
        bottomRef.current?.scrollIntoView({ behavior, block: 'end' })
    }, [])

    const fetchMessages = useCallback(
        async (opts?: { silent?: boolean }) => {
            if (!opts?.silent) setLoading(true)
            try {
                const res = await fetch(`/api/trips/${tripId}/chat`, { cache: 'no-store' })
                const data = await res.json()
                if (!res.ok) {
                    throw new Error(data.error || 'Failed to load chat')
                }
                const nextMessages = (data.messages || []) as ChatMessage[]
                setMessages(nextMessages)
                setBlockedUsers((data.blockedUsers || []) as BlockedUser[])
                setCanPost(Boolean(data.canPost))
                setIsAdminOrOwner(Boolean(data.isAdminOrOwner))
                setError(null)
                onMessagesRead?.()
            } catch (err: unknown) {
                const message = err instanceof Error ? err.message : 'Unable to load chat right now'
                if (!opts?.silent) setError(message)
            } finally {
                if (!opts?.silent) setLoading(false)
            }
        },
        [tripId, onMessagesRead]
    )

    // Load messages + subscribe to live Supabase Realtime updates + fallback poll
    useEffect(() => {
        if (!isOpen) return

        prevCountRef.current = 0
        void fetchMessages()

        const supabase = createClient()
        const channel = supabase
            .channel(`trip-chat-${tripId}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'trip_messages',
                    filter: `trip_id=eq.${tripId}`,
                },
                () => {
                    void fetchMessages({ silent: true })
                }
            )
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'trip_message_reactions',
                    filter: `trip_id=eq.${tripId}`,
                },
                () => {
                    void fetchMessages({ silent: true })
                }
            )
            .subscribe()

        const pollTimer = setInterval(() => {
            if (document.visibilityState === 'visible') {
                void fetchMessages({ silent: true })
            }
        }, 8000)

        return () => {
            clearInterval(pollTimer)
            void supabase.removeChannel(channel)
        }
    }, [isOpen, tripId, fetchMessages])

    // Auto-scroll when opening or when new messages arrive
    useEffect(() => {
        if (!isOpen || loading) return
        if (messages.length > prevCountRef.current) {
            scrollToBottom(prevCountRef.current === 0 ? 'auto' : 'smooth')
        }
        prevCountRef.current = messages.length
    }, [isOpen, loading, messages.length, scrollToBottom])

    // Close per-message action menu & reaction picker on outside click
    useEffect(() => {
        if (!openMenuId && !openReactionPickerId) return
        const closeMenus = () => {
            setOpenMenuId(null)
            setOpenReactionPickerId(null)
        }
        document.addEventListener('click', closeMenus)
        return () => document.removeEventListener('click', closeMenus)
    }, [openMenuId, openReactionPickerId])

    const handleToggleReaction = async (messageId: string, emoji: string) => {
        if (!canPost) {
            toast.error('RSVP to this trip to react to messages.')
            return
        }
        setOpenReactionPickerId(null)
        void triggerHaptic('medium')

        // Optimistic update
        const previousMessages = messages
        setMessages((prev) =>
            prev.map((msg) => {
                if (msg.id !== messageId) return msg
                const existing = [...(msg.reactions || [])]
                const idx = existing.findIndex((r) => r.emoji === emoji)
                if (idx >= 0) {
                    const target = existing[idx]
                    if (target.reactedByMe) {
                        if (target.count <= 1) {
                            existing.splice(idx, 1)
                        } else {
                            existing[idx] = {
                                ...target,
                                count: target.count - 1,
                                reactedByMe: false,
                            }
                        }
                    } else {
                        existing[idx] = {
                            ...target,
                            count: target.count + 1,
                            reactedByMe: true,
                        }
                    }
                } else {
                    existing.push({ emoji, count: 1, reactedByMe: true, users: ['You'] })
                }
                return { ...msg, reactions: existing }
            })
        )

        try {
            const res = await fetch(`/api/trips/${tripId}/chat/reactions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ messageId, emoji }),
            })
            if (!res.ok) {
                const data = await res.json().catch(() => ({}))
                throw new Error(data.error || 'Failed to update reaction')
            }
        } catch (err: unknown) {
            setMessages(previousMessages)
            toast.error(err instanceof Error ? err.message : 'Failed to update reaction')
        }
    }

    const handleSend = async (e?: React.FormEvent) => {
        e?.preventDefault()
        const content = draft.trim()
        if (!content || sending || !canPost) return

        setSending(true)
        try {
            const res = await fetch(`/api/trips/${tripId}/chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ content }),
            })
            const data = await res.json()
            if (!res.ok) {
                throw new Error(data.error || 'Failed to send message')
            }

            setDraft('')
            if (data.message) {
                setMessages((prev) => {
                    if (prev.some((m) => m.id === data.message.id)) return prev
                    return [...prev, data.message as ChatMessage]
                })
            }
            void triggerHaptic('success')
            setTimeout(() => scrollToBottom('smooth'), 40)
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : 'Failed to send message'
            toast.error(message)
        } finally {
            setSending(false)
        }
    }

    const handleRequestDeleteMessage = (msg: ChatMessage) => {
        setOpenMenuId(null)
        setMessageToDelete(msg)
    }

    const handleConfirmDeleteMessage = async () => {
        if (!messageToDelete || deletingMessage) return
        const targetId = messageToDelete.id
        setDeletingMessage(true)
        try {
            const res = await fetch(`/api/trips/${tripId}/chat?messageId=${encodeURIComponent(targetId)}`, {
                method: 'DELETE',
            })
            if (!res.ok) {
                const data = await res.json().catch(() => ({}))
                throw new Error(data.error || 'Could not delete message')
            }
            setMessages((prev) => prev.filter((m) => m.id !== targetId))
            setMessageToDelete(null)
            void triggerHaptic('success')
            toast.success('Message deleted')
        } catch (err: unknown) {
            toast.error(err instanceof Error ? err.message : 'Could not delete message')
        } finally {
            setDeletingMessage(false)
        }
    }

    const handleReportMessage = async (msg: ChatMessage) => {
        setOpenMenuId(null)
        try {
            const res = await fetch('/api/chat/moderation', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'report',
                    messageId: msg.id,
                    tripId,
                    targetUserId: msg.user_id,
                    reason: 'Reported from trip chat',
                }),
            })
            if (!res.ok) {
                const data = await res.json().catch(() => ({}))
                throw new Error(data.error || 'Failed to report message')
            }
            toast.success('Message reported to admins. Thank you.')
        } catch (err: unknown) {
            toast.error(err instanceof Error ? err.message : 'Failed to report message')
        }
    }

    const handleBlockUser = async (msg: ChatMessage) => {
        setOpenMenuId(null)
        try {
            const res = await fetch('/api/chat/moderation', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'block',
                    targetUserId: msg.user_id,
                }),
            })
            if (!res.ok) {
                const data = await res.json().catch(() => ({}))
                throw new Error(data.error || 'Failed to block user')
            }
            setMessages((prev) => prev.filter((m) => m.user_id !== msg.user_id))
            setBlockedUsers((prev) =>
                prev.some((b) => b.id === msg.user_id)
                    ? prev
                    : [...prev, { id: msg.user_id, full_name: msg.sender.full_name, avatar_url: msg.sender.avatar_url }]
            )
            toast.success(`Blocked ${msg.sender.full_name}. Their messages are now hidden.`)
        } catch (err: unknown) {
            toast.error(err instanceof Error ? err.message : 'Failed to block user')
        }
    }

    const handleUnblockUser = async (userToUnblock: BlockedUser) => {
        try {
            const res = await fetch('/api/chat/moderation', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'unblock',
                    targetUserId: userToUnblock.id,
                }),
            })
            if (!res.ok) {
                const data = await res.json().catch(() => ({}))
                throw new Error(data.error || 'Failed to unblock user')
            }
            setBlockedUsers((prev) => prev.filter((b) => b.id !== userToUnblock.id))
            toast.success(`Unblocked ${userToUnblock.full_name}`)
            void fetchMessages({ silent: true })
        } catch (err: unknown) {
            toast.error(err instanceof Error ? err.message : 'Failed to unblock user')
        }
    }

    if (!isOpen || typeof document === 'undefined') return null

    let lastDayKey = ''

    return createPortal(
        <div
            style={
                viewport.isKeyboardOpen && viewport.height
                    ? { top: `${viewport.top}px`, height: `${viewport.height}px`, bottom: 'auto' }
                    : undefined
            }
            className="fixed inset-0 z-[120] flex flex-col justify-end sm:flex-row sm:items-center sm:justify-center p-0 sm:p-6 touch-none overscroll-none"
            role="dialog"
            aria-modal="true"
            aria-label={`Trip Chat for ${tripName}`}
        >
            {/* Mobile Top-Only Scrim (never sits behind the bottom sheet or composer, avoiding iOS WebKit backdrop-filter bleed) */}
            <div
                className="sm:hidden flex-1 w-full bg-gray-900/60 pb-6 -mb-6 touch-none"
                onClick={onClose}
                onTouchMove={(e) => e.preventDefault()}
            />

            {/* Desktop Full Backdrop */}
            <div
                className="hidden sm:block absolute inset-0 z-0 bg-gray-900/60 backdrop-blur-sm transition-opacity touch-none"
                onClick={onClose}
                onTouchMove={(e) => e.preventDefault()}
            />

            {/* Bottom Sheet (mobile) / Centered Dialog (desktop) */}
            <div
                ref={dialogRef}
                tabIndex={-1}
                className={`relative z-10 bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-xl ${
                    viewport.isKeyboardOpen ? 'h-[94%] max-h-[94%]' : 'h-[88%] max-h-[92%]'
                } sm:h-[640px] sm:max-h-[90vh] flex flex-col overflow-hidden ring-1 ring-black/5 overscroll-contain focus:outline-none shrink-0`}
            >
                {/* Mobile Drag Handle */}
                <div className="flex justify-center pt-2.5 pb-1 sm:hidden shrink-0">
                    <div className="h-1 w-10 rounded-full bg-gray-300" />
                </div>

                {/* Header */}
                <div className="px-4 sm:px-5 py-3 sm:py-4 border-b border-gray-100 flex items-center justify-between gap-2 bg-white shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                            <MessageCircle className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-base sm:text-lg font-bold text-gray-900 truncate">Trip Chat</h2>
                            <p className="text-xs text-gray-500 truncate">{tripName}</p>
                        </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                        {blockedUsers.length > 0 && (
                            <button
                                type="button"
                                onClick={() => setShowBlockedPanel((v) => !v)}
                                className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-200 transition-colors"
                            >
                                <ShieldAlert className="h-3.5 w-3.5 text-gray-500" />
                                <span>Blocked ({blockedUsers.length})</span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close chat"
                            className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-colors"
                        >
                            <X className="h-5 w-5" />
                        </button>
                    </div>
                </div>

                {/* Blocked Users Drawer */}
                {showBlockedPanel && blockedUsers.length > 0 && (
                    <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 space-y-2 shrink-0">
                        <p className="text-xs font-bold text-gray-700">Blocked Users</p>
                        <div className="space-y-1.5 max-h-32 overflow-y-auto">
                            {blockedUsers.map((bu) => (
                                <div key={bu.id} className="flex items-center justify-between gap-2 bg-white px-3 py-1.5 rounded-xl border border-gray-200">
                                    <span className="text-xs font-medium text-gray-800 truncate">{bu.full_name}</span>
                                    <button
                                        type="button"
                                        onClick={() => void handleUnblockUser(bu)}
                                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 transition-colors shrink-0"
                                    >
                                        <UserCheck className="h-3 w-3" />
                                        Unblock
                                    </button>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* Messages Feed */}
                <div
                    ref={scrollContainerRef}
                    className="flex-1 overflow-y-auto overscroll-contain touch-pan-y px-4 py-4 space-y-3 bg-gray-50/50"
                >
                    {loading ? (
                        <div className="flex flex-col items-center justify-center h-full text-gray-400 gap-2">
                            <Loader2 className="h-7 w-7 animate-spin text-indigo-500" />
                            <p className="text-xs font-medium">Loading chat...</p>
                        </div>
                    ) : error ? (
                        <div className="flex flex-col items-center justify-center h-full text-center px-6 gap-2">
                            <MessageCircle className="h-9 w-9 text-red-300" />
                            <p className="text-sm font-semibold text-gray-800">Unable to load chat</p>
                            <p className="text-xs text-gray-500">{error}</p>
                            <button
                                type="button"
                                onClick={() => void fetchMessages()}
                                className="mt-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
                            >
                                Try Again
                            </button>
                        </div>
                    ) : messages.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-full text-center px-6">
                            <div className="h-14 w-14 rounded-2xl bg-indigo-50 text-indigo-500 flex items-center justify-center mb-3">
                                <MessageCircle className="h-7 w-7" />
                            </div>
                            <p className="text-sm font-bold text-gray-900">Start the conversation</p>
                            <p className="text-xs text-gray-500 mt-1 max-w-xs">
                                Coordinate flights, dinner plans, or packing tips with everyone going on {tripName}.
                            </p>
                        </div>
                    ) : (
                        messages.map((msg) => {
                            const isOwn = Boolean(currentUserId && msg.user_id === currentUserId)
                            const dayKey = msg.created_at.slice(0, 10)
                            const showDayDivider = dayKey !== lastDayKey
                            lastDayKey = dayKey

                            const canDelete = isOwn || isAdminOrOwner

                            return (
                                <div key={msg.id}>
                                    {showDayDivider && (
                                        <div className="flex justify-center my-3">
                                            <span className="rounded-full bg-gray-200/80 px-3 py-0.5 text-[10px] font-bold text-gray-600 uppercase tracking-wide">
                                                {formatDayHeading(msg.created_at)}
                                            </span>
                                        </div>
                                    )}

                                    <div className={`flex items-end gap-2 ${isOwn ? 'justify-end' : 'justify-start'}`}>
                                        {/* Incoming Avatar */}
                                        {!isOwn && (
                                            <div className="h-7 w-7 shrink-0 rounded-full overflow-hidden bg-indigo-100 ring-2 ring-white mb-0.5">
                                                {msg.sender.avatar_url ? (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img
                                                        src={msg.sender.avatar_url}
                                                        alt={msg.sender.full_name}
                                                        width={28}
                                                        height={28}
                                                        className="h-7 w-7 object-cover"
                                                    />
                                                ) : (
                                                    <div className="h-full w-full flex items-center justify-center text-[11px] font-bold text-indigo-700">
                                                        {msg.sender.full_name.charAt(0).toUpperCase()}
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {/* Message Bubble + Actions */}
                                        <div className={`group relative max-w-[78%] flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}>
                                            {openReactionPickerId === msg.id && (
                                                <div
                                                    onClick={(e) => e.stopPropagation()}
                                                    className={`absolute bottom-full mb-1.5 ${
                                                        isOwn ? 'right-0' : 'left-0'
                                                    } z-30 flex items-center gap-1 rounded-full bg-white px-2 py-1 shadow-xl ring-1 ring-black/10 border border-gray-100 animate-in fade-in zoom-in-95 duration-150`}
                                                >
                                                    {QUICK_REACTIONS.map((emoji) => {
                                                        const active = msg.reactions?.some(
                                                            (r) => r.emoji === emoji && r.reactedByMe
                                                        )
                                                        return (
                                                            <button
                                                                key={emoji}
                                                                type="button"
                                                                onClick={() => void handleToggleReaction(msg.id, emoji)}
                                                                className={`flex h-8 w-8 items-center justify-center rounded-full text-lg transition-transform hover:scale-125 active:scale-95 ${
                                                                    active ? 'bg-indigo-100' : 'hover:bg-gray-100'
                                                                }`}
                                                                aria-label={`React with ${emoji}`}
                                                            >
                                                                {emoji}
                                                            </button>
                                                        )
                                                    })}
                                                </div>
                                            )}

                                            {!isOwn && (
                                                <span className="text-[11px] font-semibold text-gray-500 ml-1 mb-0.5">
                                                    {msg.sender.full_name}
                                                </span>
                                            )}

                                            <div className={`flex items-center gap-1 ${isOwn ? 'flex-row-reverse' : 'flex-row'}`}>
                                                <div
                                                    className={`rounded-2xl px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap break-words shadow-xs ${
                                                        isOwn
                                                            ? 'bg-indigo-600 text-white rounded-br-md'
                                                            : 'bg-white text-gray-900 border border-gray-200/80 rounded-bl-md'
                                                    }`}
                                                >
                                                    {msg.content}
                                                </div>

                                                {/* Reaction Picker & Message Action Triggers */}
                                                <div className="flex items-center gap-0.5 shrink-0">
                                                    {canPost && (
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation()
                                                                setOpenMenuId(null)
                                                                setOpenReactionPickerId(
                                                                    openReactionPickerId === msg.id ? null : msg.id
                                                                )
                                                            }}
                                                            aria-label="Add reaction"
                                                            className="p-1 text-gray-400 hover:text-indigo-600 rounded-full hover:bg-gray-200/60 transition-colors"
                                                        >
                                                            <SmilePlus className="h-4 w-4" />
                                                        </button>
                                                    )}

                                                    {(canDelete || !isOwn) && (
                                                        <div className="relative">
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation()
                                                                    setOpenReactionPickerId(null)
                                                                    setOpenMenuId(openMenuId === msg.id ? null : msg.id)
                                                                }}
                                                                aria-label="Message options"
                                                                className="p-1 text-gray-300 hover:text-gray-600 rounded-full hover:bg-gray-200/60 transition-colors"
                                                            >
                                                                <MoreHorizontal className="h-4 w-4" />
                                                            </button>

                                                            {openMenuId === msg.id && (
                                                                <div
                                                                    onClick={(e) => e.stopPropagation()}
                                                                    className={`absolute bottom-full mb-1 ${
                                                                        isOwn ? 'right-0' : 'left-0'
                                                                    } z-30 w-40 rounded-xl bg-white py-1 shadow-xl ring-1 ring-black/10 border border-gray-100`}
                                                                >
                                                                    {canDelete && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleRequestDeleteMessage(msg)}
                                                                            className="flex w-full items-center gap-2 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                                                                        >
                                                                            <Trash2 className="h-3.5 w-3.5" />
                                                                            Delete Message
                                                                        </button>
                                                                    )}
                                                                    {!isOwn && (
                                                                        <>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => void handleReportMessage(msg)}
                                                                                className="flex w-full items-center gap-2 px-3 py-2 text-xs font-semibold text-amber-700 hover:bg-amber-50"
                                                                            >
                                                                                <Flag className="h-3.5 w-3.5" />
                                                                                Report Message
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => void handleBlockUser(msg)}
                                                                                className="flex w-full items-center gap-2 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                                                                            >
                                                                                <Ban className="h-3.5 w-3.5" />
                                                                                Block User
                                                                            </button>
                                                                        </>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Reaction Pills */}
                                            {msg.reactions && msg.reactions.length > 0 && (
                                                <div className={`mt-1 flex flex-wrap items-center gap-1 ${isOwn ? 'justify-end' : 'justify-start'}`}>
                                                    {msg.reactions.map((reaction) => (
                                                        <button
                                                            key={reaction.emoji}
                                                            type="button"
                                                            onClick={() => void handleToggleReaction(msg.id, reaction.emoji)}
                                                            title={reaction.users.join(', ')}
                                                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold transition-all active:scale-95 border ${
                                                                reaction.reactedByMe
                                                                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200 shadow-2xs'
                                                                    : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                                                            }`}
                                                        >
                                                            <span className="text-sm leading-none">{reaction.emoji}</span>
                                                            <span className="text-[11px] tabular-nums">{reaction.count}</span>
                                                        </button>
                                                    ))}
                                                </div>
                                            )}

                                            <span className="text-[10px] text-gray-400 mt-0.5 mx-1 tabular-nums">
                                                {formatMessageTime(msg.created_at)}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            )
                        })
                    )}
                    <div ref={bottomRef} />
                </div>

                {/* Composer Footer */}
                <div
                    style={{
                        paddingBottom: viewport.isKeyboardOpen
                            ? '0.75rem'
                            : 'max(1rem, calc(0.75rem + env(safe-area-inset-bottom)))',
                    }}
                    className="relative z-10 px-3 sm:px-4 pt-2.5 sm:pt-3.5 bg-white border-t border-gray-100 shrink-0"
                >
                    {!canPost ? (
                        <div className="flex items-center justify-between gap-3 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5">
                            <p className="text-xs font-medium text-amber-900 flex items-center gap-1.5">
                                <Lock className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                                <span>RSVP to this trip to join the chat.</span>
                            </p>
                            <button
                                type="button"
                                onClick={() => {
                                    onClose()
                                    window.dispatchEvent(new CustomEvent('open-rsvp-modal'))
                                }}
                                className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
                            >
                                RSVP Now
                            </button>
                        </div>
                    ) : (
                        <form onSubmit={handleSend} className="flex items-end gap-2">
                            <textarea
                                value={draft}
                                onChange={(e) => setDraft(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !e.shiftKey) {
                                        e.preventDefault()
                                        void handleSend()
                                    }
                                }}
                                rows={1}
                                maxLength={2000}
                                placeholder="Message the trip squad..."
                                className="flex-1 min-w-0 resize-none max-h-28 rounded-2xl border border-gray-200 bg-gray-50 px-4 py-2.5 text-base sm:text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                            />
                            <button
                                type="submit"
                                disabled={sending || !draft.trim()}
                                aria-label="Send message"
                                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white shadow-sm hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed active:scale-95 transition-all"
                            >
                                {sending ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                    <Send className="h-4 w-4" />
                                )}
                            </button>
                        </form>
                    )}
                </div>
            </div>

            <ConfirmationModal
                isOpen={!!messageToDelete}
                onClose={() => {
                    if (!deletingMessage) setMessageToDelete(null)
                }}
                onConfirm={() => void handleConfirmDeleteMessage()}
                title="Delete Message"
                message={
                    messageToDelete
                        ? `Are you sure you want to delete this message? "${messageToDelete.content.length > 90 ? `${messageToDelete.content.slice(0, 87)}...` : messageToDelete.content}" This cannot be undone.`
                        : 'Are you sure you want to delete this message? This cannot be undone.'
                }
                confirmLabel="Delete Message"
                isDestructive={true}
                isLoading={deletingMessage}
            />
        </div>,
        document.body
    )
}
