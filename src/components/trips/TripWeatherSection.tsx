'use client'

import { useEffect, useMemo, useState } from 'react'
import {
    Sun,
    CloudSun,
    Cloud,
    CloudFog,
    CloudDrizzle,
    CloudRain,
    CloudSnow,
    CloudLightning,
    Droplets,
    Wind,
    MapPin,
    Sparkles,
    History,
    ChevronDown,
    ChevronUp,
} from 'lucide-react'
import { format } from 'date-fns'
import type { DailyWeatherCard, WeatherCategory } from '@/app/api/trips/[id]/weather/route'

interface TripWeatherSectionProps {
    tripId: string
    legIndex?: number
    isMultiLeg?: boolean
    isLive?: boolean
}

function formatWeatherDate(ymd: string): { weekday: string; monthDay: string } {
    const [y, m, d] = ymd.split('-').map(Number)
    const dt = new Date(Date.UTC(y, m - 1, d))
    return {
        weekday: dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
        monthDay: dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
    }
}

function toCelsius(f: number): number {
    return Math.round(((f - 32) * 5) / 9)
}

function getWeatherStyle(category: WeatherCategory) {
    switch (category) {
        case 'sunny':
            return {
                Icon: Sun,
                iconClass: 'text-amber-500',
                cardBg: 'bg-gradient-to-br from-amber-50/90 via-white to-orange-50/60 border-amber-200/70',
            }
        case 'partly_cloudy':
            return {
                Icon: CloudSun,
                iconClass: 'text-amber-500',
                cardBg: 'bg-gradient-to-br from-sky-50/80 via-white to-amber-50/50 border-sky-200/70',
            }
        case 'cloudy':
            return {
                Icon: Cloud,
                iconClass: 'text-slate-500',
                cardBg: 'bg-gradient-to-br from-slate-50 via-white to-gray-100/70 border-slate-200/80',
            }
        case 'fog':
            return {
                Icon: CloudFog,
                iconClass: 'text-slate-400',
                cardBg: 'bg-gradient-to-br from-slate-50 via-white to-slate-100/70 border-slate-200/80',
            }
        case 'drizzle':
            return {
                Icon: CloudDrizzle,
                iconClass: 'text-sky-500',
                cardBg: 'bg-gradient-to-br from-sky-50/90 via-white to-blue-50/60 border-sky-200/80',
            }
        case 'rain':
            return {
                Icon: CloudRain,
                iconClass: 'text-blue-600',
                cardBg: 'bg-gradient-to-br from-blue-50/90 via-white to-indigo-50/60 border-blue-200/80',
            }
        case 'snow':
            return {
                Icon: CloudSnow,
                iconClass: 'text-cyan-500',
                cardBg: 'bg-gradient-to-br from-cyan-50/90 via-white to-sky-50/60 border-cyan-200/80',
            }
        case 'thunderstorm':
            return {
                Icon: CloudLightning,
                iconClass: 'text-violet-600',
                cardBg: 'bg-gradient-to-br from-violet-50/90 via-white to-slate-100/70 border-violet-200/80',
            }
    }
}

