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
    const todayStr = format(new Date(), 'yyyy-MM-dd')

    const initialFocusDateStr = useMemo(() => {
        if (leg.start_date && leg.end_date) {
            const s = leg.start_date.split('T')[0]
            const e = leg.end_date.split('T')[0]
            if (todayStr >= s && todayStr <= e) return todayStr
            return s
        }
        return leg.start_date ? leg.start_date.split('T')[0] : todayStr
    }, [leg.start_date, leg.end_date, todayStr])

    const [currentMonth, setCurrentMonth] = useState<Date>(() => {
        try {
            return parseISO(initialFocusDateStr)
        } catch {
            return new Date()
        }
    })

    // Mobile inline selected day (always visible below the compact iOS dot-grid)
    const [activeMobileDayStr, setActiveMobileDayStr] = useState<string>(initialFocusDateStr)
    // Full-detail Day Schedule Modal (triggered from mobile "Expand" or any desktop day button)
    const [modalDayStr, setModalDayStr] = useState<string | null>(null)

    const prevMonth = () => {
        void triggerHaptic('light')
        setCurrentMonth(subMonths(currentMonth, 1))
    }
    const nextMonth = () => {
        void triggerHaptic('light')
        setCurrentMonth(addMonths(currentMonth, 1))
    }

    useEffect(() => {
        if (!modalDayStr) return
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setModalDayStr(null)
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [modalDayStr])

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

    const participantMap = useMemo(() => {
        const map = new Map<string, any>()
        for (const p of participants) {
            if (p.user_id) map.set(p.user_id, p)
        }
        return map
    }, [participants])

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

    const calendarGrid = useMemo(() => {
        const startOfCurMonth = startOfMonth(currentMonth)
        const endOfCurMonth = endOfMonth(currentMonth)
        const startOfGrid = startOfWeek(startOfCurMonth)
        const endOfGrid = endOfWeek(endOfCurMonth)

        return eachDayOfInterval({ start: startOfGrid, end: endOfGrid })
    }, [currentMonth])

    const weekDaysShort = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
    const weekDaysFull = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

    const openDayModal = (dateStr: string) => {
        void triggerHaptic('light')
        setActiveMobileDayStr(dateStr)
        setModalDayStr(dateStr)
    }

    const shiftDay = (baseStr: string, delta: number, updateModal: boolean) => {
        void triggerHaptic('light')
        try {
            const current = parseISO(baseStr)
            const next = delta > 0 ? addDays(current, delta) : subDays(current, Math.abs(delta))
            const nextStr = format(next, 'yyyy-MM-dd')
            setActiveMobileDayStr(nextStr)
            if (updateModal) setModalDayStr(nextStr)
            if (!isSameMonth(next, currentMonth)) {
                setCurrentMonth(next)
            }
        } catch {
            // Ignore
        }
    }

    const getSortedDayActivities = (dateStr: string) => {
        const raw = scheduleByDate.get(dateStr)?.activities || []
        return raw
            .map((activity, originalIndex) => ({ activity, originalIndex }))
            .sort((a, b) => (a.activity.time || '').localeCompare(b.activity.time || ''))
    }

    const formatDayHeading = (dateStr: string, pattern = 'EEEE, MMM d') => {
        try {
            return format(parseISO(dateStr), pattern)
        } catch {
            return dateStr
        }
    }

    const mobileDayActivities = useMemo(
        () => getSortedDayActivities(activeMobileDayStr),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [activeMobileDayStr, scheduleByDate]
    )
    const mobileTravelEvents = participantEvents[activeMobileDayStr] || { arrivals: [], departures: [] }

    const modalDayActivities = useMemo(
        () => (modalDayStr ? getSortedDayActivities(modalDayStr) : []),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [modalDayStr, scheduleByDate]
    )
    const modalTravelEvents = modalDayStr
        ? participantEvents[modalDayStr] || { arrivals: [], departures: [] }
        : { arrivals: [], departures: [] }

    const renderDayContent = (
        dateStr: string,
        activities: Array<{ activity: ScheduledActivity; originalIndex: number }>,
        travelEvents: { arrivals: any[]; departures: any[] },
        closeModalOnActivityClick: boolean
    ) => (
        <div className="space-y-4">
            {/* Arrivals & Departures */}
            {(travelEvents.arrivals.length > 0 || travelEvents.departures.length > 0) && (
                <div className="space-y-2">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                        Arrivals &amp; Departures
                    </h4>
                    <div className="flex flex-wrap gap-1.5">
                        {travelEvents.arrivals.map((arrival, idx) => (
                            <div
                                key={`arr-pill-${idx}`}
                                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-semibold text-emerald-800"
                            >
                                <PlaneLanding className="h-3.5 w-3.5 text-emerald-600" />
                                <span>{arrival.fullName} arrives</span>
                            </div>
                        ))}
                        {travelEvents.departures.map((departure, idx) => (
                            <div
                                key={`dep-pill-${idx}`}
                                className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-800"
                            >
                                <PlaneTakeoff className="h-3.5 w-3.5 text-rose-600" />
                                <span>{departure.fullName} departs</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Scheduled Activities */}
            <div className="space-y-2.5">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                    Scheduled Activities ({activities.length})
                </h4>

                {activities.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-gray-200 bg-gray-50/70 py-8 px-5 text-center">
                        <Clock className="h-6 w-6 text-gray-300 mx-auto mb-1.5" />
                        <p className="text-sm font-semibold text-gray-700">No activities scheduled</p>
                        <p className="text-xs text-gray-500 mt-0.5">
                            {isAdminOrOwner || isUserGoing
                                ? 'Tap Add Activity to plan something for this day.'
                                : 'RSVP to this trip to add or register for activities.'}
                        </p>
                    </div>
                ) : (
                    <div className="space-y-2.5">
                        {activities.map(({ activity, originalIndex }) => {
                            const isParticipating = Boolean(
                                userId && activity.participants?.includes(userId)
                            )
                            const committedCount = activity.participants?.length || 0

                            return (
                                <div
                                    key={originalIndex}
                                    onClick={() => {
                                        void triggerHaptic('light')
                                        if (closeModalOnActivityClick) setModalDayStr(null)
                                        onActivityClick(dateStr, originalIndex, activity)
                                    }}
                                    className={`rounded-2xl border p-3.5 cursor-pointer transition-all active:scale-[0.99] hover:shadow-md ${
                                        isParticipating
                                            ? 'bg-green-50/70 border-green-200 hover:bg-green-50'
                                            : 'bg-white border-gray-200 hover:border-indigo-200'
                                    }`}
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-center gap-1.5">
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
                                                                <span className="truncate max-w-[200px] sm:max-w-xs">
                                                                    {activity.location_name}
                                                                </span>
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

                                        <span className="text-xs font-semibold text-indigo-600 shrink-0 self-center">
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
    )

    return (
        <div className="space-y-4 animate-in fade-in duration-300">
            <div className="bg-white rounded-2xl border border-gray-200/80 shadow-xs overflow-hidden">
                {/* Month Header Controls */}
                <div className="flex items-center justify-between px-4 py-3.5 sm:px-6 sm:py-5 border-b border-gray-100">
                    <div>
                        <h3 className="text-base sm:text-lg font-extrabold text-gray-900 capitalize">
                            {format(currentMonth, 'MMMM yyyy')}
                        </h3>
                        <p className="text-[11px] text-gray-400 mt-0.5">
                            Tap any date to inspect its schedule
                        </p>
                    </div>
                    <div className="flex gap-1.5">
                        <button
                            type="button"
                            onClick={prevMonth}
                            className="p-2 text-gray-600 hover:text-indigo-600 hover:bg-indigo-50 active:scale-95 rounded-xl border border-gray-200/80 transition-all"
                            aria-label="Previous Month"
                        >
                            <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            onClick={nextMonth}
                            className="p-2 text-gray-600 hover:text-indigo-600 hover:bg-indigo-50 active:scale-95 rounded-xl border border-gray-200/80 transition-all"
                            aria-label="Next Month"
                        >
                            <ChevronRight className="h-4 w-4" />
                        </button>
                    </div>
                </div>

                {/* ================= MOBILE NATIVE iOS DOT CALENDAR (< md) ================= */}
                <div className="md:hidden">
                    <div className="grid grid-cols-7 text-center py-2 border-b border-gray-100 bg-gray-50/50">
                        {weekDaysShort.map((d, idx) => (
                            <div key={idx} className="text-[11px] font-bold text-gray-400">
                                {d}
                            </div>
                        ))}
                    </div>

                    <div className="grid grid-cols-7 gap-y-1 p-2">
                        {calendarGrid.map((day, dayIdx) => {
                            const dateStr = format(day, 'yyyy-MM-dd')
                            const isCurMonth = isSameMonth(day, currentMonth)
                            const isToday = dateStr === todayStr
                            const isSelected = dateStr === activeMobileDayStr
                            const isTripDay = Boolean(tripInterval && isWithinInterval(day, tripInterval))

                            const dayActivities = scheduleByDate.get(dateStr)?.activities || []
                            const travelEvents = participantEvents[dateStr] || { arrivals: [], departures: [] }
                            const hasGoingActivity = Boolean(
                                userId && dayActivities.some((a) => a.participants?.includes(userId))
                            )
                            const hasAnyActivity = dayActivities.length > 0
                            const hasArrival = travelEvents.arrivals.length > 0
                            const hasDeparture = travelEvents.departures.length > 0

                            return (
                                <button
                                    key={dayIdx}
                                    type="button"
                                    onClick={() => {
                                        void triggerHaptic('light')
                                        setActiveMobileDayStr(dateStr)
                                    }}
                                    className={`flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-all active:scale-95 ${
                                        isSelected
                                            ? 'bg-indigo-600 text-white shadow-sm'
                                            : isTripDay && isCurMonth
                                                ? 'bg-indigo-50/70 text-gray-900 hover:bg-indigo-100/70'
                                                : isCurMonth
                                                    ? 'text-gray-800 hover:bg-gray-100/80'
                                                    : 'text-gray-300'
                                    }`}
                                >
                                    <span
                                        className={`text-sm font-bold leading-none flex items-center justify-center w-7 h-7 rounded-full ${
                                            isToday && !isSelected
                                                ? 'ring-2 ring-indigo-500 text-indigo-700'
                                                : ''
                                        }`}
                                    >
                                        {format(day, 'd')}
                                    </span>

                                    {/* Clean native dot indicators */}
                                    <div className="flex items-center justify-center gap-1 h-2 mt-0.5">
                                        {hasAnyActivity && (
                                            <span
                                                className={`h-1.5 w-1.5 rounded-full ${
                                                    isSelected
                                                        ? 'bg-white'
                                                        : hasGoingActivity
                                                            ? 'bg-green-500'
                                                            : 'bg-indigo-500'
                                                }`}
                                            />
                                        )}
                                        {hasArrival && (
                                            <span
                                                className={`h-1.5 w-1.5 rounded-full ${
                                                    isSelected ? 'bg-emerald-200' : 'bg-emerald-500'
                                                }`}
                                            />
                                        )}
                                        {hasDeparture && (
                                            <span
                                                className={`h-1.5 w-1.5 rounded-full ${
                                                    isSelected ? 'bg-rose-200' : 'bg-rose-500'
                                                }`}
                                            />
                                        )}
                                    </div>
                                </button>
                            )
                        })}
                    </div>

                    {/* Dot Legend */}
                    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4 py-2 border-t border-gray-100 bg-gray-50/60 text-[10px] font-semibold text-gray-500">
                        <span className="inline-flex items-center gap-1">
                            <span className="h-2 w-2 rounded-full bg-indigo-500" /> Activity
                        </span>
                        <span className="inline-flex items-center gap-1">
                            <span className="h-2 w-2 rounded-full bg-green-500" /> Going
                        </span>
                        <span className="inline-flex items-center gap-1">
                            <span className="h-2 w-2 rounded-full bg-emerald-500" /> Arrival
                        </span>
                        <span className="inline-flex items-center gap-1">
                            <span className="h-2 w-2 rounded-full bg-rose-500" /> Departure
                        </span>
                    </div>
                </div>

                {/* ================= DESKTOP SPACIOUS MONTH GRID (md+) ================= */}
                <div className="hidden md:block">
                    <div className="grid grid-cols-7 border-b border-gray-100 text-center bg-gray-50/50">
                        {weekDaysFull.map((day, index) => (
                            <div key={index} className="py-2 text-xs font-bold text-gray-400 uppercase tracking-wider">
                                {day}
                            </div>
                        ))}
                    </div>

                    <div className="grid grid-cols-7 grid-flow-row divide-x divide-y divide-gray-100 border-b border-gray-100">
                        {calendarGrid.map((day, dayIdx) => {
                            const dateStr = format(day, 'yyyy-MM-dd')
                            const isCurMonth = isSameMonth(day, currentMonth)
                            const isToday = dateStr === todayStr
                            const isTripDay = Boolean(tripInterval && isWithinInterval(day, tripInterval))

                            const dayActivities = scheduleByDate.get(dateStr)?.activities || []
                            const travelEvents = participantEvents[dateStr] || { arrivals: [], departures: [] }
                            const hasContent =
                                dayActivities.length > 0 ||
                                travelEvents.arrivals.length > 0 ||
                                travelEvents.departures.length > 0

                            return (
                                <div
                                    key={dayIdx}
                                    className={`min-h-[130px] flex flex-col justify-between p-2.5 transition-colors relative group ${
                                        isCurMonth ? 'bg-white' : 'bg-gray-50/35 text-gray-400'
                                    } ${
                                        isTripDay && isCurMonth ? 'bg-indigo-50/20' : ''
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-1 mb-1.5">
                                        <button
                                            type="button"
                                            onClick={() => openDayModal(dateStr)}
                                            title={`View schedule for ${format(day, 'MMM d')}`}
                                            className={`text-sm font-bold flex items-center justify-center rounded-full w-6 h-6 transition-all cursor-pointer ${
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
                                            {(isTripDay || hasContent) && (
                                                <button
                                                    type="button"
                                                    onClick={() => openDayModal(dateStr)}
                                                    className="p-1 text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 rounded transition-colors"
                                                    title={`View full schedule for ${format(day, 'MMM d')}`}
                                                >
                                                    <Maximize2 className="h-3 w-3" />
                                                </button>
                                            )}
                                            {isCurMonth && isTripDay && (isAdminOrOwner || isUserGoing) && (
                                                <button
                                                    type="button"
                                                    onClick={() => onAddActivityClick(dateStr)}
                                                    className="opacity-0 group-hover:opacity-100 transition-opacity p-1 text-indigo-600 hover:text-white bg-indigo-50 hover:bg-indigo-600 rounded shadow-sm border border-indigo-100/50"
                                                    title={`Add activity on ${format(day, 'MMM d')}`}
                                                >
                                                    <Plus className="h-3 w-3" />
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex-1 flex flex-col gap-1 overflow-y-auto max-h-[100px] no-scrollbar">
                                        {(travelEvents.arrivals.length > 0 || travelEvents.departures.length > 0) && (
                                            <div className="flex flex-col gap-1">
                                                {travelEvents.arrivals.map((arrival, idx) => (
                                                    <button
                                                        type="button"
                                                        key={`arr-${idx}`}
                                                        onClick={() => openDayModal(dateStr)}
                                                        className="w-full text-left bg-emerald-50 text-emerald-700 border border-emerald-100/60 rounded px-1 py-0.5 text-[10px] font-semibold flex items-center gap-1 shadow-xs leading-none hover:bg-emerald-100 transition-colors"
                                                    >
                                                        <PlaneLanding className="h-2.5 w-2.5 shrink-0 text-emerald-600" />
                                                        <span className="truncate">{arrival.name} Arrives</span>
                                                    </button>
                                                ))}
                                                {travelEvents.departures.map((departure, idx) => (
                                                    <button
                                                        type="button"
                                                        key={`dep-${idx}`}
                                                        onClick={() => openDayModal(dateStr)}
                                                        className="w-full text-left bg-rose-50 text-rose-700 border border-rose-100/60 rounded px-1 py-0.5 text-[10px] font-semibold flex items-center gap-1 shadow-xs leading-none hover:bg-rose-100 transition-colors"
                                                    >
                                                        <PlaneTakeoff className="h-2.5 w-2.5 shrink-0 text-rose-600" />
                                                        <span className="truncate">{departure.name} Departs</span>
                                                    </button>
                                                ))}
                                            </div>
                                        )}

                                        {dayActivities.map((act, actIdx) => {
                                            const isParticipating = userId && act.participants?.includes(userId)
                                            return (
                                                <button
                                                    type="button"
                                                    key={actIdx}
                                                    onClick={() => onActivityClick(dateStr, actIdx, act)}
                                                    className={`w-full text-left p-1.5 rounded-lg border shadow-xs transition-all hover:shadow flex flex-col gap-0.5 overflow-hidden ${
                                                        isParticipating
                                                            ? 'bg-green-50/70 hover:bg-green-100/80 border-green-200 border-l-2 border-l-green-500'
                                                            : 'bg-white hover:bg-indigo-50/50 border-gray-100 hover:border-indigo-200'
                                                    }`}
                                                >
                                                    <span className="text-[9px] font-bold text-indigo-500 tabular-nums leading-none">
                                                        {formatTime12h(act.time)}
                                                    </span>
                                                    <span className="text-[11px] font-bold text-gray-800 truncate leading-tight">
                                                        {act.description}
                                                    </span>
                                                </button>
                                            )
                                        })}
                                    </div>
                                </div>
                            )
                        })}
                    </div>
                </div>
            </div>

            {/* ================= MOBILE INLINE SELECTED DAY AGENDA (< md) ================= */}
            <div className="md:hidden bg-white rounded-2xl border border-gray-200/80 shadow-xs overflow-hidden">
                <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-gray-100 bg-gray-50/70">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <h4 className="text-sm font-extrabold text-gray-900 truncate">
                                {formatDayHeading(activeMobileDayStr, 'EEEE, MMM d')}
                            </h4>
                            {activeMobileDayStr === todayStr && (
                                <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                                    Today
                                </span>
                            )}
                        </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                        <button
                            type="button"
                            onClick={() => shiftDay(activeMobileDayStr, -1, false)}
                            aria-label="Previous day"
                            className="p-1.5 rounded-lg text-gray-500 hover:bg-white hover:text-indigo-600 border border-transparent hover:border-gray-200"
                        >
                            <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            onClick={() => shiftDay(activeMobileDayStr, 1, false)}
                            aria-label="Next day"
                            className="p-1.5 rounded-lg text-gray-500 hover:bg-white hover:text-indigo-600 border border-transparent hover:border-gray-200"
                        >
                            <ChevronRight className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            onClick={() => openDayModal(activeMobileDayStr)}
                            aria-label="Open full day sheet"
                            title="Open full day view"
                            className="p-1.5 rounded-lg text-indigo-600 bg-indigo-50 hover:bg-indigo-100 transition-colors"
                        >
                            <Maximize2 className="h-4 w-4" />
                        </button>
                    </div>
                </div>

                <div className="p-4">
                    {renderDayContent(activeMobileDayStr, mobileDayActivities, mobileTravelEvents, false)}

                    <div className="mt-4 pt-3 border-t border-gray-100 flex items-center justify-between gap-2">
                        {isAdminOrOwner || isUserGoing ? (
                            <button
                                type="button"
                                onClick={() => {
                                    void triggerHaptic('light')
                                    onAddActivityClick(activeMobileDayStr)
                                }}
                                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 active:scale-95 transition-all"
                            >
                                <Plus className="h-4 w-4" />
                                Add Activity for {formatDayHeading(activeMobileDayStr, 'MMM d')}
                            </button>
                        ) : userId ? (
                            <button
                                type="button"
                                onClick={() => {
                                    void triggerHaptic('light')
                                    window.dispatchEvent(new CustomEvent('open-rsvp-modal'))
                                }}
                                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-xs font-bold text-amber-800 hover:bg-amber-100 active:scale-95 transition-all"
                            >
                                <Lock className="h-4 w-4" />
                                RSVP to Join Activities
                            </button>
                        ) : null}
                    </div>
                </div>
            </div>

            {/* ================= FULL DAY SCHEDULE SHEET / MODAL ================= */}
            {modalDayStr && (
                <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-6">
                    <div
                        className="absolute inset-0 bg-gray-900/60 backdrop-blur-sm transition-opacity"
                        onClick={() => setModalDayStr(null)}
                    />

                    <div className="relative bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-xl max-h-[88dvh] flex flex-col overflow-hidden ring-1 ring-black/5 overscroll-contain animate-in slide-in-from-bottom-4 sm:fade-in sm:zoom-in-95 duration-200 pb-[env(safe-area-inset-bottom)]">
                        {/* Native Mobile Sheet Handle */}
                        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
                            <div className="h-1.5 w-11 rounded-full bg-gray-300" />
                        </div>

                        <div className="px-5 py-3.5 sm:py-4 border-b border-gray-100 bg-white flex items-center justify-between gap-3">
                            <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                    <Calendar className="h-4 w-4 text-indigo-600 shrink-0" />
                                    <h3 className="text-base sm:text-lg font-bold text-gray-900 truncate">
                                        {formatDayHeading(modalDayStr, 'EEEE, MMMM d, yyyy')}
                                    </h3>
                                </div>
                                {leg.name && (
                                    <p className="text-xs text-gray-500 mt-0.5 truncate">{leg.name}</p>
                                )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => shiftDay(modalDayStr, -1, true)}
                                    aria-label="Previous day"
                                    className="p-1.5 text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                                >
                                    <ChevronLeft className="h-4 w-4" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => shiftDay(modalDayStr, 1, true)}
                                    aria-label="Next day"
                                    className="p-1.5 text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                                >
                                    <ChevronRight className="h-4 w-4" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setModalDayStr(null)}
                                    aria-label="Close day schedule"
                                    className="p-1.5 ml-1 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-colors"
                                >
                                    <X className="h-5 w-5" />
                                </button>
                            </div>
                        </div>

                        <div className="flex-1 overflow-y-auto overscroll-contain p-5">
                            {renderDayContent(modalDayStr, modalDayActivities, modalTravelEvents, true)}
                        </div>

                        <div className="px-5 py-3.5 border-t border-gray-100 bg-gray-50 flex flex-wrap items-center justify-between gap-2">
                            {isAdminOrOwner || isUserGoing ? (
                                <button
                                    type="button"
                                    onClick={() => {
                                        const targetDate = modalDayStr
                                        setModalDayStr(null)
                                        onAddActivityClick(targetDate)
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-xs hover:bg-indigo-700 active:scale-95 transition-all"
                                >
                                    <Plus className="h-4 w-4" />
                                    Add Activity
                                </button>
                            ) : userId ? (
                                <button
                                    type="button"
                                    onClick={() => {
                                        void triggerHaptic('light')
                                        setModalDayStr(null)
                                        window.dispatchEvent(new CustomEvent('open-rsvp-modal'))
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-amber-800 hover:bg-amber-100 active:scale-95 transition-all"
                                >
                                    <Lock className="h-4 w-4" />
                                    RSVP to Join Activities
                                </button>
                            ) : (
                                <div />
                            )}

                            <button
                                type="button"
                                onClick={() => setModalDayStr(null)}
                                className="rounded-xl bg-white px-4 py-2.5 text-xs sm:text-sm font-semibold text-gray-700 shadow-xs ring-1 ring-inset ring-gray-300 hover:bg-gray-50 transition-colors"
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
