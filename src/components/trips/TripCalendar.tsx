'use client'

import { useState, useMemo } from 'react'
import { 
    format, 
    startOfMonth, 
    endOfMonth, 
    startOfWeek, 
    endOfWeek, 
    eachDayOfInterval, 
    addMonths, 
    subMonths, 
    isSameMonth, 
    parseISO,
    isWithinInterval
} from 'date-fns'
import { ChevronLeft, ChevronRight, PlaneLanding, PlaneTakeoff, Plus, MapPin } from 'lucide-react'

interface ScheduledActivity {
    time: string
    description: string
    estimated_cost?: number
    location_name?: string
    venmo_link?: string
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

export default function TripCalendar({
    leg,
    participants = [],
    userId,
    isAdminOrOwner,
    isUserGoing,
    onActivityClick,
    onAddActivityClick
}: TripCalendarProps) {
    const [currentMonth, setCurrentMonth] = useState<Date>(() => {
        if (leg.start_date) {
            try {
                return parseISO(leg.start_date)
            } catch (e) {
                return new Date()
            }
        }
        return new Date()
    })

    const prevMonth = () => setCurrentMonth(subMonths(currentMonth, 1))
    const nextMonth = () => setCurrentMonth(addMonths(currentMonth, 1))

    // Parse trip interval for highlighting days in range
    const tripInterval = useMemo(() => {
        if (!leg.start_date || !leg.end_date) return null
        try {
            const start = parseISO(leg.start_date)
            const end = parseISO(leg.end_date)
            return { start, end }
        } catch (e) {
            return null
        }
    }, [leg.start_date, leg.end_date])

    // Organize arrivals and departures by date string (YYYY-MM-DD)
    const participantEvents = useMemo(() => {
        const events: Record<string, { arrivals: any[]; departures: any[] }> = {}

        participants.forEach(p => {
            if (p.status !== 'going') return

            const name = p.profile?.full_name || p.profile?.username || 'Guest'
            const firstName = name.split(' ')[0]
            const avatar = p.profile?.avatar_url
            const initial = firstName.charAt(0).toUpperCase()

            const info = { name: firstName, avatar, initial }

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

    return (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden animate-in fade-in duration-300">
            {/* Calendar Controls */}
            <div className="flex items-center justify-between p-4 sm:p-6 border-b border-gray-50">
                <h3 className="text-base sm:text-lg font-bold text-gray-900 capitalize">
                    {format(currentMonth, 'MMMM yyyy')}
                </h3>
                <div className="flex gap-2">
                    <button
                        onClick={prevMonth}
                        className="p-2 text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 active:scale-95 rounded-lg border border-gray-100 transition-all"
                        aria-label="Previous Month"
                    >
                        <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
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
                    const isTripDay = tripInterval && isWithinInterval(day, tripInterval)

                    // Find activities for this day (O(1))
                    const daySchedule = scheduleByDate.get(dateStr)
                    const dayActivities = daySchedule?.activities || []

                    // Find participant arrivals / departures
                    const travelEvents = participantEvents[dateStr] || { arrivals: [], departures: [] }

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
                            <div className="flex items-center justify-between mb-1.5">
                                <span
                                    className={`text-xs sm:text-sm font-bold flex items-center justify-center rounded-full w-6 h-6 transition-all ${
                                        isToday 
                                            ? 'bg-indigo-600 text-white shadow-sm ring-4 ring-indigo-50' 
                                            : isCurMonth 
                                                ? 'text-gray-900' 
                                                : 'text-gray-400'
                                    }`}
                                >
                                    {format(day, 'd')}
                                </span>

                                {/* Quick Add Button (only visible inside active month, inside trip days, and for members) */}
                                {isCurMonth && isTripDay && (isAdminOrOwner || isUserGoing) && (
                                    <button
                                        onClick={() => onAddActivityClick(dateStr)}
                                        className="opacity-0 group-hover:opacity-100 transition-opacity p-1 text-indigo-600 hover:text-white bg-indigo-50 hover:bg-indigo-600 rounded shadow-sm border border-indigo-100/50"
                                        title={`Add activity on ${format(day, 'MMM d')}`}
                                    >
                                        <Plus className="h-3 w-3" />
                                    </button>
                                )}
                            </div>

                            {/* Cell Content Area */}
                            <div className="flex-1 flex flex-col gap-1 overflow-y-auto max-h-[80px] sm:max-h-[100px] no-scrollbar">
                                {/* Travel Events (Arrivals/Departures) */}
                                {(travelEvents.arrivals.length > 0 || travelEvents.departures.length > 0) && (
                                    <div className="flex flex-col gap-1">
                                        {/* Arrivals */}
                                        {travelEvents.arrivals.map((arrival, idx) => (
                                            <div 
                                                key={`arr-${idx}`}
                                                className="bg-emerald-50 text-emerald-700 border border-emerald-100/60 rounded px-1 py-0.5 text-[9px] font-semibold flex items-center gap-1 shadow-sm leading-none"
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
                                            </div>
                                        ))}

                                        {/* Departures */}
                                        {travelEvents.departures.map((departure, idx) => (
                                            <div 
                                                key={`dep-${idx}`}
                                                className="bg-rose-50 text-rose-700 border border-rose-100/60 rounded px-1 py-0.5 text-[9px] font-semibold flex items-center gap-1 shadow-sm leading-none"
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
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {/* Activities List */}
                                {dayActivities.map((act, actIdx) => {
                                    const isParticipating = userId && act.participants?.includes(userId)
                                    const canInteract = isUserGoing || isAdminOrOwner
                                    return (
                                        <button
                                            key={actIdx}
                                            onClick={() => onActivityClick(dateStr, actIdx, act)}
                                            className={`w-full text-left p-1 rounded border shadow-sm transition-all flex flex-col gap-0.5 overflow-hidden ${
                                                isParticipating
                                                    ? 'bg-green-50/60 hover:bg-green-100/80 border-green-100/80 border-l-2 border-l-green-500 pl-1 hover:shadow hover:scale-[1.01]'
                                                    : canInteract
                                                        ? 'bg-white hover:bg-indigo-50/50 border-gray-100 hover:border-indigo-100 hover:shadow hover:scale-[1.01]'
                                                        : 'bg-gray-50/80 border-gray-200/70 opacity-85 hover:border-amber-300'
                                            }`}
                                        >
                                            <div className="flex items-center justify-between w-full">
                                                <span className="text-[8px] sm:text-[9px] font-bold text-indigo-500 tabular-nums leading-none">
                                                    {(() => {
                                                        const [h, m] = act.time.split(':')
                                                        const hour = parseInt(h)
                                                        const ampm = hour >= 12 ? 'PM' : 'AM'
                                                        const displayHour = hour > 12 ? hour - 12 : (hour === 0 ? 12 : hour)
                                                        return `${displayHour}:${m || '00'}${ampm}`
                                                    })()}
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
        </div>
    )
}
