'use client'

import { useState, useMemo, useEffect } from 'react'
import { Calendar, Clock, BedDouble, Plus, MapPin, List, Home, Pencil, Copy, MessageSquare, Check, X, Loader2, Lock, Globe, ExternalLink, CloudSun, History, ChevronDown, ChevronUp } from 'lucide-react'
import { format, eachDayOfInterval, parseISO, isAfter } from 'date-fns'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import LodgingCard from '@/components/trips/LodgingCard'
import { triggerHaptic } from '@/lib/native'

const LodgingMap = dynamic(() => import('@/components/trips/LodgingMap'), { ssr: false })
const LodgingSearchModal = dynamic(() => import('@/components/trips/LodgingSearchModal'), { ssr: false })
const AddActivityModal = dynamic(() => import('@/components/activities/AddActivityModal'), { ssr: false })
const ActivityDetailsModal = dynamic(() => import('@/components/activities/ActivityDetailsModal'), { ssr: false })
const ConfirmationModal = dynamic(() => import('@/components/ui/ConfirmationModal'), { ssr: false })
const TripCalendar = dynamic(() => import('@/components/trips/TripCalendar'), { ssr: false })
const TripWeatherSection = dynamic(() => import('@/components/trips/TripWeatherSection'), { ssr: false })

import type { ActivityComment } from '@/app/trips/actions'
import type { ActivityDetailsTab } from '@/components/activities/ActivityDetailsModal'

interface ScheduledActivity {
    time: string
    description: string
    estimated_cost?: number
    location_name?: string
    venmo_link?: string
    url?: string
    participants?: string[]
    creator_id?: string
    creator_name?: string
    comments?: ActivityComment[]
    comment_read_at?: Record<string, string>
}

interface DailySchedule {
    date: string
    activities: ScheduledActivity[]
}

interface Lodging {
    id: string
    name: string
    address: string
    type: 'hotel' | 'airbnb' | 'other' | 'custom'
    price_level?: number
    total_cost?: number
    estimated_cost_per_person?: number
    rating?: number
    user_rating_count?: number
    google_maps_uri?: string
    website_uri?: string
    booked: boolean
    host_id?: string
    host_name?: string
    total_bedrooms?: number
    available_bedrooms?: number
    guest_ids?: string[]
    lat?: number
    lng?: number
}

interface TripLeg {
    name: string
    start_date: string | null
    end_date: string | null
    activities: string[]
    schedule?: DailySchedule[]
    lodging?: Lodging[]
}

interface TripLegItemProps {
    leg: TripLeg
    tripId: string
    legIndex: number
    totalLegs: number
    isEditable: boolean
    canManageBooking: boolean
    activityMap: Map<string, any>
    userId?: string
    participants?: any[]
    dataTimestamp?: number
    isUserGoing: boolean
    googleMapsApiKey?: string
    isLive?: boolean
}

import { toggleActivityParticipation, removeActivityFromLegSchedule } from '@/app/trips/actions'

