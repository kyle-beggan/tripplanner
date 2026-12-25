'use client'

import { useEffect, useMemo, useState } from 'react'
import {
    format,
    startOfMonth,
    endOfMonth,
    startOfWeek,
    endOfWeek,
    eachDayOfInterval,
    addMonths,
    subMonths,
    addDays,
    subDays,
    isSameMonth,
    parseISO,
    isWithinInterval,
} from 'date-fns'
import {
    ChevronLeft,
    ChevronRight,
    PlaneLanding,
    PlaneTakeoff,
    Plus,
    MapPin,
    Maximize2,
    X,
    Clock,
    Check,
    Users,
    Navigation,
    Lock,
    Calendar,
    Globe,
    ExternalLink,
} from 'lucide-react'
import { triggerHaptic } from '@/lib/native'
import { getDirectionsUrl } from '@/lib/mobile-utils'

interface ScheduledActivity {
    time: string
    description: string
    estimated_cost?: number
    location_name?: string
    venmo_link?: string
    url?: string
    participants?: string[]
    creator_id?: string
}

interface DailySchedule {
    date: string
    activities: ScheduledActivity[]
}

interface TripLeg {
    name: string
    start_date: string | null
    end_date: string | null
    activities: string[]
    schedule?: DailySchedule[]
}

interface TripCalendarProps {
    leg: TripLeg
    participants?: any[]
    userId?: string
    isAdminOrOwner: boolean
    isUserGoing: boolean
    onActivityClick: (dayDate: string, index: number, activity: ScheduledActivity) => void
    onAddActivityClick: (dayDate: string) => void
}

function formatTime12h(timeStr: string) {
    const [h, m] = (timeStr || '09:00').split(':')
    const hour = parseInt(h, 10)
    if (Number.isNaN(hour)) return timeStr
    const ampm = hour >= 12 ? 'PM' : 'AM'
    const displayHour = hour > 12 ? hour - 12 : hour === 0 ? 12 : hour
    return `${displayHour}:${m || '00'} ${ampm}`
}

