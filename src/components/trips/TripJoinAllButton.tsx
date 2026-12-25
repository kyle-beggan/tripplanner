'use client'

import { useState } from 'react'
import { Loader2, Lock, Plus, X } from 'lucide-react'
import { joinAllTripActivities, unjoinAllTripActivities } from '@/app/trips/actions'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { triggerHaptic } from '@/lib/native'

interface TripJoinAllButtonProps {
    tripId: string
    joinedCount: number
    totalCount: number
    isUserGoing: boolean
}

export default function TripJoinAllButton({ tripId, joinedCount, totalCount, isUserGoing }: TripJoinAllButtonProps) {
    const [loading, setLoading] = useState(false)
    const router = useRouter()

    const handleJoinAll = async () => {
        if (loading) return
        void triggerHaptic('medium')
        setLoading(true)
        try {
            const result = await joinAllTripActivities(tripId)
            if (result.success) {
                void triggerHaptic('success')
                router.refresh()
            } else {
                toast.error('Failed to join all activities')
            }
        } catch (error) {
            console.error('Error joining all:', error)
            toast.error('An error occurred')
        } finally {
            setLoading(false)
        }
    }

    const handleUnjoinAll = async () => {
        if (loading) return
        void triggerHaptic('light')
        setLoading(true)
        try {
            const result = await unjoinAllTripActivities(tripId)
            if (result.success) {
                void triggerHaptic('success')
                router.refresh()
            } else {
                toast.error('Failed to unjoin all activities')
            }
        } catch (error) {
            console.error('Error unjoining all:', error)
            toast.error('An error occurred')
        } finally {
            setLoading(false)
        }
    }

    const isFullyJoined = totalCount > 0 && joinedCount === totalCount
    const hasJoinedAny = joinedCount > 0

    return (
        <div className="flex items-center gap-2">
            {!isFullyJoined && (
                !isUserGoing ? (
                    <button
                        type="button"
                        onClick={() => {
                            void triggerHaptic('light')
                            toast.info('RSVP to this trip first to join activities.')
                            window.dispatchEvent(new CustomEvent('open-rsvp-modal'))
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[10px] sm:text-xs font-semibold rounded-full transition-all whitespace-nowrap bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 active:scale-95"
                    >
                        <Lock className="w-3.5 h-3.5" />
                        RSVP to Join Activities
                    </button>
                ) : (
                    <button
                        onClick={handleJoinAll}
                        disabled={loading}
                        className={`
                            inline-flex items-center gap-1.5 px-3 py-1.5 text-[10px] sm:text-xs font-medium rounded-full transition-all whitespace-nowrap
                            bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm hover:shadow active:scale-95
                            ${loading ? 'opacity-70 cursor-wait' : ''}
                        `}
                    >
                        {loading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                            <Plus className="w-3.5 h-3.5" />
                        )}
                        {joinedCount > 0 ? 'Join Remaining' : 'Join All Activities'}
                    </button>
                )
            )}

            {hasJoinedAny && (
                <button
                    onClick={handleUnjoinAll}
                    disabled={loading}
                    className={`
                        inline-flex items-center gap-1.5 px-3 py-1.5 text-[10px] sm:text-xs font-medium rounded-full transition-all whitespace-nowrap
                        ${isFullyJoined
                            ? 'bg-red-50 text-red-700 hover:bg-red-100 border border-red-200'
                            : 'text-gray-500 hover:text-red-600 hover:bg-gray-100'
                        }
                        ${loading ? 'opacity-70 cursor-wait' : ''}
                    `}
                >
                    {loading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                        <X className="w-3.5 h-3.5" />
                    )}
                    {isFullyJoined ? 'Leave All Activities' : 'Leave All'}
                </button>
            )}
        </div>
    )
}