export default function TripLegItem({
    leg,
    tripId,
    legIndex,
    totalLegs,
    isEditable,
    canManageBooking,
    activityMap,
    userId,
    participants,
    dataTimestamp,
    isUserGoing,
    googleMapsApiKey,
    isLive = false
}: TripLegItemProps) {
    const router = useRouter()
    const [loadingActivity, setLoadingActivity] = useState<{ dayIdx: number, actIdx: number } | null>(null)
    const [activeTab, setActiveTab] = useState<'schedule' | 'lodging' | 'weather'>('schedule')
    const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list')
    const [showPastDays, setShowPastDays] = useState(false)
    const [searchModalOpen, setSearchModalOpen] = useState(false)
    const [activitySearchOpen, setActivitySearchOpen] = useState(false)
    const [modalInitialDate, setModalInitialDate] = useState<string | null>(null)
    const [isOpen, setIsOpen] = useState(() => {
        // If there's only one leg, expand it by default
        if (totalLegs === 1) return true

        // If there are multiple legs, collapse everything by default (ignoring current dates as requested)
        if (totalLegs > 1) return false

        // Fallback (shouldn't really happen with totalLegs > 0)
        if (!leg.start_date || !leg.end_date) return false
        const now = new Date()
        const start = parseISO(leg.start_date)
        const end = parseISO(leg.end_date)
        start.setHours(0, 0, 0, 0)
        end.setHours(23, 59, 59, 999)
        return now >= start && now <= end
    })

    // Key: "dayIdx-actIdx", Value: string[] of participant IDs
    const [optimisticParticipants, setOptimisticParticipants] = useState<Record<string, string[]>>({})
    // Per-user local read timestamps for activity chats so unread badges reset instantaneously
    const [localChatReads, setLocalChatReads] = useState<Record<string, string>>({})

    const chatReadStorageKey = userId ? `lfg:activity-chat-reads:${tripId}:${legIndex}:${userId}` : null

    useEffect(() => {
        if (!chatReadStorageKey || typeof window === 'undefined') return
        try {
            const raw = window.localStorage.getItem(chatReadStorageKey)
            if (raw) {
                const parsed = JSON.parse(raw)
                if (parsed && typeof parsed === 'object') {
                    setLocalChatReads(parsed as Record<string, string>)
                }
            }
        } catch {
            // Ignore storage read errors
        }
    }, [chatReadStorageKey])

    const getActivityReadKey = (dayDate: string, act: ScheduledActivity) =>
        `${dayDate.split('T')[0]}|${act.time}|${act.description}`

    const markLocalActivityChatRead = (dayDate: string, act: ScheduledActivity, readAtIso: string) => {
        const key = getActivityReadKey(dayDate, act)
        setLocalChatReads((prev) => {
            if (prev[key] && Date.parse(prev[key]) >= Date.parse(readAtIso)) return prev
            const next = { ...prev, [key]: readAtIso }
            if (chatReadStorageKey && typeof window !== 'undefined') {
                try {
                    window.localStorage.setItem(chatReadStorageKey, JSON.stringify(next))
                } catch {
                    // Ignore storage quota errors
                }
            }
            return next
        })
    }

    const getUnreadActivityChatCount = (dayDate: string, act: ScheduledActivity): number => {
        const list = act.comments
        if (!list || list.length === 0) return 0
        if (!userId) return list.length

        const serverRead = act.comment_read_at?.[userId]
        const localRead = localChatReads[getActivityReadKey(dayDate, act)]
        const serverMs = serverRead ? Date.parse(serverRead) : 0
        const localMs = localRead ? Date.parse(localRead) : 0
        const lastReadMs = Math.max(
            Number.isNaN(serverMs) ? 0 : serverMs,
            Number.isNaN(localMs) ? 0 : localMs
        )

        let unread = 0
        for (const c of list) {
            if (c.user_id === userId) continue
            const createdMs = Date.parse(c.created_at)
            if (lastReadMs === 0 || Number.isNaN(createdMs) || createdMs > lastReadMs) {
                unread++
            }
        }
        return unread
    }

    // Clear optimistic state when server data updates
    useEffect(() => {
        setOptimisticParticipants({})
    }, [dataTimestamp])

    // Listen for walkthrough tab switching (only legIndex 0 has walkthrough tab IDs)
    useEffect(() => {
        if (legIndex !== 0) return
        const handleShowLodging = () => setActiveTab('lodging')
        const handleShowSchedule = () => {
            setActiveTab('schedule')
            setIsOpen(true)
        }
        window.addEventListener('walkthrough-show-lodging', handleShowLodging)
        window.addEventListener('walkthrough-show-schedule', handleShowSchedule)
        return () => {
            window.removeEventListener('walkthrough-show-lodging', handleShowLodging)
            window.removeEventListener('walkthrough-show-schedule', handleShowSchedule)
        }
    }, [legIndex])

    const [activityToDelete, setActivityToDelete] = useState<{ date: string, index: number, description: string } | null>(null)
    const [isDeletingActivity, setIsDeletingActivity] = useState(false)
    const [multipliers, setMultipliers] = useState<Record<string, number>>({})
    const [editingActivity, setEditingActivity] = useState<{ date: string, index?: number, data: ScheduledActivity } | null>(null)
    const [viewingActivity, setViewingActivity] = useState<{ dayDate: string, index: number, data: ScheduledActivity, initialTab?: ActivityDetailsTab } | null>(null)
    const isAdminOrOwner = isEditable // matches the logic in page.tsx where isEditable = isOwner || isAdmin

    const promptRsvp = (message = 'RSVP to this trip first to register for activities.') => {
        void triggerHaptic('light')
        toast.info(message)
        window.dispatchEvent(new CustomEvent('open-rsvp-modal'))
    }

    const participantMap = useMemo(() => {
        const map = new Map<string, any>()
        for (const p of participants || []) {
            if (p.user_id) map.set(p.user_id, p)
        }
        return map
    }, [participants])

    const availableActivitiesList = useMemo(
        () => Array.from(activityMap.values()),
        [activityMap]
    )

    const initialActivityData = useMemo(
        () =>
            editingActivity
                ? {
                    index: editingActivity.index,
                    time: editingActivity.data.time,
                    description: editingActivity.data.description,
                    estimated_cost: editingActivity.data.estimated_cost,
                    venmo_link: editingActivity.data.venmo_link,
                    location_name: editingActivity.data.location_name,
                    url: editingActivity.data.url
                }
                : null,
        [editingActivity]
    )

    const todayStr = format(new Date(), 'yyyy-MM-dd')

    const fullSchedule = useMemo(() => {
        if (!leg.start_date || !leg.end_date) return leg.schedule || []

        try {
            const start = parseISO(leg.start_date)
            const end = parseISO(leg.end_date)

            if (isAfter(start, end)) return leg.schedule || []

            const scheduleByDate = new Map<string, DailySchedule>()
            for (const s of leg.schedule || []) {
                const key = s.date.split('T')[0]
                const existing = scheduleByDate.get(key)
                if (!existing || (existing.activities.length === 0 && s.activities.length > 0)) {
                    scheduleByDate.set(key, s)
                }
            }

            const days = eachDayOfInterval({ start, end })
            return days.map(d => {
                const date = format(d, 'yyyy-MM-dd')
                return scheduleByDate.get(date) || { date, activities: [] }
            })
        } catch (e) {
            console.error('Error generating full schedule:', e)
            return leg.schedule || []
        }
    }, [leg.start_date, leg.end_date, leg.schedule])

    const indexedSchedule = useMemo(
        () =>
            fullSchedule.map((day, dIdx) => ({
                day,
                dIdx,
                dateKey: day.date.split('T')[0],
            })),
        [fullSchedule]
    )

    const pastDays = useMemo(
        () => (isLive ? indexedSchedule.filter((entry) => entry.dateKey < todayStr) : []),
        [isLive, indexedSchedule, todayStr]
    )

    const visibleDays = useMemo(() => {
        if (!isLive || pastDays.length === 0) return indexedSchedule
        return showPastDays ? indexedSchedule : indexedSchedule.filter((entry) => entry.dateKey >= todayStr)
    }, [isLive, pastDays.length, showPastDays, indexedSchedule, todayStr])

    // Deep-link support: open ActivityDetailsModal when arriving from an activity notification
    useEffect(() => {
        if (typeof window === 'undefined') return

        const openFromParams = (params: {
            tripId?: string | null
            leg?: string | null
            day?: string | null
            activity?: string | null
            title?: string | null
            time?: string | null
            tab?: string | null
        }) => {
            if (params.tripId && params.tripId !== tripId) return
            if (!params.day && !params.title) return

            if (params.leg !== null && params.leg !== undefined && params.leg !== '') {
                const targetLeg = Number(params.leg)
                if (Number.isNaN(targetLeg) || targetLeg !== legIndex) return
            }

            let matchedDay: DailySchedule | undefined
            let matchedIndex = -1

            if (params.day) {
                matchedDay = fullSchedule.find((d) => d.date.split('T')[0] === params.day)
                if (!matchedDay || !matchedDay.activities || matchedDay.activities.length === 0) return

                if (params.title) {
                    matchedIndex = matchedDay.activities.findIndex(
                        (a) =>
                            a.description === params.title &&
                            (!params.time || a.time === params.time)
                    )
                    if (matchedIndex === -1) {
                        matchedIndex = matchedDay.activities.findIndex((a) => a.description === params.title)
                    }
                }
                if (matchedIndex === -1 && params.activity !== null && params.activity !== undefined && params.activity !== '') {
                    const parsedIdx = Number(params.activity)
                    if (!Number.isNaN(parsedIdx) && parsedIdx >= 0 && parsedIdx < matchedDay.activities.length) {
                        matchedIndex = parsedIdx
                    }
                }
            } else if (params.title) {
                for (const d of fullSchedule) {
                    const idx = (d.activities || []).findIndex((a) => a.description === params.title)
                    if (idx !== -1) {
                        matchedDay = d
                        matchedIndex = idx
                        break
                    }
                }
            }

            if (!matchedDay || matchedIndex === -1) return

            const targetTab: ActivityDetailsTab =
                params.tab === 'chat' || params.tab === 'photos' || params.tab === 'who'
                    ? params.tab
                    : 'details'

            setIsOpen(true)
            setActiveTab('schedule')
            setViewingActivity({
                dayDate: matchedDay.date,
                index: matchedIndex,
                data: matchedDay.activities[matchedIndex],
                initialTab: targetTab,
            })

            // Clean query params so refresh doesn't re-open the modal
            const url = new URL(window.location.href)
            if (
                url.searchParams.has('day') ||
                url.searchParams.has('activity') ||
                url.searchParams.has('leg') ||
                url.searchParams.has('title') ||
                url.searchParams.has('tab')
            ) {
                url.searchParams.delete('leg')
                url.searchParams.delete('day')
                url.searchParams.delete('activity')
                url.searchParams.delete('title')
                url.searchParams.delete('time')
                url.searchParams.delete('tab')
                window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
            }
        }

        const sp = new URLSearchParams(window.location.search)
        if (sp.get('day') || sp.get('title')) {
            openFromParams({
                leg: sp.get('leg'),
                day: sp.get('day'),
                activity: sp.get('activity'),
                title: sp.get('title'),
                time: sp.get('time'),
                tab: sp.get('tab'),
            })
        }

        const handleOpenActivityEvent = (e: Event) => {
            const detail = (e as CustomEvent<{
                tripId?: string
                leg?: string | null
                day?: string | null
                activity?: string | null
                title?: string | null
                time?: string | null
                tab?: string | null
            }>).detail
            if (detail) {
                openFromParams(detail)
            }
        }

        window.addEventListener('lfg:open-activity', handleOpenActivityEvent)
        return () => window.removeEventListener('lfg:open-activity', handleOpenActivityEvent)
    }, [tripId, legIndex, fullSchedule])

    const formatDate = (dateString: string | null | undefined, formatStr: string = 'MMM d, yyyy') => {
        if (!dateString) return ''
        try {
            const datePart = dateString.split('T')[0]
            const parts = datePart.split('-')
            if (parts.length !== 3) return ''
            const [year, month, day] = parts.map(Number)
            return format(new Date(year, month - 1, day), formatStr)
        } catch (e) {
            return ''
        }
    }

    const handleDeleteActivity = (date: string, activityIndex: number, description: string) => {
        setActivityToDelete({ date, index: activityIndex, description })
    }

    const handleConfirmDeleteActivity = async () => {
        if (!activityToDelete) return

        setIsDeletingActivity(true)
        try {
            const result = await removeActivityFromLegSchedule(
                tripId,
                legIndex,
                activityToDelete.date,
                activityToDelete.index
            )
            if (result.success) {
                toast.success('Activity removed')
                router.refresh()
            } else {
                toast.error(result.message || 'Failed to remove activity')
            }
        } catch (error) {
            console.error('Error removing activity:', error)
            toast.error('An unexpected error occurred')
        } finally {
            setIsDeletingActivity(false)
            setActivityToDelete(null)
        }
    }

    const handleOpenAddActivity = (initialDate: string | null = null) => {
        setEditingActivity(null)
        setModalInitialDate(initialDate || leg.start_date)
        setActivitySearchOpen(true)
    }

    const handleEditActivity = (date: string, index: number, data: ScheduledActivity) => {
        setEditingActivity({ date, index, data })
        setModalInitialDate(date)
        setActivitySearchOpen(true)
    }

    const handleDuplicateActivity = (date: string, data: ScheduledActivity) => {
        setEditingActivity({ date, data })
        setModalInitialDate(date)
        setActivitySearchOpen(true)
    }

    return (
        <div className="relative pl-0 sm:pl-8 border-l-0 sm:border-l-2 border-indigo-100 last:border-0 pb-2">
            <div className="hidden sm:block absolute -left-[9px] top-4 w-4 h-4 rounded-full bg-indigo-600 ring-4 ring-white" />

            <div
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 mb-4 cursor-pointer group hover:bg-gray-50 sm:hover:bg-white sm:hover:shadow-sm rounded-xl transition-all p-2 -mx-2 sm:mx-0 sm:-ml-2"
                onClick={() => {
                    void triggerHaptic('light')
                    setIsOpen(!isOpen)
                }}
                title={isOpen ? 'Click to collapse' : 'Click to expand'}
            >
                <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between sm:justify-start sm:gap-4">
                        <h3 className="text-lg sm:text-xl font-extrabold text-gray-900 group-hover:text-indigo-600 transition-colors flex items-center gap-2 truncate">
                            {leg.name}
                        </h3>
                        <div className={`p-1.5 rounded-full bg-gray-100 text-gray-500 group-hover:bg-indigo-50 group-hover:text-indigo-600 transition-all duration-300 shrink-0 ${isOpen ? 'rotate-180 bg-indigo-50 text-indigo-600' : ''}`}>
                            <svg className="w-4 h-4 sm:w-5 sm:h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
                            </svg>
                        </div>
                    </div>
                    <p className="text-xs sm:text-sm text-indigo-600 font-semibold flex items-center gap-1.5 mt-1 opacity-90">
                        <Calendar className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                        {leg.start_date ? formatDate(leg.start_date, 'MMM d') : 'TBD'}
                        {leg.end_date && ` – ${formatDate(leg.end_date, 'MMM d, yyyy')}`}
                    </p>
                </div>
                {!isOpen && (
                    <div className="hidden sm:block text-[10px] font-bold text-gray-400 uppercase tracking-widest group-hover:text-indigo-500">
                        Click to expand
                    </div>
                )}
            </div>

            {isOpen && (
                <div className="animate-in fade-in slide-in-from-top-2 duration-200 pb-6 sm:pb-10">
                    {/* Native Segmented Control Tabs (single-row, uncrowded on mobile) */}
                    <div
                        role="tablist"
                        aria-label={`${leg.name} sections`}
                        className="grid grid-cols-3 gap-1 p-1 mb-5 bg-gray-100/90 rounded-2xl ring-1 ring-inset ring-gray-200/70"
                    >
                        <button
                            id={legIndex === 0 ? "walkthrough-schedule-tab" : undefined}
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'schedule'}
                            onClick={() => {
                                void triggerHaptic('light')
                                setActiveTab('schedule')
                            }}
                            className={`flex items-center justify-center gap-1.5 min-h-[42px] px-2 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl transition-all whitespace-nowrap ${activeTab === 'schedule'
                                ? 'bg-white text-indigo-600 shadow-sm ring-1 ring-black/5'
                                : 'text-gray-600 hover:text-gray-900'
                                }`}
                        >
                            <List className="h-4 w-4 shrink-0" />
                            <span className="sm:hidden">Schedule</span>
                            <span className="hidden sm:inline">Daily Schedule</span>
                        </button>
                        <button
                            id={legIndex === 0 ? "walkthrough-lodging-tab" : undefined}
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'lodging'}
                            onClick={() => {
                                void triggerHaptic('light')
                                setActiveTab('lodging')
                            }}
                            className={`flex items-center justify-center gap-1.5 min-h-[42px] px-2 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl transition-all whitespace-nowrap ${activeTab === 'lodging'
                                ? 'bg-white text-indigo-600 shadow-sm ring-1 ring-black/5'
                                : 'text-gray-600 hover:text-gray-900'
                                }`}
                        >
                            <Home className="h-4 w-4 shrink-0" />
                            <span>Lodging</span>
                            {leg.lodging && leg.lodging.length > 0 && (
                                <span className={`px-1.5 py-0.5 text-[10px] font-bold rounded-full leading-none ${activeTab === 'lodging' ? 'bg-indigo-100 text-indigo-700' : 'bg-gray-200/90 text-gray-600'
                                    }`}>
                                    {leg.lodging.length}
                                </span>
                            )}
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'weather'}
                            onClick={() => {
                                void triggerHaptic('light')
                                setActiveTab('weather')
                            }}
                            className={`flex items-center justify-center gap-1.5 min-h-[42px] px-2 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl transition-all whitespace-nowrap ${activeTab === 'weather'
                                ? 'bg-white text-indigo-600 shadow-sm ring-1 ring-black/5'
                                : 'text-gray-600 hover:text-gray-900'
                                }`}
                        >
                            <CloudSun className="h-4 w-4 shrink-0" />
                            <span className="sm:hidden">Weather</span>
                            <span className="hidden sm:inline">Local Weather</span>
                        </button>
                    </div>

                    {/* Tab Content */}
                    <div className="min-h-[200px]">
                        {activeTab === 'schedule' && (
                            <div className="space-y-8 animate-in fade-in duration-300 slide-in-from-top-2">
                                {/* Schedule View Toggle */}
                                <div className="flex justify-end">
                                    <div className="inline-flex p-0.5 bg-gray-100 rounded-lg border border-gray-200/50 shadow-sm">
                                        <button
                                            type="button"
                                            onClick={() => setViewMode('list')}
                                            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition-all ${viewMode === 'list'
                                                ? 'bg-white text-indigo-600 shadow-sm'
                                                : 'text-gray-500 hover:text-gray-800'
                                                }`}
                                        >
                                            <List className="h-3.5 w-3.5" />
                                            List View
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setViewMode('calendar')}
                                            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition-all ${viewMode === 'calendar'
                                                ? 'bg-white text-indigo-600 shadow-sm'
                                                : 'text-gray-500 hover:text-gray-800'
                                                }`}
                                        >
                                            <Calendar className="h-3.5 w-3.5" />
                                            Calendar View
                                        </button>
                                    </div>
                                </div>

                                {viewMode === 'calendar' ? (
                                    <TripCalendar
                                        leg={leg}
                                        participants={participants}
                                        userId={userId}
                                        isAdminOrOwner={isAdminOrOwner}
                                        isUserGoing={isUserGoing}
                                        onActivityClick={(dayDate, index, activity) => {
                                            setViewingActivity({
                                                dayDate,
                                                index,
                                                data: activity
                                            })
                                        }}
                                        onAddActivityClick={(dayDate) => {
                                            handleOpenAddActivity(dayDate)
                                        }}
                                    />
                                ) : (
                                    fullSchedule.length > 0 ? (
                                        <>
                                            {isLive && pastDays.length > 0 && (
                                                <div className="flex items-center justify-between gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => setShowPastDays((prev) => !prev)}
                                                        className="w-full inline-flex items-center justify-between gap-2 rounded-xl border border-gray-200/90 bg-gray-50 hover:bg-gray-100/80 px-4 py-2.5 text-xs sm:text-sm font-semibold text-gray-700 transition-colors"
                                                    >
                                                        <span className="inline-flex items-center gap-2 min-w-0">
                                                            <History className="h-4 w-4 text-gray-500 shrink-0" />
                                                            <span className="truncate">
                                                                {showPastDays
                                                                    ? `Hide ${pastDays.length} past ${pastDays.length === 1 ? 'day' : 'days'}`
                                                                    : `Show ${pastDays.length} past ${pastDays.length === 1 ? 'day' : 'days'}`}
                                                                {!showPastDays && pastDays.length > 0 && (
                                                                    <span className="text-gray-400 font-normal ml-1.5">
                                                                        ({formatDate(pastDays[0].day.date, 'MMM d')}
                                                                        {pastDays.length > 1
                                                                            ? ` – ${formatDate(pastDays[pastDays.length - 1].day.date, 'MMM d')}`
                                                                            : ''}
                                                                        )
                                                                    </span>
                                                                )}
                                                            </span>
                                                        </span>
                                                        {showPastDays ? (
                                                            <ChevronUp className="h-4 w-4 text-gray-500 shrink-0" />
                                                        ) : (
                                                            <ChevronDown className="h-4 w-4 text-gray-500 shrink-0" />
                                                        )}
                                                    </button>
                                                </div>
                                            )}

                                            {visibleDays.map(({ day, dIdx, dateKey }) => {
                                                const isToday = dateKey === todayStr
                                                const isPast = isLive && dateKey < todayStr
                                                return (
                                                    <div key={dIdx} id={`day-${dateKey}`} className={`space-y-4 ${isPast ? 'opacity-85' : ''}`}>
                                                        <div className="flex items-center">
                                                            <h4 className={`w-full flex items-center justify-between text-sm sm:text-base font-bold text-white uppercase tracking-wider px-4 py-2 rounded-full shadow-sm ${isToday
                                                                ? 'bg-gradient-to-r from-indigo-600 to-violet-600 ring-4 ring-indigo-50'
                                                                : isPast
                                                                    ? 'bg-gray-500'
                                                                    : 'bg-indigo-600'
                                                                }`}>
                                                                <div className="flex items-center gap-2">
                                                                    <Clock className="h-4 w-4" />
                                                                    {formatDate(day.date, 'EEEE, MMM d')}
                                                                </div>
                                                                {isToday && (
                                                                    <span className="bg-white text-indigo-600 px-2 py-0.5 rounded-full text-[11px] animate-pulse">
                                                                        Today
                                                                    </span>
                                                                )}
                                                                {isPast && (
                                                                    <span className="bg-white/20 text-white px-2 py-0.5 rounded-full text-[11px]">
                                                                        Past
                                                                    </span>
                                                                )}
                                                            </h4>
                                                        </div>

                                                        {day.activities.length === 0 ? (
                                                            <div className="text-center py-8 border-2 border-dashed border-gray-100 rounded-xl bg-gray-50/30">
                                                                <Clock className="h-6 w-6 text-gray-200 mx-auto mb-2" />
                                                                <p className="text-xs text-gray-400">No activities scheduled for this day.</p>
                                                                {(isAdminOrOwner || isUserGoing) && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleOpenAddActivity(day.date)}
                                                                        className="mt-3 text-xs font-bold text-indigo-600 hover:text-indigo-700 flex items-center gap-1 mx-auto bg-indigo-50 px-4 py-2 rounded-full transition-colors border border-indigo-100 shadow-sm"
                                                                    >
                                                                        <Plus className="h-3.5 w-3.5" />
                                                                        Add Activity
                                                                    </button>
                                                                )}
                                                            </div>
                                                        ) : (
                                                            <div className="space-y-3">
                                                                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-3">
                                                                    {day.activities
                                                                        .map((item, iIdx) => ({ item, iIdx }))
                                                                        .sort((a, b) => (a.item.time || '').localeCompare(b.item.time || ''))
                                                                        .map(({ item, iIdx }) => {
                                                                            const optimisticKey = `${dIdx}-${iIdx}`
                                                                            const currentParticipants = optimisticParticipants[optimisticKey] !== undefined
                                                                                ? optimisticParticipants[optimisticKey]
                                                                                : (item.participants || [])
                                                                            const isParticipating = userId && currentParticipants.includes(userId)
                                                                            const formattedTime = (() => {
                                                                                const [h, m] = item.time.split(':')
                                                                                const hour = parseInt(h)
                                                                                const ampm = hour >= 12 ? 'PM' : 'AM'
                                                                                const displayHour = hour > 12 ? hour - 12 : (hour === 0 ? 12 : hour)
                                                                                return `${displayHour}:${m || '00'} ${ampm}`
                                                                            })()

                                                                            return (
                                                                                <div
                                                                                    key={iIdx}
                                                                                    className={`relative h-full min-w-0 rounded-2xl p-3 transition-all border cursor-pointer active:scale-[0.99] sm:active:scale-100 ${isParticipating
                                                                                        ? 'bg-green-50/90 border-green-200 hover:bg-green-100/80'
                                                                                        : 'bg-white border-gray-200/80 shadow-xs hover:border-indigo-200 hover:shadow-md'
                                                                                        }`}
                                                                                    onClick={() => setViewingActivity({
                                                                                        dayDate: day.date,
                                                                                        index: iIdx,
                                                                                        data: item
                                                                                    })}
                                                                                >
                                                                                    <div className="flex items-stretch gap-2 h-full w-full">
                                                                                        {/* Main Card Content */}
                                                                                        <div className="flex flex-col justify-between gap-2.5 flex-1 min-w-0">
                                                                                            {/* Top: Time, Cost, Title, Links */}
                                                                                            <div className="flex flex-col gap-1.5 min-w-0">
                                                                                                <div className="flex items-center justify-between gap-1.5 flex-wrap">
                                                                                                    <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700 tabular-nums">
                                                                                                        <Clock className="h-3 w-3 shrink-0" />
                                                                                                        {formattedTime}
                                                                                                    </span>
                                                                                                    {item.estimated_cost && item.estimated_cost > 0 ? (
                                                                                                        <span className="rounded-md bg-gray-100 px-2 py-0.5 text-[11px] font-bold text-gray-700">
                                                                                                            ${item.estimated_cost}
                                                                                                        </span>
                                                                                                    ) : null}
                                                                                                </div>

                                                                                                {/* Activity Name */}
                                                                                                <p className="text-sm font-bold text-gray-900 leading-snug break-words">{item.description}</p>

                                                                                                {/* Directions & Website URL */}
                                                                                                {(item.location_name || item.url) && (
                                                                                                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                                                                                        {item.location_name && (
                                                                                                            <a
                                                                                                                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(item.location_name)}`}
                                                                                                                target="_blank"
                                                                                                                rel="noopener noreferrer"
                                                                                                                className="inline-flex items-center gap-1 text-[11px] text-indigo-600 hover:text-indigo-800 hover:underline"
                                                                                                                onClick={(e) => e.stopPropagation()}
                                                                                                            >
                                                                                                                <MapPin className="h-3 w-3 shrink-0" />
                                                                                                                <span className="truncate">Directions</span>
                                                                                                            </a>
                                                                                                        )}
                                                                                                        {item.url && (
                                                                                                            <a
                                                                                                                href={item.url}
                                                                                                                target="_blank"
                                                                                                                rel="noopener noreferrer"
                                                                                                                className="inline-flex items-center gap-1 text-[11px] text-indigo-600 hover:text-indigo-800 hover:underline font-medium"
                                                                                                                onClick={(e) => e.stopPropagation()}
                                                                                                            >
                                                                                                                <Globe className="h-3 w-3 shrink-0" />
                                                                                                                <span>Website</span>
                                                                                                                <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                                                                                                            </a>
                                                                                                        )}
                                                                                                    </div>
                                                                                                )}
                                                                                            </div>

                                                                                            {/* Bottom: Committed Avatars, Venmo Pay, and Going / Join Button */}
                                                                                            <div className="flex flex-col gap-2 mt-auto pt-1">
                                                                                                {currentParticipants.length > 0 && participants && (
                                                                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                                                                        <div className="flex -space-x-2">
                                                                                                            {currentParticipants.slice(0, 3).map((pId) => {
                                                                                                                const p = participantMap.get(pId)
                                                                                                                if (!p) return null
                                                                                                                const displayName = p.profile?.full_name || p.profile?.username || 'Guest'
                                                                                                                return p.profile?.avatar_url ? (
                                                                                                                    // eslint-disable-next-line @next/next/no-img-element
                                                                                                                    <img
                                                                                                                        key={pId}
                                                                                                                        src={p.profile.avatar_url}
                                                                                                                        alt={displayName}
                                                                                                                        title={displayName}
                                                                                                                        width={22}
                                                                                                                        height={22}
                                                                                                                        loading="lazy"
                                                                                                                        decoding="async"
                                                                                                                        className="h-5 w-5 rounded-full object-cover ring-2 ring-white"
                                                                                                                    />
                                                                                                                ) : (
                                                                                                                    <div
                                                                                                                        key={pId}
                                                                                                                        title={displayName}
                                                                                                                        className="h-5 w-5 rounded-full bg-indigo-100 text-indigo-700 ring-2 ring-white flex items-center justify-center text-[9px] font-bold"
                                                                                                                    >
                                                                                                                        {displayName.charAt(0).toUpperCase()}
                                                                                                                    </div>
                                                                                                                )
                                                                                                            })}
                                                                                                            {currentParticipants.length > 3 && (
                                                                                                                <div className="h-5 w-5 rounded-full bg-gray-100 ring-2 ring-white flex items-center justify-center text-[9px] font-medium text-gray-600">
                                                                                                                    +{currentParticipants.length - 3}
                                                                                                                </div>
                                                                                                            )}
                                                                                                        </div>
                                                                                                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${isParticipating ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'}`}>
                                                                                                            {currentParticipants.length} going
                                                                                                        </span>
                                                                                                    </div>
                                                                                                )}

                                                                                                {item.venmo_link && item.estimated_cost && item.estimated_cost > 0 && isParticipating && (
                                                                                                    <div className="flex flex-wrap items-center gap-1 bg-indigo-50/50 p-1 rounded-xl border border-indigo-100">
                                                                                                        {(() => {
                                                                                                            const key = `${dIdx}-${iIdx}`
                                                                                                            const multiplier = multipliers[key] || 1

                                                                                                            const getVenmoUrl = () => {
                                                                                                                const phoneOrUser = item.venmo_link?.replace('@', '')
                                                                                                                const amount = (item.estimated_cost || 0) * multiplier
                                                                                                                const note = encodeURIComponent(`${item.description} - ${multiplier} person${multiplier > 1 ? 's' : ''}`)
                                                                                                                return `https://venmo.com/?txn=pay&recipients=${phoneOrUser}&amount=${amount}&note=${note}`
                                                                                                            }

                                                                                                            return (
                                                                                                                <>
                                                                                                                    <div className="flex items-center bg-white rounded-full border border-indigo-100 px-1">
                                                                                                                        <button
                                                                                                                            type="button"
                                                                                                                            onClick={(e) => {
                                                                                                                                e.stopPropagation()
                                                                                                                                setMultipliers(prev => ({ ...prev, [key]: Math.max(1, (prev[key] || 1) - 1) }))
                                                                                                                            }}
                                                                                                                            className="w-5 h-5 flex items-center justify-center text-indigo-600 hover:bg-indigo-50 rounded-full text-xs font-bold"
                                                                                                                        >
                                                                                                                            -
                                                                                                                        </button>
                                                                                                                        <span className="w-4 text-center text-[10px] font-bold text-indigo-600">{multiplier}</span>
                                                                                                                        <button
                                                                                                                            type="button"
                                                                                                                            onClick={(e) => {
                                                                                                                                e.stopPropagation()
                                                                                                                                setMultipliers(prev => ({ ...prev, [key]: (prev[key] || 1) + 1 }))
                                                                                                                            }}
                                                                                                                            className="w-5 h-5 flex items-center justify-center text-indigo-600 hover:bg-indigo-50 rounded-full text-xs font-bold"
                                                                                                                        >
                                                                                                                            +
                                                                                                                        </button>
                                                                                                                    </div>
                                                                                                                    <a
                                                                                                                        href={getVenmoUrl()}
                                                                                                                        target="_blank"
                                                                                                                        rel="noopener noreferrer"
                                                                                                                        onClick={(e) => e.stopPropagation()}
                                                                                                                        className="flex-1 text-center inline-flex items-center justify-center gap-1 px-2 py-1 bg-[#3396cd] hover:bg-[#2b7fad] text-white rounded-lg text-[10px] font-bold transition-colors shadow-sm whitespace-nowrap"
                                                                                                                    >
                                                                                                                        Pay ${((item.estimated_cost || 0) * multiplier).toFixed(2)}
                                                                                                                    </a>
                                                                                                                </>
                                                                                                            )
                                                                                                        })()}
                                                                                                    </div>
                                                                                                )}

                                                                                                {/* Going, + Join, or RSVP to Join Button */}
                                                                                                {userId && (
                                                                                                    !isParticipating && !isUserGoing ? (
                                                                                                        <button
                                                                                                            type="button"
                                                                                                            onClick={(e) => {
                                                                                                                e.stopPropagation()
                                                                                                                promptRsvp()
                                                                                                            }}
                                                                                                            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-bold transition-all shadow-sm bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 active:scale-95 whitespace-nowrap"
                                                                                                        >
                                                                                                            <Lock className="w-3.5 h-3.5" />
                                                                                                            RSVP to Join
                                                                                                        </button>
                                                                                                    ) : (
                                                                                                        <button
                                                                                                            type="button"
                                                                                                            onClick={async (e) => {
                                                                                                                e.stopPropagation()
                                                                                                                void triggerHaptic('light')

                                                                                                                // Optimistic update
                                                                                                                let newParticipants = [...currentParticipants]
                                                                                                                if (isParticipating) {
                                                                                                                    newParticipants = newParticipants.filter(id => id !== userId)
                                                                                                                } else {
                                                                                                                    newParticipants.push(userId)
                                                                                                                }

                                                                                                                setOptimisticParticipants(prev => ({
                                                                                                                    ...prev,
                                                                                                                    [optimisticKey]: newParticipants
                                                                                                                }))

                                                                                                                if (loadingActivity) return
                                                                                                                setLoadingActivity({ dayIdx: dIdx, actIdx: iIdx })

                                                                                                                try {
                                                                                                                    const res = await toggleActivityParticipation(tripId, legIndex, day.date, iIdx)
                                                                                                                    if (res && !res.success) {
                                                                                                                        toast.error(res.message || 'Failed to update participation')
                                                                                                                        setOptimisticParticipants(prev => {
                                                                                                                            const copy = { ...prev }
                                                                                                                            delete copy[optimisticKey]
                                                                                                                            return copy
                                                                                                                        })
                                                                                                                    } else {
                                                                                                                        void triggerHaptic('success')
                                                                                                                        router.refresh()
                                                                                                                    }
                                                                                                                } catch (error) {
                                                                                                                    console.error('Failed to toggle participation', error)
                                                                                                                    toast.error('Failed to update participation')
                                                                                                                    setOptimisticParticipants(prev => {
                                                                                                                        const copy = { ...prev }
                                                                                                                        delete copy[optimisticKey]
                                                                                                                        return copy
                                                                                                                    })
                                                                                                                } finally {
                                                                                                                    setLoadingActivity(null)
                                                                                                                }
                                                                                                            }}
                                                                                                            disabled={!!loadingActivity}
                                                                                                            className={`
                                                                                                            w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-bold transition-all shadow-sm whitespace-nowrap
                                                                                                            ${isParticipating
                                                                                                                    ? 'bg-green-100 text-green-700 border border-green-200 hover:bg-red-50 hover:text-red-600 hover:border-red-100'
                                                                                                                    : 'bg-indigo-600 text-white hover:bg-indigo-700'
                                                                                                                }
                                                                                                            ${loadingActivity?.dayIdx === dIdx && loadingActivity?.actIdx === iIdx ? 'cursor-wait' : ''}
                                                                                                        `}
                                                                                                        >
                                                                                                            {loadingActivity?.dayIdx === dIdx && loadingActivity?.actIdx === iIdx ? (
                                                                                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                                                                            ) : isParticipating ? (
                                                                                                                <>
                                                                                                                    <Check className="w-3.5 h-3.5" />
                                                                                                                    Going
                                                                                                                </>
                                                                                                            ) : (
                                                                                                                <>
                                                                                                                    <Plus className="w-3.5 h-3.5" />
                                                                                                                    Join Activity
                                                                                                                </>
                                                                                                            )}
                                                                                                        </button>
                                                                                                    )
                                                                                                )}
                                                                                            </div>
                                                                                        </div>

                                                                                        {/* Floating Right-Edge Action Buttons */}
                                                                                        <div className="flex flex-col items-center justify-start gap-1 pl-1.5 border-l border-gray-200/70 shrink-0">
                                                                                            {(() => {
                                                                                                const unreadChatCount = getUnreadActivityChatCount(day.date, item)
                                                                                                return (
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        onClick={(e) => {
                                                                                                            e.stopPropagation()
                                                                                                            setViewingActivity({
                                                                                                                dayDate: day.date,
                                                                                                                index: iIdx,
                                                                                                                data: item,
                                                                                                                initialTab: 'chat',
                                                                                                            })
                                                                                                        }}
                                                                                                        className={`relative p-1.5 rounded-full transition-colors ${unreadChatCount > 0
                                                                                                            ? 'text-purple-600 bg-purple-50 hover:bg-purple-100'
                                                                                                            : 'text-gray-400 hover:text-purple-600 hover:bg-purple-50'
                                                                                                            }`}
                                                                                                        title={unreadChatCount > 0 ? `${unreadChatCount} unread activity chat${unreadChatCount === 1 ? '' : 's'}` : 'Activity chat & questions'}
                                                                                                        aria-label={unreadChatCount > 0 ? `${unreadChatCount} unread activity chat${unreadChatCount === 1 ? '' : 's'}` : 'Activity chat & questions'}
                                                                                                    >
                                                                                                        <MessageSquare className="w-3.5 h-3.5" />
                                                                                                        {unreadChatCount > 0 && (
                                                                                                            <span className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-purple-600 px-1 text-[9px] font-bold leading-none text-white ring-1 ring-white">
                                                                                                                {unreadChatCount > 99 ? '99+' : unreadChatCount}
                                                                                                            </span>
                                                                                                        )}
                                                                                                    </button>
                                                                                                )
                                                                                            })()}
                                                                                            {(isAdminOrOwner || item.creator_id === userId) && (
                                                                                                <>
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        onClick={(e) => {
                                                                                                            e.stopPropagation()
                                                                                                            handleEditActivity(day.date, iIdx, item)
                                                                                                        }}
                                                                                                        className="p-1.5 text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-full transition-colors"
                                                                                                        title="Edit activity"
                                                                                                        aria-label="Edit activity"
                                                                                                    >
                                                                                                        <Pencil className="w-3.5 h-3.5" />
                                                                                                    </button>
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        onClick={(e) => {
                                                                                                            e.stopPropagation()
                                                                                                            handleDuplicateActivity(day.date, item)
                                                                                                        }}
                                                                                                        className="p-1.5 text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-full transition-colors"
                                                                                                        title="Duplicate activity"
                                                                                                        aria-label="Duplicate activity"
                                                                                                    >
                                                                                                        <Copy className="w-3.5 h-3.5" />
                                                                                                    </button>
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        onClick={(e) => {
                                                                                                            e.stopPropagation()
                                                                                                            handleDeleteActivity(day.date, iIdx, item.description)
                                                                                                        }}
                                                                                                        className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-full transition-colors"
                                                                                                        title="Remove activity"
                                                                                                        aria-label="Remove activity"
                                                                                                    >
                                                                                                        <X className="w-3.5 h-3.5" />
                                                                                                    </button>
                                                                                                </>
                                                                                            )}
                                                                                        </div>
                                                                                    </div>
                                                                                </div>
                                                                            )
                                                                        })}
                                                                </div>
                                                                {(isAdminOrOwner || isUserGoing) && (
                                                                    <div className="flex justify-center pt-1">
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleOpenAddActivity(day.date)}
                                                                            className="text-xs font-bold text-indigo-600 hover:text-indigo-700 flex items-center gap-1 bg-indigo-50 px-4 py-2 rounded-full transition-colors border border-indigo-100 shadow-sm"
                                                                        >
                                                                            <Plus className="w-3.5 h-3.5" />
                                                                            Add Activity
                                                                        </button>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )
                                                        }
                                                    </div>
                                                )
                                            })}
                                        </>
                                    ) : (
                                        <div className="flex flex-col items-center justify-center py-12 text-center text-gray-500 bg-gray-50 rounded-lg border border-dashed border-gray-200">
                                            <List className="h-8 w-8 text-gray-300 mb-2" />
                                            <p className="text-sm font-medium">Your itinerary is empty.</p>
                                            <p className="text-xs text-gray-400 mt-1">
                                                Check &quot;Find Activities&quot; to add some fun!
                                            </p>
                                            {(isAdminOrOwner || isUserGoing) && (
                                                <button
                                                    onClick={() => handleOpenAddActivity(leg.start_date)}
                                                    className="mt-3 inline-flex items-center gap-1 text-[11px] sm:text-sm font-medium text-indigo-600 hover:text-indigo-700 hover:underline"
                                                >
                                                    <Plus className="w-4 h-4" />
                                                    Add an activity now
                                                </button>
                                            )}
                                        </div>
                                    )
                                )}
                            </div>
                        )}

                        {activitySearchOpen && (() => {
                            const primaryLodging =
                                leg.lodging?.find((l) => l.booked && (l.address || (typeof l.lat === 'number' && typeof l.lng === 'number'))) ||
                                leg.lodging?.find((l) => l.address || (typeof l.lat === 'number' && typeof l.lng === 'number'))
                            const originCoords =
                                typeof primaryLodging?.lat === 'number' && typeof primaryLodging?.lng === 'number'
                                    ? { lat: primaryLodging.lat, lng: primaryLodging.lng }
                                    : null

                            return (
                                <AddActivityModal
                                    isOpen={activitySearchOpen}
                                    onClose={() => {
                                        setActivitySearchOpen(false)
                                        setEditingActivity(null)
                                    }}
                                    tripId={tripId}
                                    legIndex={legIndex}
                                    startDate={leg.start_date}
                                    endDate={leg.end_date}
                                    locationName={leg.name}
                                    originAddress={primaryLodging?.address}
                                    originCoords={originCoords}
                                    availableActivities={availableActivitiesList}
                                    initialDate={modalInitialDate || leg.start_date}
                                    initialActivityData={initialActivityData}
                                />
                            )
                        })()}

                        {!!activityToDelete && (
                            <ConfirmationModal
                                isOpen={!!activityToDelete}
                                onClose={() => setActivityToDelete(null)}
                                onConfirm={handleConfirmDeleteActivity}
                                title="Remove Activity"
                                message={`Are you sure you want to remove "${activityToDelete?.description}" from the schedule?`}
                                confirmLabel="Remove"
                                isDestructive={true}
                                isLoading={isDeletingActivity}
                            />
                        )}

                        {viewingActivity && (() => {
                            const day = fullSchedule.find(d => d.date.split('T')[0] === viewingActivity.dayDate.split('T')[0])
                            const liveActivity = day?.activities[viewingActivity.index]
                            if (!liveActivity) return null

                            return (
                                <ActivityDetailsModal
                                    isOpen={!!viewingActivity}
                                    onClose={() => setViewingActivity(null)}
                                    tripId={tripId}
                                    legIndex={legIndex}
                                    date={viewingActivity.dayDate}
                                    activityIndex={viewingActivity.index}
                                    activity={liveActivity}
                                    participants={participants || []}
                                    userId={userId}
                                    isUserGoing={isUserGoing}
                                    isAdminOrOwner={isAdminOrOwner}
                                    initialTab={viewingActivity.initialTab}
                                    onChatRead={(readAtIso) => markLocalActivityChatRead(viewingActivity.dayDate, liveActivity, readAtIso)}
                                    onEdit={() => {
                                        setViewingActivity(null)
                                        handleEditActivity(viewingActivity.dayDate, viewingActivity.index, liveActivity)
                                    }}
                                />
                            )
                        })()}
                        {activeTab === 'lodging' && (
                            <div className="space-y-6 animate-in fade-in duration-300 slide-in-from-bottom-2">
                                <div className="flex items-center justify-between">
                                    <h4 className="text-sm font-medium text-gray-900">Where are you staying?</h4>
                                    <button
                                        onClick={() => {
                                            if (!isUserGoing && !isAdminOrOwner) {
                                                promptRsvp('RSVP to this trip first to add your lodging.')
                                                return
                                            }
                                            setSearchModalOpen(true)
                                        }}
                                        className={`text-xs font-medium flex items-center gap-1 px-3 py-1.5 rounded transition-colors ${!isUserGoing && !isAdminOrOwner
                                            ? 'text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100'
                                            : 'text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50'
                                            }`}
                                    >
                                        {!isUserGoing && !isAdminOrOwner ? (
                                            <>
                                                <Lock className="w-3.5 h-3.5" />
                                                RSVP to Add Lodging
                                            </>
                                        ) : (
                                            <>
                                                <Plus className="w-3.5 h-3.5" />
                                                Add My Lodging
                                            </>
                                        )}
                                    </button>
                                </div>

                                {leg.lodging && leg.lodging.length > 0 ? (
                                    <div className="space-y-6">
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                            {leg.lodging.map((l) => (
                                                <LodgingCard
                                                    key={l.id}
                                                    lodging={l}
                                                    tripId={tripId}
                                                    legIndex={legIndex}
                                                    isEditable={isEditable}
                                                    canManageBooking={canManageBooking}
                                                    currentUserId={userId}
                                                    participants={participants}
                                                    onUpdate={() => router.refresh()}
                                                />
                                            ))}
                                        </div>

                                        <LodgingMap
                                            lodging={leg.lodging}
                                            locationName={leg.name}
                                            apiKey={googleMapsApiKey}
                                        />
                                    </div>
                                ) : (
                                    <div className="bg-gray-50 rounded-lg p-8 text-center border border-dashed border-gray-200">
                                        <BedDouble className="h-8 w-8 text-gray-300 mx-auto mb-3" />
                                        <p className="text-sm text-gray-500 font-medium">No one has shared their lodging yet.</p>
                                        <button
                                            onClick={() => {
                                                if (!isUserGoing && !isAdminOrOwner) {
                                                    promptRsvp('RSVP to this trip first to add your lodging.')
                                                    return
                                                }
                                                setSearchModalOpen(true)
                                            }}
                                            className="mt-3 text-[11px] sm:text-sm text-indigo-600 font-medium hover:underline"
                                        >
                                            {!isUserGoing && !isAdminOrOwner
                                                ? 'RSVP to share where you\'re staying'
                                                : 'Let the squad know where you\'re staying'}
                                        </button>
                                    </div>
                                )}

                                {searchModalOpen && (
                                    <LodgingSearchModal
                                        isOpen={searchModalOpen}
                                        onClose={() => setSearchModalOpen(false)}
                                        locationName={leg.name}
                                        tripId={tripId}
                                        legIndex={legIndex}
                                        initialStartDate={leg.start_date}
                                        initialEndDate={leg.end_date}
                                        onAdd={() => router.refresh()}
                                    />
                                )}
                            </div>
                        )}

                        {activeTab === 'weather' && (
                            <div className="animate-in fade-in duration-300 slide-in-from-bottom-2">
                                <TripWeatherSection tripId={tripId} legIndex={legIndex} isLive={isLive} />
                            </div>
                        )}

                    </div>
                </div>
            )
            }
        </div >
    )
}
