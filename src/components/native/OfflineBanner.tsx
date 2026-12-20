'use client'

import { useEffect, useState } from 'react'
import { WifiOff, X, MapPin, Calendar, Home, Clock } from 'lucide-react'
import { getOfflineTrips, type CachedTripSnapshot } from '@/lib/offline-cache'

export default function OfflineBanner() {
    const [isOffline, setIsOffline] = useState(false)
    const [showDrawer, setShowDrawer] = useState(false)
    const [cachedTrips, setCachedTrips] = useState<CachedTripSnapshot[]>([])

    useEffect(() => {
        if (typeof window === 'undefined') return

        const updateStatus = () => {
            const offline = !navigator.onLine
            setIsOffline(offline)
            if (offline) {
                setCachedTrips(getOfflineTrips())
            } else {
                setShowDrawer(false)
            }
        }

        updateStatus()
        window.addEventListener('offline', updateStatus)
        window.addEventListener('online', updateStatus)
        return () => {
            window.removeEventListener('offline', updateStatus)
            window.removeEventListener('online', updateStatus)
        }
    }, [])

    if (!isOffline) return null

    const openCachedTrips = () => {
        setCachedTrips(getOfflineTrips())
        setShowDrawer(true)
    }

    return (
        <>
            <div className="fixed bottom-4 left-4 right-4 z-[90] mx-auto max-w-lg pb-[env(safe-area-inset-bottom)]">
                <div className="flex items-center justify-between gap-3 rounded-xl bg-amber-950/95 px-4 py-3 text-white shadow-xl border border-amber-700/60 backdrop-blur-sm">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <WifiOff className="h-4 w-4 shrink-0 text-amber-300" />
                        <p className="text-xs sm:text-sm font-medium truncate">
                            You&apos;re offline
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={openCachedTrips}
                        className="shrink-0 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-amber-950 hover:bg-amber-300 transition-colors"
                    >
                        Saved Trips ({cachedTrips.length})
                    </button>
                </div>
            </div>

            {showDrawer && (
                <div className="fixed inset-0 z-[130] bg-gray-50 flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
                    <div className="flex items-center justify-between px-4 py-3 bg-white border-b border-gray-200">
                        <div className="flex items-center gap-2">
                            <WifiOff className="h-5 w-5 text-amber-600" />
                            <div>
                                <h2 className="text-base font-bold text-gray-900">Saved Offline Trips</h2>
                                <p className="text-xs text-gray-500">Read-only itinerary snapshots cached on this device</p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => setShowDrawer(false)}
                            aria-label="Close offline viewer"
                            className="p-2 rounded-full text-gray-500 hover:bg-gray-100"
                        >
                            <X className="h-5 w-5" />
                        </button>
                    </div>

                    <div className="flex-1 overflow-y-auto p-4 space-y-6 max-w-3xl w-full mx-auto">
                        {cachedTrips.length === 0 ? (
                            <div className="text-center py-16 bg-white rounded-xl border border-dashed border-gray-300 px-6">
                                <p className="text-sm font-semibold text-gray-900">No trips cached yet</p>
                                <p className="text-xs text-gray-500 mt-1">
                                    Open any trip while online and it will automatically be saved here for airplane mode.
                                </p>
                            </div>
                        ) : (
                            cachedTrips.map((trip) => (
                                <div key={trip.id} className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                                    <div className="p-4 border-b border-gray-100 bg-indigo-50/50">
                                        <h3 className="text-lg font-bold text-gray-900">{trip.name}</h3>
                                        {(trip.start_date || trip.end_date) && (
                                            <p className="text-xs text-gray-600 mt-1 flex items-center gap-1.5">
                                                <Calendar className="h-3.5 w-3.5 text-indigo-500" />
                                                {trip.start_date?.split('T')[0] || 'TBD'}
                                                {trip.end_date ? ` – ${trip.end_date.split('T')[0]}` : ''}
                                            </p>
                                        )}
                                        {trip.description && (
                                            <p className="text-xs text-gray-600 mt-2">{trip.description}</p>
                                        )}
                                    </div>

                                    <div className="p-4 space-y-5">
                                        {trip.legs.map((leg, idx) => (
                                            <div key={`${trip.id}-leg-${idx}`} className="space-y-3">
                                                <div className="flex items-center justify-between border-b border-gray-100 pb-1.5">
                                                    <h4 className="text-sm font-bold text-indigo-900 flex items-center gap-1.5">
                                                        <MapPin className="h-4 w-4 text-indigo-500" />
                                                        {leg.name || `Stop ${idx + 1}`}
                                                    </h4>
                                                    {leg.start_date && (
                                                        <span className="text-xs text-gray-500">
                                                            {leg.start_date.split('T')[0]}
                                                            {leg.end_date ? ` – ${leg.end_date.split('T')[0]}` : ''}
                                                        </span>
                                                    )}
                                                </div>

                                                {leg.lodging && leg.lodging.length > 0 && (
                                                    <div className="space-y-1.5">
                                                        <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                                                            Lodging
                                                        </p>
                                                        {leg.lodging.map((l) => (
                                                            <div
                                                                key={l.id}
                                                                className={`rounded-lg p-2.5 border text-xs ${l.booked ? 'bg-green-50 border-green-200' : 'bg-gray-50 border-gray-200'}`}
                                                            >
                                                                <div className="font-semibold text-gray-900 flex items-center gap-1.5">
                                                                    <Home className="h-3.5 w-3.5 text-indigo-600" />
                                                                    <span>{l.name}</span>
                                                                    {l.booked && (
                                                                        <span className="ml-auto text-[10px] font-bold uppercase text-green-700">
                                                                            Booked
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {l.address && (
                                                                    <p className="text-gray-600 mt-1">{l.address}</p>
                                                                )}
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}

                                                {leg.schedule && leg.schedule.length > 0 && (
                                                    <div className="space-y-2">
                                                        <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                                                            Schedule
                                                        </p>
                                                        {leg.schedule.map((day, dIdx) => (
                                                            <div key={dIdx} className="space-y-1">
                                                                <p className="text-xs font-semibold text-gray-700">
                                                                    {day.date.split('T')[0]}
                                                                </p>
                                                                {day.activities.map((act, aIdx) => (
                                                                    <div
                                                                        key={aIdx}
                                                                        className="rounded-lg bg-gray-50 border border-gray-100 px-3 py-2 text-xs"
                                                                    >
                                                                        <div className="flex items-center justify-between gap-2">
                                                                            <span className="font-semibold text-gray-900">
                                                                                {act.description}
                                                                            </span>
                                                                            <span className="text-gray-500 flex items-center gap-1 shrink-0">
                                                                                <Clock className="h-3 w-3" />
                                                                                {act.time}
                                                                            </span>
                                                                        </div>
                                                                        {act.location_name && (
                                                                            <p className="text-gray-500 mt-0.5">{act.location_name}</p>
                                                                        )}
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            )}
        </>
    )
}
