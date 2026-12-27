'use client'

import Link from 'next/link'
import { Calendar, Trash2, MapPin, ChevronRight, User } from 'lucide-react'
import { format } from 'date-fns'
import { deleteTrip } from '@/app/trips/actions'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import ConfirmationModal from '@/components/ui/ConfirmationModal'
import TripInviteButton from './TripInviteButton'
import { triggerHaptic } from '@/lib/native'

interface TripLeg {
    name: string
    start_date: string | null
    end_date: string | null
    activities: string[]
}

interface Trip {
    id: string
    name: string
    description: string | null
    start_date: string | null
    end_date: string | null
    location?: string | null
    locations?: TripLeg[] | null
    owner_id: string
    owner_name?: string
}

interface TripCardProps {
    trip: Trip
    currentUserId: string
    isAdmin?: boolean
}

export default function TripCard({ trip, currentUserId, isAdmin }: TripCardProps) {
    const isOwner = trip.owner_id === currentUserId
    const canDelete = isOwner || isAdmin
    const [isDeleting, setIsDeleting] = useState(false)
    const [showDeleteModal, setShowDeleteModal] = useState(false)
    const router = useRouter()

    const handleDeleteClick = (e: React.MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
        void triggerHaptic('light')
        setShowDeleteModal(true)
    }

    const handleConfirmDelete = async () => {
        setIsDeleting(true)
        try {
            await deleteTrip(trip.id)
            void triggerHaptic('success')
            toast.success('Trip deleted successfully')
            router.refresh()
            setShowDeleteModal(false)
        } catch (error) {
            toast.error('Failed to delete trip')
            console.error(error)
        } finally {
            setIsDeleting(false)
        }
    }

    const formatDate = (dateString: string | null | undefined, formatStr: string = 'MMM d, yyyy') => {
        if (!dateString) return ''
        try {
            const datePart = dateString.split('T')[0]
            const parts = datePart.split('-')
            if (parts.length !== 3) return ''
            const [year, month, day] = parts.map(Number)
            if (isNaN(year) || isNaN(month) || isNaN(day)) return ''
            const date = new Date(year, month - 1, day)
            if (isNaN(date.getTime())) return ''
            return format(date, formatStr)
        } catch {
            return ''
        }
    }

    const checkIsLive = () => {
        if (!trip.start_date || !trip.end_date) return false
        try {
            const startStr = trip.start_date.split('T')[0]
            const endStr = trip.end_date.split('T')[0]
            const [sY, sM, sD] = startStr.split('-').map(Number)
            const [eY, eM, eD] = endStr.split('-').map(Number)
            const start = new Date(sY, sM - 1, sD)
            const end = new Date(eY, eM - 1, eD)
            end.setHours(23, 59, 59, 999)
            const now = new Date()
            return now >= start && now <= end
        } catch {
            return false
        }
    }
    const isLive = checkIsLive()
    const locs = Array.isArray(trip.locations) && trip.locations.length > 0 ? trip.locations : []

    return (
        <>
            <div className="group relative flex flex-col overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-gray-200/80 hover:shadow-md transition-all">
                {/* Subtle accent strip */}
                <div className={`h-1.5 w-full ${isLive ? 'bg-gradient-to-r from-emerald-500 to-teal-500' : 'bg-gradient-to-r from-indigo-500 to-purple-500'}`} />

                {/* Tappable Main Card Area */}
                <Link
                    href={`/trips/${trip.id}`}
                    onClick={() => void triggerHaptic('medium')}
                    className="flex flex-1 flex-col p-4 sm:p-5 active:bg-gray-50/80 transition-colors"
                >
                    <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                                <h3 className="text-lg sm:text-xl font-bold text-gray-900 truncate">
                                    {trip.name}
                                </h3>
                                {isLive && (
                                    <span className="inline-flex shrink-0 items-center gap-1 px-2 py-0.5 bg-emerald-600 text-white rounded-full text-[10px] font-bold shadow-xs">
                                        <span className="relative flex h-1.5 w-1.5">
                                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75" />
                                            <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-white" />
                                        </span>
                                        LIVE
                                    </span>
                                )}
                            </div>

                            {locs.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                                    {locs.map((leg, idx) => (
                                        <span
                                            key={idx}
                                            className="inline-flex items-center gap-1 bg-indigo-50 px-2.5 py-0.5 rounded-full text-xs font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-600/10"
                                        >
                                            <MapPin className="h-3 w-3 shrink-0" />
                                            <span className="truncate max-w-[180px]">{typeof leg === 'string' ? leg : leg.name}</span>
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>

                        <ChevronRight className="h-5 w-5 shrink-0 text-gray-300 group-hover:text-indigo-500 group-hover:translate-x-0.5 transition-all mt-1" />
                    </div>

                    {trip.description && (
                        <p className="mt-3 text-xs sm:text-sm leading-relaxed text-gray-600 line-clamp-2">
                            {trip.description}
                        </p>
                    )}

                    <div className="mt-4 pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
                        <span className="inline-flex items-center gap-1.5 font-medium text-gray-700">
                            <Calendar className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                            <span>
                                {trip.start_date ? formatDate(trip.start_date, 'MMM d') : 'TBD'}
                                {trip.end_date && ` – ${formatDate(trip.end_date, 'MMM d, yyyy')}`}
                            </span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-gray-500 truncate">
                            <User className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                            <span className="truncate">{trip.owner_name || 'Host'}</span>
                        </span>
                    </div>
                </Link>

                {/* Bottom Action Footer */}
                <div className="border-t border-gray-100 bg-gray-50/70 px-4 py-2.5 flex items-center justify-between gap-2">
                    <Link
                        href={`/trips/${trip.id}`}
                        onClick={() => void triggerHaptic('medium')}
                        className="inline-flex items-center justify-center rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-indigo-700 shadow-xs ring-1 ring-inset ring-indigo-200/80 hover:bg-indigo-50 active:scale-95 transition-all"
                    >
                        Open Trip
                    </Link>

                    <div className="flex items-center gap-2">
                        <TripInviteButton
                            tripId={trip.id}
                            tripName={trip.name}
                            isOwnerOrAdmin={!!canDelete}
                        />
                        {canDelete && (
                            <button
                                type="button"
                                onClick={handleDeleteClick}
                                className="inline-flex items-center justify-center rounded-xl p-2 text-gray-400 hover:bg-red-50 hover:text-red-600 active:scale-95 transition-all"
                                aria-label="Delete trip"
                                title="Delete trip"
                            >
                                <Trash2 className="h-4 w-4" />
                            </button>
                        )}
                    </div>
                </div>
            </div>

            <ConfirmationModal
                isOpen={showDeleteModal}
                onClose={() => setShowDeleteModal(false)}
                onConfirm={handleConfirmDelete}
                title="Delete Trip"
                message="Are you sure you want to delete this trip? This action cannot be undone and will remove all associated data."
                confirmLabel="Delete Trip"
                isDestructive={true}
                isLoading={isDeleting}
            />
        </>
    )
}