export default function TripWeatherSection({
    tripId,
    legIndex,
    isMultiLeg = false,
    isLive = false,
}: TripWeatherSectionProps) {
    const [days, setDays] = useState<DailyWeatherCard[]>([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState(false)
    const [hasForecast, setHasForecast] = useState(false)
    const [hasHistorical, setHasHistorical] = useState(false)
    const [unit, setUnit] = useState<'F' | 'C'>('F')
    const [showPastDays, setShowPastDays] = useState(false)

    const todayStr = format(new Date(), 'yyyy-MM-dd')

    const pastDays = useMemo(
        () => (isLive ? days.filter((d) => d.date.split('T')[0] < todayStr) : []),
        [isLive, days, todayStr]
    )

    const visibleDays = useMemo(() => {
        if (!isLive || pastDays.length === 0) return days
        return showPastDays ? days : days.filter((d) => d.date.split('T')[0] >= todayStr)
    }, [isLive, pastDays.length, showPastDays, days, todayStr])

    useEffect(() => {
        let cancelled = false
        const load = async () => {
            setLoading(true)
            setError(false)
            try {
                const query = typeof legIndex === 'number' ? `?legIndex=${legIndex}` : ''
                const res = await fetch(`/api/trips/${tripId}/weather${query}`)
                if (!res.ok) {
                    if (!cancelled) setError(true)
                    return
                }
                const data = (await res.json()) as {
                    days?: DailyWeatherCard[]
                    hasForecast?: boolean
                    hasHistorical?: boolean
                }
                if (!cancelled) {
                    setDays(data.days || [])
                    setHasForecast(Boolean(data.hasForecast))
                    setHasHistorical(Boolean(data.hasHistorical))
                }
            } catch {
                if (!cancelled) setError(true)
            } finally {
                if (!cancelled) setLoading(false)
            }
        }
        void load()
        return () => {
            cancelled = true
        }
    }, [tripId, legIndex])

    if (loading) {
        return (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                {Array.from({ length: 4 }).map((_, i) => (
                    <div
                        key={i}
                        className="h-44 rounded-2xl border border-gray-100 bg-gray-50 animate-pulse p-4 flex flex-col justify-between"
                    >
                        <div className="h-4 w-20 bg-gray-200 rounded" />
                        <div className="h-10 w-10 bg-gray-200 rounded-full mx-auto" />
                        <div className="h-5 w-16 bg-gray-200 rounded mx-auto" />
                    </div>
                ))}
            </div>
        )
    }

    if (error || days.length === 0) {
        return (
            <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50/70 py-8 px-6 text-center">
                <CloudSun className="h-8 w-8 text-gray-300 mx-auto mb-2" />
                <p className="text-sm font-medium text-gray-700">Weather unavailable for this trip</p>
                <p className="text-xs text-gray-500 mt-1">
                    Add trip dates and a destination location to see daily weather cards.
                </p>
            </div>
        )
    }

    const displayTemp = (tempF: number) => (unit === 'F' ? tempF : toCelsius(tempF))

    return (
        <div className="space-y-4">
            {/* Header bar: Forecast/Typical legend + °F/°C toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                    {hasForecast && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-1 font-semibold text-sky-700 border border-sky-200">
                            <Sun className="h-3 w-3" />
                            Live Forecast
                        </span>
                    )}
                    {hasHistorical && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700 border border-indigo-200">
                            <Sparkles className="h-3 w-3" />
                            Typical Seasonal Weather (same dates last year)
                        </span>
                    )}
                </div>

                <div className="inline-flex rounded-lg bg-gray-100 p-0.5 border border-gray-200/60">
                    <button
                        type="button"
                        onClick={() => setUnit('F')}
                        className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all ${
                            unit === 'F' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500 hover:text-gray-800'
                        }`}
                    >
                        °F
                    </button>
                    <button
                        type="button"
                        onClick={() => setUnit('C')}
                        className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all ${
                            unit === 'C' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500 hover:text-gray-800'
                        }`}
                    >
                        °C
                    </button>
                </div>
            </div>

            {/* Collapsible Past Weather Days Toggle during Live Trips */}
            {isLive && pastDays.length > 0 && (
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
                                    ({formatWeatherDate(pastDays[0].date).monthDay}
                                    {pastDays.length > 1
                                        ? ` – ${formatWeatherDate(pastDays[pastDays.length - 1].date).monthDay}`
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
            )}

            {/* Daily Weather Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                {visibleDays.map((day, idx) => {
                    const dayKey = day.date.split('T')[0]
                    const isToday = dayKey === todayStr
                    const isPast = isLive && dayKey < todayStr
                    const { weekday, monthDay } = formatWeatherDate(day.date)
                    const { Icon, iconClass, cardBg } = getWeatherStyle(day.category)
                    const high = displayTemp(day.highF)
                    const low = displayTemp(day.lowF)

                    return (
                        <div
                            key={`${day.date}-${day.legName}-${idx}`}
                            className={`rounded-2xl border p-3.5 sm:p-4 shadow-sm hover:shadow-md transition-all flex flex-col justify-between gap-3 ${cardBg} ${
                                isPast ? 'opacity-75' : isToday ? 'ring-2 ring-indigo-500/40' : ''
                            }`}
                        >
                            {/* Top: Date & Location */}
                            <div className="flex items-start justify-between gap-1">
                                <div className="min-w-0">
                                    <p className="text-xs font-bold uppercase tracking-wider text-gray-500">
                                        {weekday}
                                    </p>
                                    <p className="text-sm font-bold text-gray-900">{monthDay}</p>
                                </div>
                                {isToday ? (
                                    <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white shrink-0">
                                        Today
                                    </span>
                                ) : isPast ? (
                                    <span className="rounded-full bg-gray-500/85 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white shrink-0">
                                        Past
                                    </span>
                                ) : day.source === 'historical' ? (
                                    <span
                                        title="Based on last year's weather for this date"
                                        className="rounded-full bg-white/80 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-indigo-600 border border-indigo-100 shrink-0"
                                    >
                                        Typical
                                    </span>
                                ) : null}
                            </div>

                            {isMultiLeg && (
                                <p className="text-[11px] font-medium text-gray-600 flex items-center gap-1 truncate -mt-1">
                                    <MapPin className="h-3 w-3 shrink-0 text-indigo-500" />
                                    <span className="truncate">{day.legName}</span>
                                </p>
                            )}

                            {/* Center: Icon + Condition + Temps */}
                            <div className="flex flex-col items-center text-center py-1">
                                <Icon className={`h-9 w-9 sm:h-10 sm:w-10 ${iconClass}`} strokeWidth={1.9} />
                                <p className="mt-1.5 text-xs font-semibold text-gray-700 leading-tight">
                                    {day.condition}
                                </p>
                                <div className="mt-2 flex items-baseline gap-1.5 tabular-nums">
                                    <span className="text-xl sm:text-2xl font-black text-gray-900">
                                        {high}°
                                    </span>
                                    <span className="text-xs sm:text-sm font-semibold text-gray-400">
                                        / {low}°
                                    </span>
                                </div>
                            </div>

                            {/* Bottom: Rain & Wind metrics */}
                            <div className="pt-2 border-t border-black/5 flex items-center justify-between gap-2 text-[11px] font-medium text-gray-600">
                                <span className="inline-flex items-center gap-1" title="Precipitation">
                                    <Droplets className="h-3.5 w-3.5 text-sky-500 shrink-0" />
                                    {day.precipChance !== null
                                        ? `${day.precipChance}%`
                                        : day.precipInches !== null && day.precipInches > 0
                                            ? `${day.precipInches}"`
                                            : 'Dry'}
                                </span>
                                {day.windMph !== null && (
                                    <span className="inline-flex items-center gap-1" title="Max Wind">
                                        <Wind className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                        {day.windMph} mph
                                    </span>
                                )}
                            </div>
                        </div>
                    )
                })}
            </div>
        </div>
    )
}