export default function TripCalendar({
    leg,
    participants = [],
    userId,
    isAdminOrOwner,
    isUserGoing,
    onActivityClick,
    onAddActivityClick,
}: TripCalendarProps) {
    const [currentMonth, setCurrentMonth] = useState<Date>(() => {
        if (leg.start_date) {
            try {
                return parseISO(leg.start_date)
            } catch {
                return new Date()
            }
        }
        return new Date()
    })

    const [selectedDayStr, setSelectedDayStr] = useState<string | null>(null)

    const prevMonth = () => setCurrentMonth(subMonths(currentMonth, 1))
    const nextMonth = () => setCurrentMonth(addMonths(currentMonth, 1))

    // Close day modal on Escape
    useEffect(() => {
        if (!selectedDayStr) return
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setSelectedDayStr(null)
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [selectedDayStr])

    // Parse trip interval for highlighting days in range
    const tripInterval = useMemo(() => {
        if (!leg.start_date || !leg.end_date) return null
        try {
            const start = parseISO(leg.start_date)
            const end = parseISO(leg.end_date)
            return { start, end }
        } catch {
            return null
        }
    }, [leg.start_date, leg.end_date])

    // Participant lookup by user_id for displaying names/avatars in day modal
    const participantMap = useMemo(() => {
        const map = new Map<string, any>()
        for (const p of participants) {
            if (p.user_id) map.set(p.user_id, p)
        }
        return map
    }, [participants])

    // Organize arrivals and departures by date string (YYYY-MM-DD)
    const participantEvents = useMemo(() => {
        const events: Record<string, { arrivals: any[]; departures: any[] }> = {}

        participants.forEach((p) => {
            if (p.status !== 'going') return

            const fullName = p.profile?.full_name || p.profile?.username || 'Guest'
            const firstName = fullName.split(' ')[0]
            const avatar = p.profile?.avatar_url
            const initial = firstName.charAt(0).toUpperCase()

            const info = { name: firstName, fullName, avatar, initial }

            if (p.arrival_date) {
                const arrDateStr = p.arrival_date.split('T')[0]
                if (!events[arrDateStr]) events[arrDateStr] = { arrivals: [], departures: [] }
                events[arrDateStr].arrivals.push(info)
            }

            if (p.departure_date) {
                const depDateStr = p.departure_date.split('T')[0]
                if (!events[depDateStr]) events[depDateStr] = { arrivals: [], departures: [] }
                events[depDateStr].departures.push(info)
            }
        })

        return events
    }, [participants])

    // Index schedule by YYYY-MM-DD for O(1) lookup per calendar cell
    const scheduleByDate = useMemo(() => {
        const map = new Map<string, DailySchedule>()
        for (const s of leg.schedule || []) {
            const key = s.date.split('T')[0]
            const existing = map.get(key)
            if (!existing || (existing.activities.length === 0 && s.activities.length > 0)) {
                map.set(key, s)
            }
        }
        return map
    }, [leg.schedule])

    // Generate month calendar grid
    const calendarGrid = useMemo(() => {
        const startOfCurMonth = startOfMonth(currentMonth)
        const endOfCurMonth = endOfMonth(currentMonth)
        const startOfGrid = startOfWeek(startOfCurMonth)
        const endOfGrid = endOfWeek(endOfCurMonth)

        return eachDayOfInterval({ start: startOfGrid, end: endOfGrid })
    }, [currentMonth])

    const todayStr = format(new Date(), 'yyyy-MM-dd')
    const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

    const openDayModal = (dateStr: string) => {
        void triggerHaptic('light')
        setSelectedDayStr(dateStr)
    }

    const shiftSelectedDay = (delta: number) => {
        if (!selectedDayStr) return
        void triggerHaptic('light')
        try {
            const current = parseISO(selectedDayStr)
            const next = delta > 0 ? addDays(current, delta) : subDays(current, Math.abs(delta))
            setSelectedDayStr(format(next, 'yyyy-MM-dd'))
            if (!isSameMonth(next, currentMonth)) {
                setCurrentMonth(next)
            }
        } catch {
            // Ignore
        }
    }

    const selectedDaySchedule = selectedDayStr ? scheduleByDate.get(selectedDayStr) : null
    const selectedDayActivities = useMemo(() => {
        const raw = selectedDaySchedule?.activities || []
        return raw
            .map((activity, originalIndex) => ({ activity, originalIndex }))
            .sort((a, b) => (a.activity.time || '').localeCompare(b.activity.time || ''))
    }, [selectedDaySchedule])

    const selectedTravelEvents = selectedDayStr
        ? participantEvents[selectedDayStr] || { arrivals: [], departures: [] }
        : { arrivals: [], departures: [] }

    const selectedDayLabel = useMemo(() => {
        if (!selectedDayStr) return ''
        try {
            return format(parseISO(selectedDayStr), 'EEEE, MMMM d, yyyy')
        } catch {
            return selectedDayStr
        }
    }, [selectedDayStr])

    return (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden animate-in fade-in duration-300">
            {/* Calendar Controls */}
            <div className="flex items-center justify-between p-4 sm:p-6 border-b border-gray-50">
                <div>
                    <h3 className="text-base sm:text-lg font-bold text-gray-900 capitalize">
                        {format(currentMonth, 'MMMM yyyy')}
                    </h3>
                    <p className="text-[11px] text-gray-400 mt-0.5">
                        Tap any day to view its full schedule
                    </p>
                </div>
                <div className="flex gap-2">
                    <button
                        type="button"
                        onClick={prevMonth}
                        className="p-2 text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 active:scale-95 rounded-lg border border-gray-100 transition-all"
                        aria-label="Previous Month"
                    >
                        <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                        type="button"
                        onClick={nextMonth}
                        className="p-2 text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 active:scale-95 rounded-lg border border-gray-100 transition-all"
                        aria-label="Next Month"
                    >
                        <ChevronRight className="h-4 w-4" />
                    </button>
                </div>
            </div>

            {/* Weekdays Grid Header */}
            <div className="grid grid-cols-7 border-b border-gray-50 text-center bg-gray-50/50">
                {weekDays.map((day, index) => (
                    <div key={index} className="py-2 text-[10px] sm:text-xs font-bold text-gray-400 uppercase tracking-wider">
                        {day}
                    </div>
                ))}
            </div>

            {/* Calendar Days Grid */}
            <div className="grid grid-cols-7 grid-flow-row divide-x divide-y divide-gray-100 border-b border-gray-100">
                {calendarGrid.map((day, dayIdx) => {
                    const dateStr = format(day, 'yyyy-MM-dd')
                    const isCurMonth = isSameMonth(day, currentMonth)
                    const isToday = dateStr === todayStr
                    const isTripDay = Boolean(tripInterval && isWithinInterval(day, tripInterval))

                    // Find activities for this day (O(1))
                    const daySchedule = scheduleByDate.get(dateStr)
                    const dayActivities = daySchedule?.activities || []

                    // Find participant arrivals / departures
                    const travelEvents = participantEvents[dateStr] || { arrivals: [], departures: [] }
                    const hasContent =
                        dayActivities.length > 0 ||
                        travelEvents.arrivals.length > 0 ||
                        travelEvents.departures.length > 0

                    return (
                        <div
                            key={dayIdx}
                            className={`min-h-[110px] sm:min-h-[130px] flex flex-col justify-between p-1.5 sm:p-2.5 transition-colors relative group ${
                                isCurMonth ? 'bg-white' : 'bg-gray-50/35 text-gray-400'
                            } ${
                                isTripDay && isCurMonth ? 'bg-indigo-50/15 border-indigo-100/30' : ''
                            }`}
                        >
                            {/* Day Header Row */}
                            <div className="flex items-center justify-between gap-0.5 mb-1.5">
                                <button
                                    type="button"
                                    onClick={() => openDayModal(dateStr)}
                                    title={`View schedule for ${format(day, 'MMM d')}`}
                                    aria-label={`View schedule for ${format(day, 'MMMM d')}`}
                                    className={`text-xs sm:text-sm font-bold flex items-center justify-center rounded-full w-6 h-6 transition-all cursor-pointer ${
                                        isToday
                                            ? 'bg-indigo-600 text-white shadow-sm ring-4 ring-indigo-50 hover:bg-indigo-700'
                                            : isCurMonth
                                                ? 'text-gray-900 hover:bg-indigo-100 hover:text-indigo-700'
                                                : 'text-gray-400 hover:bg-gray-200/70'
                                    }`}
                                >
                                    {format(day, 'd')}
                                </button>

                                <div className="flex items-center gap-0.5">
                                    {/* View Day Schedule Button */}
                                    {(isTripDay || hasContent) && (
                                        <button
                                            type="button"
                                            onClick={() => openDayModal(dateStr)}
                                            className="p-1 text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 rounded transition-colors"
                                            title={`View full schedule for ${format(day, 'MMM d')}`}
                                            aria-label={`View full schedule for ${format(day, 'MMMM d')}`}
                                        >
                                            <Maximize2 className="h-3 w-3" />
                                        </button>
                                    )}

                                    {/* Quick Add Button (inside active month, inside trip days, and for members) */}
                                    {isCurMonth && isTripDay && (isAdminOrOwner || isUserGoing) && (
                                        <button
                                            type="button"
                                            onClick={() => onAddActivityClick(dateStr)}
                                            className="hidden sm:inline-flex opacity-0 group-hover:opacity-100 transition-opacity p-1 text-indigo-600 hover:text-white bg-indigo-50 hover:bg-indigo-600 rounded shadow-sm border border-indigo-100/50"
                                            title={`Add activity on ${format(day, 'MMM d')}`}
                                        >
                                            <Plus className="h-3 w-3" />
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Cell Content Area */}
                            <div className="flex-1 flex flex-col gap-1 overflow-y-auto max-h-[80px] sm:max-h-[100px] no-scrollbar">
                                {/* Travel Events (Arrivals/Departures) */}
                                {(travelEvents.arrivals.length > 0 || travelEvents.departures.length > 0) && (
                                    <div className="flex flex-col gap-1">
                                        {/* Arrivals */}
                                        {travelEvents.arrivals.map((arrival, idx) => (
                                            <button
                                                type="button"
                                                key={`arr-${idx}`}
                                                onClick={() => openDayModal(dateStr)}
                                                className="w-full text-left bg-emerald-50 text-emerald-700 border border-emerald-100/60 rounded px-1 py-0.5 text-[9px] font-semibold flex items-center gap-1 shadow-sm leading-none hover:bg-emerald-100 transition-colors"
                                            >
                                                <PlaneLanding className="h-2.5 w-2.5 flex-shrink-0 text-emerald-600" />
                                                {arrival.avatar ? (
                                                    <>
                                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                                        <img
                                                            src={arrival.avatar}
                                                            alt={arrival.name}
                                                            width={14}
                                                            height={14}
                                                            loading="lazy"
                                                            decoding="async"
                                                            className="w-3.5 h-3.5 rounded-full object-cover flex-shrink-0 ring-1 ring-white"
                                                        />
                                                    </>
                                                ) : (
                                                    <span className="w-3.5 h-3.5 rounded-full bg-emerald-200 text-emerald-800 text-[8px] flex items-center justify-center font-bold flex-shrink-0">
                                                        {arrival.initial}
                                                    </span>
                                                )}
                                                <span className="hidden md:inline truncate">{arrival.name} Arrives</span>
                                                <span className="inline md:hidden truncate font-bold text-[8px]">{arrival.initial} 🛬</span>
                                            </button>
                                        ))}

                                        {/* Departures */}
                                        {travelEvents.departures.map((departure, idx) => (
                                            <button
                                                type="button"
                                                key={`dep-${idx}`}
                                                onClick={() => openDayModal(dateStr)}
                                                className="w-full text-left bg-rose-50 text-rose-700 border border-rose-100/60 rounded px-1 py-0.5 text-[9px] font-semibold flex items-center gap-1 shadow-sm leading-none hover:bg-rose-100 transition-colors"
                                            >
                                                <PlaneTakeoff className="h-2.5 w-2.5 flex-shrink-0 text-rose-600" />
                                                {departure.avatar ? (
                                                    <>
                                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                                        <img
                                                            src={departure.avatar}
                                                            alt={departure.name}
                                                            width={14}
                                                            height={14}
                                                            loading="lazy"
                                                            decoding="async"
                                                            className="w-3.5 h-3.5 rounded-full object-cover flex-shrink-0 ring-1 ring-white"
                                                        />
                                                    </>
                                                ) : (
                                                    <span className="w-3.5 h-3.5 rounded-full bg-rose-200 text-rose-800 text-[8px] flex items-center justify-center font-bold flex-shrink-0">
                                                        {departure.initial}
                                                    </span>
                                                )}
                                                <span className="hidden md:inline truncate">{departure.name} Departs</span>
                                                <span className="inline md:hidden truncate font-bold text-[8px]">{departure.initial} 🛫</span>
                                            </button>
                                        ))}
                                    </div>
                                )}

                                {/* Activities List */}
                                {dayActivities.map((act, actIdx) => {
                                    const isParticipating = userId && act.participants?.includes(userId)
                                    return (
                                        <button
                                            type="button"
                                            key={actIdx}
                                            onClick={() => onActivityClick(dateStr, actIdx, act)}
                                            className={`w-full text-left p-1 rounded border shadow-sm transition-all hover:shadow hover:scale-[1.01] flex flex-col gap-0.5 overflow-hidden ${
                                                isParticipating
                                                    ? 'bg-green-50/60 hover:bg-green-100/80 border-green-100/80 border-l-2 border-l-green-500 pl-1'
                                                    : 'bg-white hover:bg-indigo-50/50 border-gray-100 hover:border-indigo-100'
                                            }`}
                                        >
                                            <div className="flex items-center justify-between w-full">
                                                <span className="text-[8px] sm:text-[9px] font-bold text-indigo-500 tabular-nums leading-none">
                                                    {formatTime12h(act.time)}
                                                </span>
                                            </div>
                                            <span className="text-[10px] font-bold text-gray-800 truncate leading-tight">
                                                {act.description}
                                            </span>
                                            {act.location_name && (
                                                <span className="text-[8px] text-gray-500 truncate flex items-center gap-0.5 leading-none">
                                                    <MapPin className="h-2 w-2 text-gray-400 flex-shrink-0" />
                                                    {act.location_name}
                                                </span>
                                            )}
                                        </button>
                                    )
                                })}
                            </div>
                        </div>
                    )
                })}
            </div>

            {/* Day Schedule Details Modal */}
            {selectedDayStr && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
                    {/* Backdrop */}
                    <div
                        className="absolute inset-0 bg-gray-900/60 backdrop-blur-sm transition-opacity"
                        onClick={() => setSelectedDayStr(null)}
                    />

                    {/* Modal Panel */}
                    <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden ring-1 ring-black/5 animate-in fade-in zoom-in-95 duration-200">
                        {/* Modal Header */}
                        <div className="px-5 py-4 border-b border-gray-100 bg-white flex items-center justify-between gap-3">
                            <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                    <Calendar className="h-4 w-4 text-indigo-600 shrink-0" />
                                    <h3 className="text-base sm:text-lg font-bold text-gray-900 truncate">
                                        {selectedDayLabel}
                                    </h3>
                                    {selectedDayStr === todayStr && (
                                        <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700 uppercase">
                                            Today
                                        </span>
                                    )}
                                </div>
                                {leg.name && (
                                    <p className="text-xs text-gray-500 mt-0.5 truncate">{leg.name}</p>
                                )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => shiftSelectedDay(-1)}
                                    aria-label="Previous day"
                                    title="Previous day"
                                    className="p-1.5 text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                                >
                                    <ChevronLeft className="h-4 w-4" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => shiftSelectedDay(1)}
                                    aria-label="Next day"
                                    title="Next day"
                                    className="p-1.5 text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                                >
                                    <ChevronRight className="h-4 w-4" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setSelectedDayStr(null)}
                                    aria-label="Close day schedule"
                                    className="p-1.5 ml-1 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-colors"
                                >
                                    <X className="h-5 w-5" />
                                </button>
                            </div>
                        </div>

                        {/* Modal Body */}
                        <div className="flex-1 overflow-y-auto p-5 space-y-5">
                            {/* Arrivals & Departures */}
                            {(selectedTravelEvents.arrivals.length > 0 ||
                                selectedTravelEvents.departures.length > 0) && (
                                <div className="space-y-2">
                                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                                        Arrivals &amp; Departures
                                    </h4>
                                    <div className="flex flex-wrap gap-2">
                                        {selectedTravelEvents.arrivals.map((arrival, idx) => (
                                            <div
                                                key={`modal-arr-${idx}`}
                                                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-800"
                                            >
                                                <PlaneLanding className="h-3.5 w-3.5 text-emerald-600" />
                                                <span>{arrival.fullName} arrives</span>
                                            </div>
                                        ))}
                                        {selectedTravelEvents.departures.map((departure, idx) => (
                                            <div
                                                key={`modal-dep-${idx}`}
                                                className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 border border-rose-200 px-3 py-1 text-xs font-semibold text-rose-800"
                                            >
                                                <PlaneTakeoff className="h-3.5 w-3.5 text-rose-600" />
                                                <span>{departure.fullName} departs</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Scheduled Activities */}
                            <div className="space-y-3">
                                <div className="flex items-center justify-between">
                                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                                        Scheduled Activities ({selectedDayActivities.length})
                                    </h4>
                                </div>

                                {selectedDayActivities.length === 0 ? (
                                    <div className="rounded-xl border-2 border-dashed border-gray-200 bg-gray-50/70 py-10 px-6 text-center">
                                        <Clock className="h-7 w-7 text-gray-300 mx-auto mb-2" />
                                        <p className="text-sm font-semibold text-gray-700">
                                            No activities scheduled for this day
                                        </p>
                                        <p className="text-xs text-gray-500 mt-1">
                                            {isAdminOrOwner || isUserGoing
                                                ? 'Add an activity below to start building out this day.'
                                                : 'RSVP to this trip to add or register for activities.'}
                                        </p>
                                    </div>
                                ) : (
                                    <div className="space-y-2.5">
                                        {selectedDayActivities.map(({ activity, originalIndex }) => {
                                            const isParticipating = Boolean(
                                                userId && activity.participants?.includes(userId)
                                            )
                                            const committedCount = activity.participants?.length || 0

                                            return (
                                                <div
                                                    key={originalIndex}
                                                    onClick={() => {
                                                        const targetDate = selectedDayStr
                                                        setSelectedDayStr(null)
                                                        onActivityClick(targetDate, originalIndex, activity)
                                                    }}
                                                    className={`rounded-xl border p-3.5 cursor-pointer transition-all hover:shadow-md ${
                                                        isParticipating
                                                            ? 'bg-green-50/70 border-green-200 hover:bg-green-50'
                                                            : 'bg-white border-gray-200 hover:border-indigo-200 hover:bg-indigo-50/20'
                                                    }`}
                                                >
                                                    <div className="flex items-start justify-between gap-3">
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex flex-wrap items-center gap-2">
                                                                <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-bold text-indigo-700 tabular-nums">
                                                                    <Clock className="h-3 w-3" />
                                                                    {formatTime12h(activity.time)}
                                                                </span>
                                                                {isParticipating && (
                                                                    <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-bold text-green-700 border border-green-200">
                                                                        <Check className="h-3 w-3" />
                                                                        Going
                                                                    </span>
                                                                )}
                                                                {activity.estimated_cost && activity.estimated_cost > 0 ? (
                                                                    <span className="rounded-md bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-700">
                                                                        ${activity.estimated_cost}
                                                                    </span>
                                                                ) : null}
                                                            </div>

                                                            <p className="mt-1.5 text-sm font-bold text-gray-900">
                                                                {activity.description}
                                                            </p>

                                                            {(activity.location_name || activity.url) && (
                                                                <div className="mt-1.5 flex flex-wrap items-center gap-2.5 text-xs text-gray-600">
                                                                    {activity.location_name && (
                                                                        <>
                                                                            <span className="inline-flex items-center gap-1 min-w-0">
                                                                                <MapPin className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                                                                                <span className="truncate">{activity.location_name}</span>
                                                                            </span>
                                                                            <a
                                                                                href={getDirectionsUrl({
                                                                                    address: activity.location_name,
                                                                                })}
                                                                                target="_blank"
                                                                                rel="noopener noreferrer"
                                                                                onClick={(e) => {
                                                                                    e.stopPropagation()
                                                                                    void triggerHaptic('light')
                                                                                }}
                                                                                className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:text-indigo-800 hover:underline shrink-0"
                                                                            >
                                                                                <Navigation className="h-3 w-3" />
                                                                                Directions
                                                                            </a>
                                                                        </>
                                                                    )}
                                                                    {activity.url && (
                                                                        <a
                                                                            href={activity.url}
                                                                            target="_blank"
                                                                            rel="noopener noreferrer"
                                                                            onClick={(e) => {
                                                                                e.stopPropagation()
                                                                                void triggerHaptic('light')
                                                                            }}
                                                                            className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:text-blue-800 hover:underline shrink-0"
                                                                        >
                                                                            <Globe className="h-3 w-3" />
                                                                            Website
                                                                            <ExternalLink className="h-2.5 w-2.5" />
                                                                        </a>
                                                                    )}
                                                                </div>
                                                            )}

                                                            {committedCount > 0 && (
                                                                <div className="mt-2.5 flex items-center gap-2">
                                                                    <div className="flex -space-x-1.5">
                                                                        {(activity.participants || [])
                                                                            .slice(0, 5)
                                                                            .map((pId) => {
                                                                                const p = participantMap.get(pId)
                                                                                if (!p) return null
                                                                                const name =
                                                                                    p.profile?.full_name ||
                                                                                    p.profile?.username ||
                                                                                    'Guest'
                                                                                return p.profile?.avatar_url ? (
                                                                                    // eslint-disable-next-line @next/next/no-img-element
                                                                                    <img
                                                                                        key={pId}
                                                                                        src={p.profile.avatar_url}
                                                                                        alt={name}
                                                                                        title={name}
                                                                                        width={20}
                                                                                        height={20}
                                                                                        className="h-5 w-5 rounded-full object-cover ring-2 ring-white"
                                                                                    />
                                                                                ) : (
                                                                                    <span
                                                                                        key={pId}
                                                                                        title={name}
                                                                                        className="h-5 w-5 rounded-full bg-indigo-100 text-indigo-700 ring-2 ring-white flex items-center justify-center text-[9px] font-bold"
                                                                                    >
                                                                                        {name.charAt(0).toUpperCase()}
                                                                                    </span>
                                                                                )
                                                                            })}
                                                                    </div>
                                                                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-gray-500">
                                                                        <Users className="h-3 w-3" />
                                                                        {committedCount} going
                                                                    </span>
                                                                </div>
                                                            )}
                                                        </div>

                                                        <span className="text-[11px] font-semibold text-indigo-600 shrink-0 self-center">
                                                            Details →
                                                        </span>
                                                    </div>
                                                </div>
                                            )
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Modal Footer */}
                        <div className="px-5 py-3.5 border-t border-gray-100 bg-gray-50 flex flex-wrap items-center justify-between gap-2">
                            {isAdminOrOwner || isUserGoing ? (
                                <button
                                    type="button"
                                    onClick={() => {
                                        const targetDate = selectedDayStr
                                        setSelectedDayStr(null)
                                        onAddActivityClick(targetDate)
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 active:scale-95 transition-all"
                                >
                                    <Plus className="h-4 w-4" />
                                    Add Activity
                                </button>
                            ) : userId ? (
                                <button
                                    type="button"
                                    onClick={() => {
                                        void triggerHaptic('light')
                                        setSelectedDayStr(null)
                                        window.dispatchEvent(new CustomEvent('open-rsvp-modal'))
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2 text-xs sm:text-sm font-semibold text-amber-800 hover:bg-amber-100 active:scale-95 transition-all"
                                >
                                    <Lock className="h-4 w-4" />
                                    RSVP to Join Activities
                                </button>
                            ) : (
                                <div />
                            )}

                            <button
                                type="button"
                                onClick={() => setSelectedDayStr(null)}
                                className="rounded-lg bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-gray-700 shadow-sm ring-1 ring-inset ring-gray-300 hover:bg-gray-50 transition-colors"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
