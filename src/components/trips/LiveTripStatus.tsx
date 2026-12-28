'use client'

import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { MapPin, Clock, ArrowRight, Camera, Navigation, ChevronRight, Footprints } from 'lucide-react'
import type { MarauderLandmark } from '@/components/trips/MaraudersMapModal'

const MaraudersMapModal = dynamic(() => import('@/components/trips/MaraudersMapModal'), { ssr: false })

interface Activity {
    time: string
    description: string
    location_name?: string
    legIndex?: number
    dayDate?: string
}

interface LiveTripStatusProps {
    currentActivity: Activity | null
    nextActivity: Activity | null
    tripId: string
    tripName?: string
    destinationContext?: string
    currentUserId?: string
    canUseMaraudersMap?: boolean
    landmarks?: MarauderLandmark[]
    googleMapsApiKey?: string
}

function formatTime12h(timeStr?: string | null): string {
    if (!timeStr) return ''
    const [hStr, mStr] = timeStr.split(':')
    const hour = Number(hStr)
    if (Number.isNaN(hour)) return timeStr
    const ampm = hour >= 12 ? 'PM' : 'AM'
    const displayHour = hour > 12 ? hour - 12 : hour === 0 ? 12 : hour
    return `${displayHour}:${(mStr || '00').padStart(2, '0')} ${ampm}`
}

function getLocalTime12h(): string {
    return new Date().toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
    })
}

