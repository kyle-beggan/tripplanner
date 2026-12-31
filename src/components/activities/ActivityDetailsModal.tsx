'use client'

import { useState, useMemo, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import {
    X,
    Clock,
    MapPin,
    Users,
    Image as ImageIcon,
    Upload,
    Loader2,
    Plus,
    Trash2,
    Check,
    ExternalLink,
    DollarSign,
    MessageSquare,
    MessageCircle,
    Pencil,
    Navigation,
    Lock,
    Globe,
    User,
    Send,
    SmilePlus,
    Download,
    CheckSquare,
    ChevronLeft,
    ChevronRight,
    Share2,
    Play,
    Film
} from 'lucide-react'
import { format, isToday, isYesterday } from 'date-fns'
import { useRouter } from 'next/navigation'
import { createClient } from '@/utils/supabase/client'
import { toast } from 'sonner'
import Image from 'next/image'
import {
    addActivityComment,
    addActivityPhotos,
    deleteActivityComment,
    markActivityChatRead,
    removeActivityPhoto,
    toggleActivityCommentReaction,
    toggleActivityParticipation,
    type ActivityComment,
} from '@/app/trips/actions'
import { notifyUnreadChanged, triggerHaptic } from '@/lib/native'
import {
    compressImageFile,
    getDirectionsUrl,
    isVideoFile,
    isVideoUrl,
    MAX_VIDEO_UPLOAD_BYTES,
    savePhotosToDevice,
    shareContent,
} from '@/lib/mobile-utils'
import ConfirmationModal from '@/components/ui/ConfirmationModal'
import { useModalViewportLock } from '@/hooks/useModalViewportLock'

const QUICK_REACTIONS = ['👍', '❤️', '😂', '🔥', '😮', '🎉'] as const

interface Participant {
    user_id: string
    profile: {
        full_name: string
        avatar_url: string | null
        first_name: string
        last_name: string
        username?: string
    }
}

export type ActivityDetailsTab = 'details' | 'chat' | 'photos' | 'who'

interface ActivityDetailsModalProps {
    isOpen: boolean
    onClose: () => void
    tripId: string
    legIndex: number
    date: string
    activityIndex: number
    activity: {
        time: string
        description: string
        location_name?: string
        estimated_cost?: number
        venmo_link?: string
        url?: string
        participants?: string[]
        photos?: string[]
        creator_id?: string
        creator_name?: string
        comments?: ActivityComment[]
        comment_read_at?: Record<string, string>
    }
    participants: Participant[]
    userId?: string
    isUserGoing: boolean
    isAdminOrOwner: boolean
    initialTab?: ActivityDetailsTab
    onChatRead?: (readAtIso: string) => void
    onEdit?: () => void
}

function formatCommentTimestamp(iso: string): string {
    try {
        const dt = new Date(iso)
        if (isToday(dt)) return format(dt, 'h:mm a')
        if (isYesterday(dt)) return `Yesterday • ${format(dt, 'h:mm a')}`
        return format(dt, 'MMM d • h:mm a')
    } catch {
        return ''
    }
}

export default function ActivityDetailsModal({
    isOpen,
    onClose,
    tripId,
    legIndex,
    date,
    activityIndex,
    activity,
    participants,
    userId,
    isUserGoing,
    isAdminOrOwner,
    initialTab = 'details',
    onChatRead,
    onEdit
}: ActivityDetailsModalProps) {
    const router = useRouter()
    const [activeTab, setActiveTab] = useState<ActivityDetailsTab>(initialTab)
    const [uploading, setUploading] = useState(false)
    const [joining, setJoining] = useState(false)
    const [comments, setComments] = useState<ActivityComment[]>(activity.comments || [])
    const [draft, setDraft] = useState('')
    const [sendingComment, setSendingComment] = useState(false)
    const [commentToDelete, setCommentToDelete] = useState<ActivityComment | null>(null)
    const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null)
    const [openReactionPickerId, setOpenReactionPickerId] = useState<string | null>(null)
    const [photoSelectMode, setPhotoSelectMode] = useState(false)
    const [selectedPhotoUrls, setSelectedPhotoUrls] = useState<Set<string>>(new Set())
    const [savingPhotos, setSavingPhotos] = useState(false)
    const [photoLightboxIdx, setPhotoLightboxIdx] = useState<number | null>(null)
    const fileInputRef = useRef<HTMLInputElement>(null)
    const chatBottomRef = useRef<HTMLDivElement>(null)
    const photoTouchStartX = useRef<number | null>(null)
    const isConfirmOpenRef = useRef<boolean>(false)
    const isLightboxOpenRef = useRef<boolean>(false)
    const lastMarkedSignatureRef = useRef<string>('')

    useEffect(() => {
        isConfirmOpenRef.current = Boolean(commentToDelete)
    }, [commentToDelete])

    useEffect(() => {
        isLightboxOpenRef.current = photoLightboxIdx !== null
    }, [photoLightboxIdx])

    useEffect(() => {
        setComments(activity.comments || [])
    }, [activity.comments])

    useEffect(() => {
        if (isOpen) {
            setActiveTab(initialTab || 'details')
            setPhotoSelectMode(false)
            setSelectedPhotoUrls(new Set())
            setPhotoLightboxIdx(null)
        }
    }, [isOpen, initialTab, date, activityIndex])

    const viewport = useModalViewportLock(isOpen)

    useEffect(() => {
        if (!isOpen || typeof document === 'undefined') return

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (isLightboxOpenRef.current) {
                    setPhotoLightboxIdx(null)
                    return
                }
                if (!isConfirmOpenRef.current) {
                    onClose()
                }
            }
        }
        const handleWindowClick = () => {
            setOpenReactionPickerId(null)
        }
        document.addEventListener('keydown', handleKeyDown)
        window.addEventListener('click', handleWindowClick)
        return () => {
            document.removeEventListener('keydown', handleKeyDown)
            window.removeEventListener('click', handleWindowClick)
        }
    }, [isOpen, onClose])

    useEffect(() => {
        if (isOpen && activeTab === 'chat' && comments.length > 0) {
            const timer = setTimeout(() => {
                chatBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
            }, 60)

            // Mark activity chat as read immediately in UI + persist on server
            if (userId) {
                let latestMs = Date.now()
                for (const c of comments) {
                    const ts = Date.parse(c.created_at)
                    if (!Number.isNaN(ts) && ts > latestMs) latestMs = ts
                }
                const signature = `${tripId}:${legIndex}:${date}:${activityIndex}:${comments.length}:${latestMs}`
                if (lastMarkedSignatureRef.current !== signature) {
                    lastMarkedSignatureRef.current = signature
                    const readAtIso = new Date(latestMs).toISOString()
                    onChatRead?.(readAtIso)
                    void markActivityChatRead(tripId, legIndex, date, activityIndex).then(() => {
                        notifyUnreadChanged()
                    })
                }
            }

            return () => clearTimeout(timer)
        }
    }, [isOpen, activeTab, comments, userId, tripId, legIndex, date, activityIndex, onChatRead])

    const participantById = useMemo(() => {
        const map = new Map<string, Participant>()
        for (const p of participants) {
            map.set(p.user_id, p)
        }
        return map
    }, [participants])

    const joinedParticipants = useMemo(() => {
        if (!isOpen || !activity.participants || activity.participants.length === 0) return []
        const participantIds = new Set(activity.participants)
        return participants.filter(p => participantIds.has(p.user_id))
    }, [isOpen, participants, activity.participants])

    const creatorProfile = useMemo(() => {
        if (!activity.creator_id) return null
        return participantById.get(activity.creator_id)?.profile || null
    }, [participantById, activity.creator_id])

    const addedByName =
        creatorProfile?.full_name ||
        creatorProfile?.first_name ||
        creatorProfile?.username ||
        activity.creator_name ||
        null

    const photos = activity.photos || []

    if (!isOpen || typeof document === 'undefined') return null

    const isParticipating = Boolean(userId && activity.participants?.includes(userId))
    const canComment = Boolean(userId && (isUserGoing || isAdminOrOwner || isParticipating))
    const canEdit = Boolean(onEdit && (isAdminOrOwner || (userId && activity.creator_id === userId)))
    const registeredNotifyCount = (activity.participants || []).filter((uid) => uid && uid !== userId).length

    const handlePhotoUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
        try {
            const files = event.target.files
            if (!files || files.length === 0) return

            const fileList = Array.from(files)
            const oversizedVideo = fileList.find(
                (f) => isVideoFile(f) && f.size > MAX_VIDEO_UPLOAD_BYTES
            )
            if (oversizedVideo) {
                toast.error(
                    `"${oversizedVideo.name}" is over 100 MB. Please trim or compress long videos before uploading.`
                )
                return
            }

            setUploading(true)
            const supabase = createClient()

            let photoCount = 0
            let videoCount = 0

            // Compress large mobile photos client-side; upload videos directly, then persist in a single DB update
            const uploadedUrls = await Promise.all(
                fileList.map(async (rawFile) => {
                    const isVid = isVideoFile(rawFile)
                    if (isVid) videoCount++
                    else photoCount++

                    const file = isVid ? rawFile : await compressImageFile(rawFile)
                    const fallbackExt = isVid ? 'mp4' : 'jpg'
                    const fileExt = (file.name.split('.').pop() || fallbackExt).toLowerCase()
                    const filePath = `${tripId}/${date}/${activityIndex}-${crypto.randomUUID()}.${fileExt}`

                    const contentType =
                        file.type ||
                        (isVid
                            ? fileExt === 'mov'
                                ? 'video/quicktime'
                                : fileExt === 'webm'
                                  ? 'video/webm'
                                  : 'video/mp4'
                            : 'image/jpeg')

                    const { error: uploadError } = await supabase.storage
                        .from('activity-photos')
                        .upload(filePath, file, { contentType })

                    if (uploadError) throw uploadError

                    const { data } = supabase.storage.from('activity-photos').getPublicUrl(filePath)
                    return data?.publicUrl || null
                })
            )

            const validUrls = uploadedUrls.filter((url): url is string => Boolean(url))
            if (validUrls.length > 0) {
                const res = await addActivityPhotos(tripId, legIndex, date, activityIndex, validUrls)
                if (!res.success) {
                    throw new Error(res.message || 'Failed to save uploaded media')
                }
            }

            void triggerHaptic('success')
            const parts: string[] = []
            if (photoCount > 0) parts.push(`${photoCount} photo${photoCount > 1 ? 's' : ''}`)
            if (videoCount > 0) parts.push(`${videoCount} video${videoCount > 1 ? 's' : ''}`)
            toast.success(`Successfully uploaded ${parts.join(' and ') || 'media'}`)
        } catch (error: any) {
            console.error('Upload error:', error)
            const msg = String(error?.message || '')
            if (msg.toLowerCase().includes('mime type') && msg.toLowerCase().includes('not supported')) {
                toast.error(
                    'Video MIME type is blocked by your Supabase storage bucket. Allow video/* in Supabase Storage → activity-photos settings.'
                )
            } else {
                toast.error(msg || 'Failed to upload media')
            }
        } finally {
            setUploading(false)
            if (fileInputRef.current) fileInputRef.current.value = ''
        }
    }

    const handleRemovePhoto = async (photoUrl: string) => {
        try {
            await removeActivityPhoto(tripId, legIndex, date, activityIndex, photoUrl)
            toast.success('Photo removed')
        } catch {
            toast.error('Failed to remove photo')
        }
    }

    const handleSavePhotos = async (urls: string[]) => {
        if (savingPhotos || urls.length === 0) return
        void triggerHaptic('light')
        setSavingPhotos(true)
        try {
            const result = await savePhotosToDevice(
                urls.map((url) => ({ url, label: activity.description }))
            )
            if (result.status === 'downloaded') {
                void triggerHaptic('success')
                toast.success(
                    result.count === 1
                        ? 'Photo saved to your device!'
                        : `${result.count} photos saved to your device!`
                )
                if (photoSelectMode) {
                    setPhotoSelectMode(false)
                    setSelectedPhotoUrls(new Set())
                }
            } else if (result.status === 'shared') {
                void triggerHaptic('success')
                if (photoSelectMode) {
                    setPhotoSelectMode(false)
                    setSelectedPhotoUrls(new Set())
                }
            } else if (result.status === 'error') {
                toast.error('Unable to save photo right now. Please try again.')
            }
        } finally {
            setSavingPhotos(false)
        }
    }

    const toggleSelectPhotoUrl = (url: string) => {
        void triggerHaptic('light')
        setSelectedPhotoUrls((prev) => {
            const next = new Set(prev)
            if (next.has(url)) next.delete(url)
            else next.add(url)
            return next
        })
    }

    const handleToggleSelectAllPhotos = () => {
        void triggerHaptic('light')
        const allSelected = photos.length > 0 && photos.every((u) => selectedPhotoUrls.has(u))
        if (allSelected) {
            setSelectedPhotoUrls(new Set())
        } else {
            setSelectedPhotoUrls(new Set(photos))
        }
    }

    const handleToggleParticipation = async () => {
        if (!userId) {
            toast.error('You must be logged in to join activities')
            return
        }

        void triggerHaptic('light')
        setJoining(true)
        try {
            const result = await toggleActivityParticipation(tripId, legIndex, date, activityIndex)
            if (result.success) {
                void triggerHaptic('success')
                toast.success(isParticipating ? 'Left activity' : 'Joined activity')
            } else {
                toast.error(result.message || 'Failed to update participation')
            }
        } catch {
            toast.error('An error occurred')
        } finally {
            setJoining(false)
        }
    }

    const handleSendComment = async (e?: React.FormEvent) => {
        e?.preventDefault()
        const trimmed = draft.trim()
        if (!trimmed || sendingComment) return

        void triggerHaptic('light')
        setSendingComment(true)
        try {
            const res = await addActivityComment(tripId, legIndex, date, activityIndex, trimmed)
            if (!res.success) {
                toast.error(res.message || 'Failed to post comment')
                return
            }

            if (res.comment) {
                setComments((prev) => [...prev, res.comment!])
            }
            setDraft('')
            void triggerHaptic('success')
            router.refresh()
        } catch {
            toast.error('Failed to post comment')
        } finally {
            setSendingComment(false)
        }
    }

    const handleConfirmDeleteComment = async () => {
        if (!commentToDelete || deletingCommentId) return
        const commentId = commentToDelete.id
        void triggerHaptic('light')
        setDeletingCommentId(commentId)
        try {
            const res = await deleteActivityComment(tripId, legIndex, date, activityIndex, commentId)
            if (!res.success) {
                toast.error(res.message || 'Failed to delete comment')
                return
            }
            setComments((prev) => prev.filter((c) => c.id !== commentId))
            setCommentToDelete(null)
            void triggerHaptic('success')
            toast.success('Comment deleted')
            router.refresh()
        } catch {
            toast.error('Failed to delete comment')
        } finally {
            setDeletingCommentId(null)
        }
    }

    const handleToggleReaction = async (commentId: string, emoji: string) => {
        if (!userId || !canComment) return
        setOpenReactionPickerId(null)
        void triggerHaptic('light')

        const previousComments = comments

        setComments((prev) =>
            prev.map((c) => {
                if (c.id !== commentId) return c
                const nextReactions: Record<string, string[]> = { ...(c.reactions || {}) }
                const users = Array.isArray(nextReactions[emoji]) ? [...nextReactions[emoji]] : []
                const idx = users.indexOf(userId)
                if (idx >= 0) {
                    users.splice(idx, 1)
                } else {
                    users.push(userId)
                }
                if (users.length > 0) {
                    nextReactions[emoji] = users
                } else {
                    delete nextReactions[emoji]
                }
                return { ...c, reactions: nextReactions }
            })
        )

        try {
            const res = await toggleActivityCommentReaction(
                tripId,
                legIndex,
                date,
                activityIndex,
                commentId,
                emoji
            )
            if (!res.success) {
                setComments(previousComments)
                toast.error(res.message || 'Failed to update reaction')
                return
            }
            if (res.reactions) {
                setComments((prev) =>
                    prev.map((c) => (c.id === commentId ? { ...c, reactions: res.reactions } : c))
                )
            }
            router.refresh()
        } catch {
            setComments(previousComments)
            toast.error('Failed to update reaction')
        }
    }

    const formatTime = (timeStr: string) => {
        const [h, m] = timeStr.split(':')
        const hour = parseInt(h)
        const ampm = hour >= 12 ? 'PM' : 'AM'
        const displayHour = hour > 12 ? hour - 12 : (hour === 0 ? 12 : hour)
        return `${displayHour}:${m || '00'} ${ampm}`
    }

    const formatDateLabel = (dateStr: string) => {
        const part = dateStr.split('T')[0]
        const [year, month, day] = part.split('-').map(Number)
        if (!year || !month || !day) return part
        return new Date(year, month - 1, day).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
        })
    }

    return createPortal(
        <div
            role="dialog"
            aria-modal="true"
            aria-label={activity.description}
            style={
                viewport.isKeyboardOpen && viewport.height
                    ? { top: `${viewport.top}px`, height: `${viewport.height}px`, bottom: 'auto' }
                    : undefined
            }
            className="fixed inset-0 z-[120] flex flex-col justify-end sm:flex-row sm:items-center sm:justify-center p-0 sm:p-6"
        >
            {/* Mobile Top-Only Scrim (never sits behind the bottom sheet or composer, avoiding iOS WebKit backdrop-filter bleed) */}
            <div
                className="sm:hidden flex-1 w-full bg-gray-900/60 pb-6 -mb-6"
                onClick={onClose}
            />

            {/* Desktop Full Backdrop */}
            <div
                className="hidden sm:block absolute inset-0 z-0 bg-gray-900/60 backdrop-blur-sm transition-opacity"
                onClick={onClose}
            />

            {/* Modal / Mobile Bottom Sheet */}
            <div
                className={`relative z-10 bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-2xl ${
                    viewport.isKeyboardOpen ? 'h-[94%] max-h-[94%]' : 'h-[88%] max-h-[92%]'
                } sm:h-[640px] sm:max-h-[90vh] flex flex-col overflow-hidden ring-1 ring-black/5 overscroll-contain shrink-0`}
            >
                {/* Mobile Drag Handle */}
                <div className="flex justify-center pt-2.5 pb-1 sm:hidden shrink-0">
                    <div className="h-1 w-10 rounded-full bg-gray-300" />
                </div>

                {/* Header */}
                <div className="px-4 sm:px-6 py-3 sm:py-4 border-b border-gray-100 flex items-center justify-between bg-white sticky top-0 z-10 shrink-0">
                    <div className="min-w-0 pr-2">
                        <h2 className="text-lg sm:text-xl font-bold text-gray-900 line-clamp-1">{activity.description}</h2>
                        <p className="text-xs text-gray-500 mt-0.5 flex items-center gap-1">
                            <Clock className="w-3 h-3 shrink-0" /> {formatTime(activity.time)} • {formatDateLabel(date)}
                        </p>
                    </div>
                    <button
                        onClick={onClose}
                        aria-label="Close"
                        className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-colors shrink-0"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                {/* RSVP Notice for Non-RSVP'd Viewers */}
                {userId && !isUserGoing && (
                    <div className="px-4 sm:px-6 py-2.5 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-3 shrink-0">
                        <p className="text-xs font-medium text-amber-900 flex items-center gap-1.5">
                            <Lock className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                            <span>View-only preview — RSVP to this trip first to register or ask questions.</span>
                        </p>
                        <button
                            type="button"
                            onClick={() => {
                                void triggerHaptic('light')
                                onClose()
                                window.dispatchEvent(new CustomEvent('open-rsvp-modal'))
                            }}
                            className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 transition-colors"
                        >
                            RSVP Now
                        </button>
                    </div>
                )}

                {/* Tabs */}
                <div className="px-4 sm:px-6 py-3 shrink-0">
                    <div role="tablist" aria-label="Activity details sections" className="grid grid-cols-4 p-1 bg-gray-100 rounded-xl gap-0.5">
                        <button
                            role="tab"
                            aria-selected={activeTab === 'details'}
                            onClick={() => setActiveTab('details')}
                            className={`min-h-[38px] py-2 px-1.5 text-[11px] sm:text-sm font-semibold transition-all rounded-lg flex items-center justify-center gap-1 whitespace-nowrap ${activeTab === 'details'
                                ? 'bg-white text-indigo-600 shadow-sm'
                                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-200/50'
                                }`}
                        >
                            Details
                        </button>
                        <button
                            role="tab"
                            aria-selected={activeTab === 'chat'}
                            onClick={() => setActiveTab('chat')}
                            className={`min-h-[38px] py-2 px-1.5 text-[11px] sm:text-sm font-semibold transition-all rounded-lg flex items-center justify-center gap-1 whitespace-nowrap ${activeTab === 'chat'
                                ? 'bg-white text-indigo-600 shadow-sm'
                                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-200/50'
                                }`}
                        >
                            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>Q&amp;A{comments.length > 0 ? ` (${comments.length})` : ''}</span>
                        </button>
                        <button
                            role="tab"
                            aria-selected={activeTab === 'photos'}
                            onClick={() => setActiveTab('photos')}
                            className={`min-h-[38px] py-2 px-1.5 text-[11px] sm:text-sm font-semibold transition-all rounded-lg flex items-center justify-center gap-1 whitespace-nowrap ${activeTab === 'photos'
                                ? 'bg-white text-indigo-600 shadow-sm'
                                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-200/50'
                                }`}
                        >
                            <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                            <span>Photos{photos.length > 0 ? ` (${photos.length})` : ''}</span>
                        </button>
                        <button
                            role="tab"
                            aria-selected={activeTab === 'who'}
                            onClick={() => setActiveTab('who')}
                            className={`min-h-[38px] py-2 px-1.5 text-[11px] sm:text-sm font-semibold transition-all rounded-lg flex items-center justify-center gap-1 whitespace-nowrap ${activeTab === 'who'
                                ? 'bg-white text-indigo-600 shadow-sm'
                                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-200/50'
                                }`}
                        >
                            <Users className="w-3.5 h-3.5 shrink-0" />
                            <span className="sm:hidden">Squad{joinedParticipants.length > 0 ? ` (${joinedParticipants.length})` : ''}</span>
                            <span className="hidden sm:inline">Going ({joinedParticipants.length})</span>
                        </button>
                    </div>
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6 pb-6 pt-1 scroll-smooth">
                    {activeTab === 'details' && (
                        <div className="space-y-5 animate-in slide-in-from-bottom-2 duration-300">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="p-4 bg-indigo-50 rounded-xl border border-indigo-100 flex flex-col justify-between h-full">
                                    <div>
                                        <div className="flex items-center gap-2 text-indigo-700 font-semibold text-sm mb-1">
                                            <MapPin className="w-4 h-4" /> Location
                                        </div>
                                        <p className="text-gray-900 text-sm font-medium">
                                            {activity.location_name || "No location details provided"}
                                        </p>
                                    </div>
                                    {activity.location_name && (
                                        <div className="flex flex-wrap items-center gap-3 mt-2">
                                            <a
                                                href={getDirectionsUrl({ address: activity.location_name })}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                onClick={() => void triggerHaptic('light')}
                                                className="inline-flex items-center gap-1 text-xs text-indigo-700 bg-white hover:bg-indigo-100 border border-indigo-200 px-2.5 py-1 rounded-md font-bold transition-colors"
                                            >
                                                <Navigation className="w-3 h-3" /> Directions
                                            </a>
                                            <a
                                                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(activity.location_name)}`}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-800 font-bold"
                                            >
                                                View on Maps <ExternalLink className="w-3 h-3" />
                                            </a>
                                        </div>
                                    )}
                                </div>

                                <div className="p-4 bg-green-50 rounded-xl border border-green-100 flex flex-col justify-between h-full">
                                    <div>
                                        <div className="flex items-center gap-2 text-green-700 font-semibold text-sm mb-1">
                                            <DollarSign className="w-4 h-4" /> Estimated Cost
                                        </div>
                                        <p className="text-gray-900 text-sm font-bold text-lg">
                                            {activity.estimated_cost && activity.estimated_cost > 0
                                                ? `$${activity.estimated_cost.toFixed(2)}`
                                                : "It's free!"}
                                        </p>
                                    </div>
                                    {activity.venmo_link && (
                                        <a
                                            href={activity.venmo_link}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 text-xs text-green-600 hover:text-green-800 font-bold mt-2"
                                        >
                                            Pay via Venmo <ExternalLink className="w-3 h-3" />
                                        </a>
                                    )}
                                </div>
                            </div>

                            {activity.url && (
                                <div className="p-4 bg-blue-50 rounded-xl border border-blue-100 flex items-center justify-between gap-3">
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2 text-blue-700 font-semibold text-sm mb-0.5">
                                            <Globe className="w-4 h-4 shrink-0" /> Website / Link
                                        </div>
                                        <p className="text-xs text-blue-900/80 truncate">{activity.url}</p>
                                    </div>
                                    <a
                                        href={activity.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={() => void triggerHaptic('light')}
                                        className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700 transition-colors"
                                    >
                                        Open Link <ExternalLink className="w-3.5 h-3.5" />
                                    </a>
                                </div>
                            )}

                            {addedByName && (
                                <div className="flex items-center gap-3 px-4 py-3 bg-gray-50 rounded-xl border border-gray-100">
                                    {creatorProfile?.avatar_url ? (
                                        <div className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full ring-2 ring-white">
                                            <Image
                                                src={creatorProfile.avatar_url}
                                                alt={addedByName}
                                                fill
                                                sizes="32px"
                                                className="object-cover"
                                            />
                                        </div>
                                    ) : (
                                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-600 font-bold text-xs ring-2 ring-white">
                                            <User className="h-4 w-4" />
                                        </div>
                                    )}
                                    <div className="min-w-0">
                                        <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                                            Added by
                                        </p>
                                        <p className="text-sm font-bold text-gray-900 truncate">
                                            {addedByName}
                                        </p>
                                    </div>
                                </div>
                            )}

                            {/* Quick entry point to Activity Q&A / Chat */}
                            <button
                                type="button"
                                onClick={() => setActiveTab('chat')}
                                className="w-full flex items-center justify-between gap-3 px-4 py-3 bg-purple-50/70 hover:bg-purple-50 rounded-xl border border-purple-100 transition-colors text-left"
                            >
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-purple-100 text-purple-700">
                                        <MessageCircle className="h-4 w-4" />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-sm font-bold text-gray-900">
                                            Questions &amp; Activity Chat
                                        </p>
                                        <p className="text-xs text-gray-600 truncate">
                                            {comments.length > 0
                                                ? `${comments.length} comment${comments.length === 1 ? '' : 's'} — tap to view or reply`
                                                : 'Ask a question — notifies everyone registered'}
                                        </p>
                                    </div>
                                </div>
                                <span className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-purple-700 border border-purple-200 shadow-xs">
                                    {comments.length > 0 ? 'Open Chat' : 'Ask'}
                                </span>
                            </button>

                            <div className="bg-gray-50 rounded-xl p-4 border border-gray-100 flex flex-col sm:flex-row items-center justify-between gap-4">
                                <div>
                                    <h3 className="text-sm font-bold text-gray-900 mb-1 uppercase tracking-tight">Participation</h3>
                                    <p className="text-sm text-gray-600 leading-relaxed">
                                        {isParticipating
                                            ? "You're scheduled for this activity!"
                                            : !isUserGoing
                                                ? 'You must RSVP "I\'m in" for this trip before joining activities.'
                                                : "Join this activity to coordinate with others."}
                                    </p>
                                </div>
                                {userId && (isUserGoing || isParticipating) && (isAdminOrOwner || activity.creator_id === userId) && (
                                    <button
                                        onClick={async (e) => {
                                            e.stopPropagation()
                                            void triggerHaptic('light')
                                            const url = typeof window !== 'undefined'
                                                ? `${window.location.origin}/trips/${tripId}`
                                                : `https://lfgplaces.com/trips/${tripId}`
                                            const where = activity.location_name ? ` at ${activity.location_name}` : ''
                                            const res = await shareContent({
                                                title: activity.description,
                                                text: `Join us for ${activity.description}${where} (${formatTime(activity.time)})!`,
                                                url,
                                            })
                                            if (res === 'copied') {
                                                void triggerHaptic('success')
                                                toast.success('Activity invite link copied!')
                                            } else if (res === 'shared') {
                                                void triggerHaptic('success')
                                            }
                                        }}
                                        className="w-full sm:w-auto px-6 py-2.5 rounded-xl font-bold text-[11px] sm:text-sm transition-all shadow-sm flex items-center justify-center gap-2 bg-green-50 text-green-700 border border-green-200 hover:bg-green-100"
                                        title="Share activity invite"
                                    >
                                        <MessageSquare className="w-4 h-4" />
                                        Share Invite
                                    </button>
                                )}
                                {!isParticipating && !isUserGoing ? (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            void triggerHaptic('light')
                                            onClose()
                                            window.dispatchEvent(new CustomEvent('open-rsvp-modal'))
                                        }}
                                        className="w-full sm:w-auto px-6 py-2.5 rounded-xl font-bold text-[11px] sm:text-sm transition-all shadow-sm flex items-center justify-center gap-2 bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100"
                                    >
                                        <Lock className="w-4 h-4" />
                                        RSVP to Join
                                    </button>
                                ) : (
                                    <button
                                        onClick={handleToggleParticipation}
                                        disabled={joining || !userId}
                                        className={`w-full sm:w-auto px-6 py-2.5 rounded-xl font-bold text-[11px] sm:text-sm transition-all shadow-sm flex items-center justify-center gap-2 ${isParticipating
                                            ? 'bg-green-100 text-green-700 border border-green-200 hover:bg-red-50 hover:text-red-600 hover:border-red-100'
                                            : 'bg-indigo-600 text-white hover:bg-indigo-700'
                                            }`}
                                    >
                                        {joining ? (
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                        ) : isParticipating ? (
                                            <>
                                                <Check className="w-4 h-4" />
                                                Going
                                            </>
                                        ) : (
                                            <>
                                                <Plus className="w-4 h-4" />
                                                Join Activity
                                            </>
                                        )}
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {activeTab === 'chat' && (
                        <div className="space-y-3 animate-in slide-in-from-bottom-2 duration-300">
                            {comments.length === 0 ? (
                                <div className="flex flex-col items-center justify-center py-14 px-4 text-center bg-gray-50 rounded-2xl border-2 border-dashed border-gray-200">
                                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-purple-100 text-purple-600 mb-3">
                                        <MessageCircle className="w-6 h-6" />
                                    </div>
                                    <p className="text-gray-900 font-bold">No questions or comments yet</p>
                                    <p className="text-xs sm:text-sm text-gray-500 mt-1 max-w-xs">
                                        Have a question about timing, attire, tickets, or meeting up? Ask below — everyone registered for this activity will get a notification.
                                    </p>
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    {comments.map((comment) => {
                                        const liveParticipant = participantById.get(comment.user_id)
                                        const displayName =
                                            liveParticipant?.profile?.full_name ||
                                            liveParticipant?.profile?.first_name ||
                                            comment.author_name ||
                                            'Traveler'
                                        const avatarUrl =
                                            liveParticipant?.profile?.avatar_url ||
                                            comment.author_avatar ||
                                            null
                                        const isMine = userId === comment.user_id
                                        const canDelete = isMine || isAdminOrOwner
                                        const commenterIsGoing = Boolean(
                                            activity.participants?.includes(comment.user_id)
                                        )

                                        return (
                                            <div
                                                key={comment.id}
                                                className={`group flex items-start gap-2.5 ${isMine ? 'flex-row-reverse' : ''}`}
                                            >
                                                {avatarUrl ? (
                                                    <div className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full ring-2 ring-gray-100 mt-0.5">
                                                        <Image
                                                            src={avatarUrl}
                                                            alt={displayName}
                                                            fill
                                                            sizes="32px"
                                                            className="object-cover"
                                                        />
                                                    </div>
                                                ) : (
                                                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-700 font-bold text-xs ring-2 ring-gray-100 mt-0.5">
                                                        {displayName.charAt(0).toUpperCase()}
                                                    </div>
                                                )}

                                                <div className={`relative min-w-0 max-w-[82%] flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                                                    {openReactionPickerId === comment.id && (
                                                        <div
                                                            onClick={(e) => e.stopPropagation()}
                                                            className={`absolute bottom-full mb-1.5 ${
                                                                isMine ? 'right-0' : 'left-0'
                                                            } z-30 flex items-center gap-1 rounded-full bg-white px-2 py-1 shadow-xl ring-1 ring-black/10 border border-gray-100 animate-in fade-in zoom-in-95 duration-150`}
                                                        >
                                                            {QUICK_REACTIONS.map((emoji) => {
                                                                const active = Boolean(
                                                                    userId && comment.reactions?.[emoji]?.includes(userId)
                                                                )
                                                                return (
                                                                    <button
                                                                        key={emoji}
                                                                        type="button"
                                                                        onClick={() => void handleToggleReaction(comment.id, emoji)}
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

                                                    <div className={`flex items-center gap-1.5 mb-1 px-0.5 ${isMine ? 'flex-row-reverse' : ''}`}>
                                                        <span className="text-xs font-bold text-gray-800 truncate">
                                                            {isMine ? 'You' : displayName}
                                                        </span>
                                                        {commenterIsGoing && (
                                                            <span className="rounded-full bg-green-100 px-1.5 py-0.2 text-[9px] font-bold text-green-700">
                                                                Going
                                                            </span>
                                                        )}
                                                        <span className="text-[10px] text-gray-400 whitespace-nowrap">
                                                            {formatCommentTimestamp(comment.created_at)}
                                                        </span>
                                                    </div>

                                                    <div className={`flex items-center gap-1 ${isMine ? 'flex-row-reverse' : 'flex-row'}`}>
                                                        <div
                                                            className={`rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words shadow-xs ${
                                                                isMine
                                                                    ? 'bg-indigo-600 text-white rounded-tr-sm'
                                                                    : 'bg-gray-100 text-gray-900 rounded-tl-sm'
                                                            }`}
                                                        >
                                                            {comment.content}
                                                        </div>

                                                        <div className="flex items-center gap-0.5 shrink-0">
                                                            {canComment && (
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation()
                                                                        setOpenReactionPickerId(
                                                                            openReactionPickerId === comment.id ? null : comment.id
                                                                        )
                                                                    }}
                                                                    aria-label="Add reaction"
                                                                    title="Add reaction"
                                                                    className="p-1 text-gray-400 hover:text-indigo-600 rounded-full hover:bg-gray-200/60 transition-colors"
                                                                >
                                                                    <SmilePlus className="w-4 h-4" />
                                                                </button>
                                                            )}

                                                            {canDelete && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setCommentToDelete(comment)}
                                                                    disabled={deletingCommentId === comment.id}
                                                                    aria-label="Delete comment"
                                                                    title="Delete comment"
                                                                    className="p-1 text-gray-300 hover:text-red-500 rounded-full transition-colors sm:opacity-0 sm:group-hover:opacity-100"
                                                                >
                                                                    {deletingCommentId === comment.id ? (
                                                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                                    ) : (
                                                                        <Trash2 className="w-3.5 h-3.5" />
                                                                    )}
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {comment.reactions && Object.keys(comment.reactions).length > 0 && (
                                                        <div className={`mt-1 flex flex-wrap items-center gap-1 ${isMine ? 'justify-end' : 'justify-start'}`}>
                                                            {Object.entries(comment.reactions)
                                                                .filter(([, uids]) => Array.isArray(uids) && uids.length > 0)
                                                                .map(([emoji, uids]) => {
                                                                    const reactedByMe = Boolean(userId && uids.includes(userId))
                                                                    const reactorNames = uids
                                                                        .map((uid) => {
                                                                            const p = participantById.get(uid)
                                                                            return (
                                                                                p?.profile?.full_name ||
                                                                                p?.profile?.first_name ||
                                                                                p?.profile?.username ||
                                                                                'Someone'
                                                                            )
                                                                        })
                                                                        .join(', ')
                                                                    return (
                                                                        <button
                                                                            key={emoji}
                                                                            type="button"
                                                                            onClick={() => void handleToggleReaction(comment.id, emoji)}
                                                                            disabled={!canComment}
                                                                            title={reactorNames}
                                                                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold transition-all active:scale-95 border ${
                                                                                reactedByMe
                                                                                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200 shadow-2xs'
                                                                                    : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                                                                            }`}
                                                                        >
                                                                            <span className="text-sm leading-none">{emoji}</span>
                                                                            <span className="text-[11px] tabular-nums">{uids.length}</span>
                                                                        </button>
                                                                    )
                                                                })}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        )
                                    })}
                                    <div ref={chatBottomRef} />
                                </div>
                            )}
                        </div>
                    )}

                    {activeTab === 'photos' && (
                        <div className="space-y-4 animate-in slide-in-from-bottom-2 duration-300">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <h3 className="text-sm font-bold text-gray-900 uppercase tracking-tight">Photos &amp; Videos</h3>
                                <div className="flex items-center gap-2">
                                    {photos.length > 0 && !photoSelectMode && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                void triggerHaptic('light')
                                                setPhotoSelectMode(true)
                                                setSelectedPhotoUrls(new Set())
                                            }}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold hover:bg-indigo-100 transition-colors"
                                        >
                                            <CheckSquare className="w-3.5 h-3.5" />
                                            Select to Save
                                        </button>
                                    )}
                                    {(isUserGoing || isAdminOrOwner) && (
                                        <>
                                            <button
                                                onClick={() => fileInputRef.current?.click()}
                                                disabled={uploading}
                                                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 text-white rounded-lg text-xs font-bold hover:bg-indigo-700 transition-colors disabled:opacity-50 shadow-sm"
                                            >
                                                {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                                                Upload Media
                                            </button>
                                            <input
                                                type="file"
                                                ref={fileInputRef}
                                                className="hidden"
                                                multiple
                                                accept="image/*,video/*"
                                                onChange={handlePhotoUpload}
                                            />
                                        </>
                                    )}
                                </div>
                            </div>

                            {photoSelectMode && photos.length > 0 && (() => {
                                const chosenUrls = photos.filter((u) => selectedPhotoUrls.has(u))
                                const allSelected = chosenUrls.length === photos.length
                                return (
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-indigo-50 border border-indigo-200 px-3 py-2">
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={handleToggleSelectAllPhotos}
                                                className="rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-indigo-700 border border-indigo-200 hover:bg-indigo-100/50"
                                            >
                                                {allSelected ? 'Deselect All' : `Select All (${photos.length})`}
                                            </button>
                                            <span className="text-xs font-semibold text-indigo-900">
                                                {chosenUrls.length} selected
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <button
                                                type="button"
                                                onClick={() => void handleSavePhotos(chosenUrls)}
                                                disabled={chosenUrls.length === 0 || savingPhotos}
                                                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-40 transition-colors"
                                            >
                                                {savingPhotos ? (
                                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                ) : (
                                                    <Download className="w-3.5 h-3.5" />
                                                )}
                                                <span>
                                                    {savingPhotos
                                                        ? 'Preparing...'
                                                        : chosenUrls.length > 0
                                                          ? `Save (${chosenUrls.length})`
                                                          : 'Save'}
                                                </span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setPhotoSelectMode(false)
                                                    setSelectedPhotoUrls(new Set())
                                                }}
                                                disabled={savingPhotos}
                                                className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-700 border border-gray-200 hover:bg-gray-50"
                                            >
                                                Cancel
                                            </button>
                                        </div>
                                    </div>
                                )
                            })()}

                            {photos.length > 0 ? (
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                                    {photos.map((url, idx) => {
                                        const isSelected = selectedPhotoUrls.has(url)
                                        const isVid = isVideoUrl(url)
                                        return (
                                            <div
                                                key={`${url}-${idx}`}
                                                className={`group relative aspect-square rounded-xl overflow-hidden bg-gray-900 shadow-sm transition-all ${
                                                    photoSelectMode && isSelected
                                                        ? 'ring-3 ring-indigo-600 ring-offset-2 scale-[0.98]'
                                                        : 'ring-1 ring-black/5'
                                                }`}
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (photoSelectMode) {
                                                            toggleSelectPhotoUrl(url)
                                                        } else {
                                                            void triggerHaptic('light')
                                                            setPhotoLightboxIdx(idx)
                                                        }
                                                    }}
                                                    className="relative w-full h-full cursor-pointer focus:outline-none"
                                                    aria-label={`View activity ${isVid ? 'video' : 'photo'} ${idx + 1}`}
                                                >
                                                    {isVid ? (
                                                        <>
                                                            <video
                                                                src={`${url}#t=0.1`}
                                                                muted
                                                                playsInline
                                                                preload="metadata"
                                                                className="h-full w-full object-cover"
                                                            />
                                                            <div className="absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/30 transition-colors">
                                                                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/65 backdrop-blur-sm text-white shadow-lg ring-2 ring-white/80">
                                                                    <Play className="w-5 h-5 fill-white ml-0.5" />
                                                                </span>
                                                            </div>
                                                            <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/65 backdrop-blur-sm px-2 py-0.5 text-[10px] font-bold text-white">
                                                                <Film className="w-3 h-3" />
                                                                Video
                                                            </span>
                                                        </>
                                                    ) : (
                                                        <Image
                                                            src={url}
                                                            alt={`Activity photo ${idx + 1}`}
                                                            fill
                                                            sizes="(max-width: 640px) 50vw, 200px"
                                                            className="object-cover transition-transform group-hover:scale-105 duration-500"
                                                        />
                                                    )}
                                                </button>

                                                {photoSelectMode ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleSelectPhotoUrl(url)}
                                                        aria-label={isSelected ? 'Deselect photo' : 'Select photo'}
                                                        className={`absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full border-2 shadow-sm transition-all ${
                                                            isSelected
                                                                ? 'bg-indigo-600 border-white text-white'
                                                                : 'bg-black/45 border-white/90 text-transparent hover:bg-black/60'
                                                        }`}
                                                    >
                                                        <Check className="w-4 h-4 stroke-[3]" />
                                                    </button>
                                                ) : (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation()
                                                                void handleSavePhotos([url])
                                                            }}
                                                            disabled={savingPhotos}
                                                            aria-label="Save photo to device"
                                                            title="Save photo"
                                                            className="absolute top-2 left-2 p-1.5 bg-black/55 backdrop-blur-md rounded-full text-white hover:bg-indigo-600 transition-colors"
                                                        >
                                                            <Download className="w-4 h-4" />
                                                        </button>
                                                        {(isUserGoing || isAdminOrOwner) && (
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation()
                                                                    void handleRemovePhoto(url)
                                                                }}
                                                                aria-label="Remove photo"
                                                                className="absolute top-2 right-2 p-1.5 bg-black/60 backdrop-blur-md rounded-full text-white hover:bg-red-500 transition-all sm:opacity-0 sm:group-hover:opacity-100"
                                                            >
                                                                <Trash2 className="w-4 h-4" />
                                                            </button>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        )
                                    })}
                                </div>
                            ) : (
                                <div className="flex flex-col items-center justify-center py-16 text-center bg-gray-50 rounded-2xl border-2 border-dashed border-gray-200">
                                    <ImageIcon className="w-12 h-12 text-gray-300 mb-4" />
                                    <p className="text-gray-900 font-bold">No photos yet</p>
                                    <p className="text-sm text-gray-500 mt-1">
                                        {isUserGoing || isAdminOrOwner
                                            ? 'Be the first to share a memory from this activity!'
                                            : 'RSVP to this trip to share photos from this activity.'}
                                    </p>
                                    {(isUserGoing || isAdminOrOwner) && (
                                        <button
                                            onClick={() => fileInputRef.current?.click()}
                                            className="mt-6 text-indigo-600 font-bold text-sm hover:text-indigo-800 flex items-center gap-1 bg-white px-4 py-2 rounded-full shadow-sm ring-1 ring-indigo-100"
                                        >
                                            <Plus className="w-4 h-4" /> Click to upload
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    {activeTab === 'who' && (
                        <div className="space-y-4 animate-in slide-in-from-bottom-2 duration-300">
                            <h3 className="text-sm font-bold text-gray-900 uppercase tracking-tight mb-4">The Squad</h3>
                            {joinedParticipants.length > 0 ? (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    {joinedParticipants.map((p) => (
                                        <div key={p.user_id} className="flex items-center gap-3 p-3 bg-white rounded-xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow">
                                            <div className="relative h-10 w-10 overflow-hidden rounded-full ring-2 ring-gray-50">
                                                {p.profile?.avatar_url ? (
                                                    <Image
                                                        src={p.profile.avatar_url}
                                                        alt={p.profile.full_name}
                                                        fill
                                                        sizes="40px"
                                                        className="object-cover"
                                                    />
                                                ) : (
                                                    <div className="flex h-full w-full items-center justify-center bg-indigo-100 text-indigo-600 font-bold">
                                                        {p.profile?.full_name?.charAt(0) || '?'}
                                                    </div>
                                                )}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm font-bold text-gray-900 truncate">{p.profile?.full_name}</p>
                                                {p.profile?.username && (
                                                    <p className="text-xs text-gray-500 truncate">@{p.profile.username}</p>
                                                )}
                                            </div>
                                            <div className="flex items-center justify-center bg-green-50 text-green-600 p-1 rounded-full">
                                                <Check className="w-4 h-4" />
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div className="flex flex-col items-center justify-center py-16 text-center bg-gray-50 rounded-2xl border-2 border-dashed border-gray-200">
                                    <Users className="w-12 h-12 text-gray-300 mb-4" />
                                    <p className="text-gray-900 font-bold">Squad is empty</p>
                                    <p className="text-sm text-gray-500 mt-1">Join this activity to show up here!</p>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* Footer / Chat Composer */}
                {activeTab === 'chat' ? (
                    <div
                        style={{
                            paddingBottom: viewport.isKeyboardOpen
                                ? '0.75rem'
                                : 'max(1rem, calc(0.75rem + env(safe-area-inset-bottom)))',
                        }}
                        className="relative z-10 px-4 sm:px-6 pt-3 sm:pt-3.5 bg-gray-50/90 border-t border-gray-100 shrink-0"
                    >
                        {canComment ? (
                            <form onSubmit={(e) => void handleSendComment(e)} className="space-y-1.5">
                                <div className="flex items-end gap-2">
                                    <textarea
                                        value={draft}
                                        onChange={(e) => setDraft(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' && !e.shiftKey) {
                                                e.preventDefault()
                                                void handleSendComment()
                                            }
                                        }}
                                        placeholder="Ask a question or post a comment..."
                                        rows={1}
                                        maxLength={2000}
                                        className="flex-1 min-w-0 resize-none rounded-2xl border border-gray-200 bg-white px-3.5 py-2.5 text-base sm:text-sm text-gray-900 placeholder:text-gray-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 max-h-28"
                                    />
                                    <button
                                        type="submit"
                                        disabled={!draft.trim() || sendingComment}
                                        aria-label="Send comment"
                                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white shadow-sm hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                                    >
                                        {sendingComment ? (
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                        ) : (
                                            <Send className="w-4 h-4" />
                                        )}
                                    </button>
                                </div>
                                <p className="text-[11px] text-gray-400 px-1">
                                    {registeredNotifyCount > 0
                                        ? `Notifies ${registeredNotifyCount} registered attendee${registeredNotifyCount === 1 ? '' : 's'}.`
                                        : 'Comments notify users who are registered for this activity.'}
                                </p>
                            </form>
                        ) : (
                            <div className="flex items-center justify-between gap-3 py-1">
                                <p className="text-xs font-medium text-gray-600 flex items-center gap-1.5">
                                    <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                    <span>RSVP to this trip to ask a question or comment.</span>
                                </p>
                                {userId && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            void triggerHaptic('light')
                                            onClose()
                                            window.dispatchEvent(new CustomEvent('open-rsvp-modal'))
                                        }}
                                        className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 transition-colors"
                                    >
                                        RSVP Now
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                ) : (
                    <div
                        style={{
                            paddingBottom: 'max(0.875rem, calc(0.875rem + env(safe-area-inset-bottom)))',
                        }}
                        className="relative z-10 px-4 sm:px-6 pt-3.5 sm:pt-4 bg-gray-50/80 border-t border-gray-100 flex items-center justify-between gap-3 shrink-0"
                    >
                        {canEdit ? (
                            <button
                                type="button"
                                onClick={onEdit}
                                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-xl text-sm font-bold hover:bg-indigo-100 transition-colors shadow-sm"
                            >
                                <Pencil className="w-4 h-4" />
                                Edit Activity
                            </button>
                        ) : <div />}
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-6 py-2.5 bg-white text-gray-700 border border-gray-200 rounded-xl text-sm font-bold hover:bg-gray-50 transition-colors shadow-sm"
                        >
                            Close
                        </button>
                    </div>
                )}
            </div>

            <ConfirmationModal
                isOpen={!!commentToDelete}
                onClose={() => {
                    if (!deletingCommentId) setCommentToDelete(null)
                }}
                onConfirm={() => void handleConfirmDeleteComment()}
                title="Delete Comment"
                message={
                    commentToDelete
                        ? `Are you sure you want to delete this comment? "${commentToDelete.content.length > 90 ? `${commentToDelete.content.slice(0, 87)}...` : commentToDelete.content}" This cannot be undone.`
                        : 'Are you sure you want to delete this comment? This cannot be undone.'
                }
                confirmLabel="Delete Comment"
                isDestructive={true}
                isLoading={Boolean(deletingCommentId)}
            />

            {/* Full-Screen Activity Photo Lightbox */}
            {photoLightboxIdx !== null && photos[photoLightboxIdx] && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label={`${activity.description} photo ${photoLightboxIdx + 1}`}
                    style={{
                        paddingTop: 'env(safe-area-inset-top)',
                        paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
                    }}
                    className="fixed inset-0 z-[140] bg-black/95 flex flex-col justify-between"
                    onTouchStart={(e) => {
                        photoTouchStartX.current = e.touches[0]?.clientX ?? null
                    }}
                    onTouchEnd={(e) => {
                        if (photoTouchStartX.current === null || photos.length <= 1) return
                        const endX = e.changedTouches[0]?.clientX ?? photoTouchStartX.current
                        const delta = endX - photoTouchStartX.current
                        photoTouchStartX.current = null
                        if (Math.abs(delta) > 50) {
                            void triggerHaptic('light')
                            if (delta > 0) {
                                setPhotoLightboxIdx((photoLightboxIdx - 1 + photos.length) % photos.length)
                            } else {
                                setPhotoLightboxIdx((photoLightboxIdx + 1) % photos.length)
                            }
                        }
                    }}
                >
                    <div className="flex items-center justify-between px-4 py-3 text-white gap-2">
                        <div className="min-w-0 pr-2">
                            <p className="text-sm font-semibold truncate">{activity.description}</p>
                            <p className="text-xs text-white/60">
                                {photoLightboxIdx + 1} of {photos.length}
                            </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            <button
                                type="button"
                                onClick={() => void handleSavePhotos([photos[photoLightboxIdx]])}
                                disabled={savingPhotos}
                                aria-label="Save photo to device"
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold transition-colors"
                            >
                                {savingPhotos ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                    <Download className="w-4 h-4" />
                                )}
                                <span>Save</span>
                            </button>
                            <button
                                type="button"
                                onClick={async () => {
                                    void triggerHaptic('light')
                                    const res = await shareContent({
                                        title: activity.description,
                                        text: `Trip photo from ${activity.description}`,
                                        url: photos[photoLightboxIdx],
                                    })
                                    if (res === 'copied') {
                                        void triggerHaptic('success')
                                        toast.success('Photo link copied!')
                                    }
                                }}
                                aria-label="Share photo link"
                                className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
                            >
                                <Share2 className="w-5 h-5" />
                            </button>
                            <button
                                type="button"
                                onClick={() => setPhotoLightboxIdx(null)}
                                aria-label="Close photo"
                                className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>
                    </div>

                    <div className="relative flex-1 flex items-center justify-center px-4 overflow-hidden">
                        {isVideoUrl(photos[photoLightboxIdx]) ? (
                            <video
                                key={photos[photoLightboxIdx]}
                                src={photos[photoLightboxIdx]}
                                controls
                                playsInline
                                autoPlay
                                className="max-h-[76dvh] max-w-full rounded-lg bg-black shadow-2xl"
                            />
                        ) : (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                                src={photos[photoLightboxIdx]}
                                alt={`${activity.description} photo ${photoLightboxIdx + 1}`}
                                className="max-h-full max-w-full object-contain rounded-lg select-none"
                            />
                        )}

                        {photos.length > 1 && (
                            <>
                                <button
                                    type="button"
                                    onClick={() => {
                                        void triggerHaptic('light')
                                        setPhotoLightboxIdx((photoLightboxIdx - 1 + photos.length) % photos.length)
                                    }}
                                    aria-label="Previous photo"
                                    className="absolute left-3 p-2.5 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 transition-colors"
                                >
                                    <ChevronLeft className="w-6 h-6" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        void triggerHaptic('light')
                                        setPhotoLightboxIdx((photoLightboxIdx + 1) % photos.length)
                                    }}
                                    aria-label="Next photo"
                                    className="absolute right-3 p-2.5 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 transition-colors"
                                >
                                    <ChevronRight className="w-6 h-6" />
                                </button>
                            </>
                        )}
                    </div>

                    <div className="py-3 text-center text-xs text-white/50">
                        {photos.length > 1 ? 'Swipe left or right to browse photos' : '\u00A0'}
                    </div>
                </div>
            )}
        </div>,
        document.body
    )
}
