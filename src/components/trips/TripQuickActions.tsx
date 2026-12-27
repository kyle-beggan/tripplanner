'use client'

import { useEffect, useState } from 'react'
import { Share2, CalendarPlus } from 'lucide-react'
import { toast } from 'sonner'
import { triggerHaptic } from '@/lib/native'
import { shareContent } from '@/lib/mobile-utils'
import { saveOfflineTrip, type CachedLeg } from '@/lib/offline-cache'

interface TripQuickActionsProps {
    tripId: string
    tripName: string
    description?: string | null
    startDate?: string | null
    endDate?: string | null
    ownerName?: string | null
    legs: CachedLeg[]
}

export default function TripQuickActions({
    tripId,
    tripName,
    description,
    startDate,
    endDate,
    ownerName,
    legs,
}: TripQuickActionsProps) {
    const [sharing, setSharing] = useState(false)

    // Automatically cache this trip locally on the device for airplane-mode / offline viewing
    useEffect(() => {
        saveOfflineTrip({
            id: tripId,
            name: tripName,
            description,
            start_date: startDate,
            end_date: endDate,
            owner_name: ownerName,
            legs,
        })
    }, [tripId, tripName, description, startDate, endDate, ownerName, legs])

    const handleShare = async () => {
        setSharing(true)
        void triggerHaptic('light')
        try {
            const url =
                typeof window !== 'undefined'
                    ? `${window.location.origin}/trips/${tripId}`
                    : `https://lfgplaces.com/trips/${tripId}`

            const dateRange = startDate
                ? endDate && endDate !== startDate
                    ? ` (${startDate.split('T')[0]} to ${endDate.split('T')[0]})`
                    : ` (${startDate.split('T')[0]})`
                : ''

            const result = await shareContent({
                title: tripName,
                text: `Join me on ${tripName}${dateRange} on LFG Places!`,
                url,
            })

            if (result === 'copied') {
                void triggerHaptic('success')
                toast.success('Trip link copied to clipboard!')
            } else if (result === 'shared') {
                void triggerHaptic('success')
            }
        } catch {
            toast.error('Unable to share trip right now.')
        } finally {
            setSharing(false)
        }
    }

    const handleAddToCalendar = () => {
        void triggerHaptic('light')
        toast.info('Opening calendar export...')
        window.location.href = `/api/trips/${tripId}/calendar`
    }

    return (
        <>
            <button
                type="button"
                onClick={handleShare}
                disabled={sharing}
                title="Share Trip"
                className="inline-flex w-full sm:w-auto items-center justify-center gap-1 sm:gap-1.5 rounded-xl bg-white px-1.5 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold text-gray-900 shadow-sm ring-1 ring-inset ring-gray-200 hover:bg-gray-50 active:scale-95 transition-all disabled:opacity-50 whitespace-nowrap"
            >
                <Share2 className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-indigo-600 shrink-0" />
                <span>Share</span>
            </button>

            <button
                type="button"
                onClick={handleAddToCalendar}
                title="Add trip & itinerary to your calendar"
                className="inline-flex w-full sm:w-auto items-center justify-center gap-1 sm:gap-1.5 rounded-xl bg-white px-1.5 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold text-gray-900 shadow-sm ring-1 ring-inset ring-gray-200 hover:bg-gray-50 active:scale-95 transition-all whitespace-nowrap"
            >
                <CalendarPlus className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-indigo-600 shrink-0" />
                <span className="hidden sm:inline">Add to Calendar</span>
                <span className="sm:hidden">Calendar</span>
            </button>
        </>
    )
}