export default function LiveTripStatus({
    currentActivity,
    nextActivity,
    tripId,
    tripName = 'Your Trip',
    destinationContext,
    currentUserId,
    canUseMaraudersMap = false,
    landmarks = [],
    googleMapsApiKey,
}: LiveTripStatusProps) {
    const [currentTimeLabel, setCurrentTimeLabel] = useState<string>('')
    const [mapOpen, setMapOpen] = useState(false)

    useEffect(() => {
        const update = () => setCurrentTimeLabel(getLocalTime12h())
        update()
        const timer = setInterval(update, 30_000)
        return () => clearInterval(timer)
    }, [])

    if (!currentActivity && !nextActivity && !canUseMaraudersMap) return null

    const handleNavigate = (location: string) => {
        const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`
        window.open(url, '_blank')
    }

    const handleOpenActivityDetails = (activity: Activity) => {
        window.dispatchEvent(
            new CustomEvent('lfg:open-activity', {
                detail: {
                    tripId,
                    leg: typeof activity.legIndex === 'number' ? String(activity.legIndex) : null,
                    day: activity.dayDate || null,
                    title: activity.description,
                    time: activity.time,
                    tab: 'details',
                },
            })
        )
    }

    return (
        <>
        <section className="bg-gradient-to-br from-indigo-600 to-violet-700 rounded-2xl shadow-xl overflow-hidden text-white mb-8">
            <div className="px-4 sm:px-6 py-3.5 bg-white/10 backdrop-blur-md flex items-center justify-between gap-2 border-b border-white/10">
                <div className="flex items-center gap-2 min-w-0">
                    <div className="w-2 h-2 bg-red-400 rounded-full animate-pulse shrink-0" />
                    <span className="text-xs font-bold uppercase tracking-wider opacity-90 truncate">Live Trip Status</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    {canUseMaraudersMap && (
                        <button
                            type="button"
                            onClick={() => setMapOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#fef3c7] text-[#4b3621] px-3 py-1 text-xs font-bold shadow-sm hover:bg-[#fde68a] active:scale-95 transition-all"
                        >
                            <Footprints className="w-3.5 h-3.5 shrink-0" />
                            <span>Marauder&apos;s Map</span>
                        </button>
                    )}
                    {currentTimeLabel && (
                        <div className="text-xs bg-white/20 px-2.5 py-1 rounded-full font-semibold tabular-nums whitespace-nowrap">
                            {currentTimeLabel}
                        </div>
                    )}
                </div>
            </div>

            <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-8 relative">
                {/* Current Activity */}
                <div className="space-y-4">
                    <div className="flex items-center gap-2 text-indigo-100 text-xs font-semibold">
                        <Clock className="w-3.5 h-3.5" />
                        NOW PLAYING
                    </div>
                    {currentActivity ? (
                        <div className="space-y-4">
                            <button
                                type="button"
                                onClick={() => handleOpenActivityDetails(currentActivity)}
                                className="group w-full text-left rounded-xl -mx-2 px-2.5 py-2 hover:bg-white/10 active:bg-white/15 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                                aria-label={`View details for ${currentActivity.description}`}
                            >
                                <div className="min-w-0">
                                    <h3 className="text-2xl font-bold leading-tight group-hover:underline decoration-white/60 underline-offset-4">
                                        {currentActivity.description}
                                    </h3>
                                    {currentActivity.location_name && (
                                        <p className="flex items-center gap-1.5 text-indigo-100 mt-1 text-sm">
                                            <MapPin className="w-3.5 h-3.5 shrink-0" />
                                            <span className="truncate">{currentActivity.location_name}</span>
                                        </p>
                                    )}
                                </div>
                                <ChevronRight className="w-5 h-5 shrink-0 text-white/70 group-hover:text-white group-hover:translate-x-0.5 transition-all" />
                            </button>
                            <div className="flex flex-wrap gap-2">
                                {currentActivity.location_name && (
                                    <button
                                        onClick={() => handleNavigate(currentActivity.location_name!)}
                                        className="inline-flex items-center gap-2 bg-white text-indigo-600 px-4 py-2 rounded-xl text-sm font-bold hover:bg-indigo-50 transition-colors shadow-lg shadow-black/10"
                                    >
                                        <Navigation className="w-4 h-4" />
                                        Navigate
                                    </button>
                                )}
                                <button
                                    onClick={() => {
                                        const photosSection = document.getElementById('photos-section')
                                        photosSection?.scrollIntoView({ behavior: 'smooth' })
                                    }}
                                    className="inline-flex items-center gap-2 bg-indigo-500/30 backdrop-blur-sm text-white border border-white/20 px-4 py-2 rounded-xl text-sm font-bold hover:bg-indigo-500/40 transition-colors"
                                >
                                    <Camera className="w-4 h-4" />
                                    Add Photos
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className="text-indigo-100/60 italic text-sm">
                            No active activity right now. Time for a vibe check!
                        </div>
                    )}
                </div>

                {/* Next Up */}
                <div className="md:border-l md:border-white/10 md:pl-8 space-y-4">
                    <div className="flex items-center gap-2 text-indigo-100 text-xs font-semibold">
                        <ArrowRight className="w-3.5 h-3.5" />
                        UP NEXT
                    </div>
                    {nextActivity ? (
                        <button
                            type="button"
                            onClick={() => handleOpenActivityDetails(nextActivity)}
                            className="group w-full text-left rounded-xl -mx-2 px-2.5 py-2 hover:bg-white/10 active:bg-white/15 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                            aria-label={`View details for ${nextActivity.description}`}
                        >
                            <div className="space-y-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-xs font-bold py-0.5 px-2 bg-white/20 rounded-md whitespace-nowrap tabular-nums">
                                        {formatTime12h(nextActivity.time)}
                                    </span>
                                    <h4 className="text-lg font-bold group-hover:underline decoration-white/60 underline-offset-4">
                                        {nextActivity.description}
                                    </h4>
                                </div>
                                {nextActivity.location_name && (
                                    <p className="text-sm text-indigo-100/80 flex items-center gap-1.5">
                                        <MapPin className="w-3 h-3 shrink-0" />
                                        <span className="truncate">{nextActivity.location_name}</span>
                                    </p>
                                )}
                            </div>
                            <ChevronRight className="w-5 h-5 shrink-0 text-white/70 group-hover:text-white group-hover:translate-x-0.5 transition-all" />
                        </button>
                    ) : (
                        <div className="text-indigo-100/60 italic text-sm">
                            Nothing else scheduled for today. Rest up!
                        </div>
                    )}
                </div>
            </div>
        </section>

        {mapOpen && canUseMaraudersMap && (
            <MaraudersMapModal
                isOpen={mapOpen}
                onClose={() => setMapOpen(false)}
                tripId={tripId}
                tripName={tripName}
                destinationContext={destinationContext}
                currentUserId={currentUserId}
                landmarks={landmarks}
                googleMapsApiKey={googleMapsApiKey}
            />
        )}
        </>
    )
}
