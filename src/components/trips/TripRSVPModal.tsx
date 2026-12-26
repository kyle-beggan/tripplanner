'use client'

import { useState, useEffect } from 'react'
import { createClient } from '@/utils/supabase/client'
import { useRouter } from 'next/navigation'
import { Dialog, DialogBackdrop, DialogPanel, DialogTitle } from '@headlessui/react'
import { X, Plus, Trash2, Loader2, Calendar, Users } from 'lucide-react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { triggerHaptic } from '@/lib/native'

interface TripRSVPModalProps {
    isOpen: boolean
    onClose: () => void
    trip: any // Using any for now to avoid strict type issues with new columns
    initialData?: any
}


export default function TripRSVPModal({ isOpen, onClose, trip, initialData }: TripRSVPModalProps) {
    const supabase = createClient()
    const router = useRouter()
    const [loading, setLoading] = useState(false)

    const [status, setStatus] = useState<'going' | 'declined'>('going')
    const [arrivalDate, setArrivalDate] = useState('')
    const [departureDate, setDepartureDate] = useState('')
    const [selectedActivities, setSelectedActivities] = useState<string[]>([])

    // Initialize form with existing data
    useEffect(() => {
        if (initialData) {
            setStatus(initialData.status || 'going')
            setArrivalDate(initialData.arrival_date ? new Date(initialData.arrival_date).toISOString().split('T')[0] : '')
            setDepartureDate(initialData.departure_date ? new Date(initialData.departure_date).toISOString().split('T')[0] : '')
            setDepartureDate(initialData.departure_date ? new Date(initialData.departure_date).toISOString().split('T')[0] : '')
            setSelectedActivities(Array.isArray(initialData.interested_activities) ? initialData.interested_activities : [])
        } else {
            // Reset if no data (fresh RSVP)
            setStatus('going')
            setArrivalDate('')
            setDepartureDate('')
            setDepartureDate('')
            setSelectedActivities([])
        }
    }, [initialData, isOpen])


    const toggleActivity = (activity: string) => {
        if (selectedActivities.includes(activity)) {
            setSelectedActivities(selectedActivities.filter(a => a !== activity))
        } else {
            setSelectedActivities([...selectedActivities, activity])
        }
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        setLoading(true)

        try {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) throw new Error('Not authenticated')

            const { error } = await supabase
                .from('trip_participants')
                .upsert({
                    trip_id: trip.id,
                    user_id: user.id,
                    status,
                    arrival_date: arrivalDate || null,
                    departure_date: departureDate || null,
                    guests: [],
                    interested_activities: selectedActivities
                }, {
                    onConflict: 'trip_id,user_id'
                })

            if (error) throw error

            void triggerHaptic('success')
            toast.success('RSVP updated successfully')
            router.refresh()
            onClose()
        } catch (error) {
            console.error('Error updating RSVP:', error)
            toast.error('Failed to save RSVP. Please try again.')
        } finally {
            setLoading(false)
        }
    }

    return (
        <Dialog open={isOpen} onClose={onClose} className="relative z-50">
            <DialogBackdrop
                transition
                className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm transition-opacity data-[closed]:opacity-0 data-[enter]:duration-300 data-[leave]:duration-200 data-[enter]:ease-out data-[leave]:ease-in"
            />

            <div className="fixed inset-0 z-10 w-screen overflow-y-auto overscroll-contain">
                <div className="flex min-h-full items-end justify-center p-0 text-center sm:items-center sm:p-4">
                    <DialogPanel
                        transition
                        className="relative w-full transform overflow-hidden rounded-t-3xl sm:rounded-2xl bg-white px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-left shadow-2xl transition-all data-[closed]:translate-y-6 data-[closed]:opacity-0 data-[enter]:duration-300 data-[leave]:duration-200 data-[enter]:ease-out data-[leave]:ease-in sm:my-8 sm:max-w-xl sm:p-6 max-h-[90dvh] overflow-y-auto overscroll-contain"
                    >
                        <div className="flex justify-center pb-3 sm:hidden">
                            <div className="h-1 w-10 rounded-full bg-gray-300" />
                        </div>

                        <div className="absolute right-3 top-3 sm:right-4 sm:top-4">
                            <button
                                type="button"
                                onClick={onClose}
                                className="rounded-full p-2 bg-white text-gray-400 hover:text-gray-600 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            >
                                <span className="sr-only">Close</span>
                                <X className="h-5 w-5" aria-hidden="true" />
                            </button>
                        </div>

                        <form onSubmit={handleSubmit}>
                            <div className="sm:flex sm:items-start">
                                <div className="mt-1 sm:mt-0 text-left w-full">
                                    <DialogTitle as="h3" className="text-lg sm:text-xl font-bold leading-6 text-gray-900 mb-5 pr-8">
                                        {initialData ? 'Update your RSVP' : 'RSVP for ' + trip.name}
                                    </DialogTitle>

                                    {/* Status Selection */}
                                    <div className="mb-6">
                                        <label className="text-sm font-semibold text-gray-900">Are you going?</label>
                                        <div className="mt-2.5 flex gap-3">
                                            <label className={`flex flex-1 cursor-pointer items-center justify-center rounded-xl border py-3.5 text-sm font-semibold transition-all sm:flex-initial sm:min-w-[140px] ${status === 'going' ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : 'bg-white text-gray-900 border-gray-300 hover:bg-gray-50'}`}>
                                                <input
                                                    type="radio"
                                                    name="status"
                                                    value="going"
                                                    checked={status === 'going'}
                                                    onChange={() => setStatus('going')}
                                                    className="sr-only"
                                                />
                                                <span>Yes, I&apos;m In!</span>
                                            </label>
                                            <label className={`flex flex-1 cursor-pointer items-center justify-center rounded-xl border py-3.5 text-sm font-semibold transition-all sm:flex-initial sm:min-w-[140px] ${status === 'declined' ? 'bg-red-600 text-white border-red-600 shadow-sm' : 'bg-white text-gray-900 border-gray-300 hover:bg-gray-50'}`}>
                                                <input
                                                    type="radio"
                                                    name="status"
                                                    value="declined"
                                                    checked={status === 'declined'}
                                                    onChange={() => setStatus('declined')}
                                                    className="sr-only"
                                                />
                                                <span>Can&apos;t Make It</span>
                                            </label>
                                        </div>
                                    </div>

                                    {status === 'going' && (
                                        <>
                                            {/* Dates */}
                                            <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                                                <div>
                                                    <label htmlFor="arrival" className="block text-sm font-medium text-gray-700">Arrival Date</label>
                                                    <div className="mt-1 relative rounded-md shadow-sm">
                                                        <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                                                            <Calendar className="h-4 w-4 text-gray-400" aria-hidden="true" />
                                                        </div>
                                                        <input
                                                            type="date"
                                                            id="arrival"
                                                            value={arrivalDate}
                                                            onChange={(e) => setArrivalDate(e.target.value)}
                                                            min={trip.start_date ? new Date(trip.start_date).toISOString().split('T')[0] : undefined}
                                                            max={trip.end_date ? new Date(trip.end_date).toISOString().split('T')[0] : undefined}
                                                            className="block w-full rounded-md border-gray-300 pl-10 focus:border-indigo-500 focus:ring-indigo-500 sm:text-sm"
                                                        />
                                                    </div>
                                                </div>
                                                <div>
                                                    <label htmlFor="departure" className="block text-sm font-medium text-gray-700">Departure Date</label>
                                                    <div className="mt-1 relative rounded-md shadow-sm">
                                                        <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                                                            <Calendar className="h-4 w-4 text-gray-400" aria-hidden="true" />
                                                        </div>
                                                        <input
                                                            type="date"
                                                            id="departure"
                                                            value={departureDate}
                                                            onChange={(e) => setDepartureDate(e.target.value)}
                                                            min={trip.start_date ? new Date(trip.start_date).toISOString().split('T')[0] : undefined}
                                                            max={trip.end_date ? new Date(trip.end_date).toISOString().split('T')[0] : undefined}
                                                            className="block w-full rounded-md border-gray-300 pl-10 focus:border-indigo-500 focus:ring-indigo-500 sm:text-sm"
                                                        />
                                                    </div>
                                                </div>
                                            </div>


                                            {/* Activities */}
                                            {trip.activities && trip.activities.length > 0 && (
                                                <div className="mb-6">
                                                    <label className="block text-sm font-medium text-gray-700 mb-2">Interested Activities</label>
                                                    <div className="space-y-2">
                                                        {trip.activities.map((activity: string, index: number) => (
                                                            <label key={index} className="flex items-center">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={selectedActivities.includes(activity)}
                                                                    onChange={() => toggleActivity(activity)}
                                                                    className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-600"
                                                                />
                                                                <span className="ml-2 text-sm text-gray-900">{activity}</span>
                                                            </label>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                        </>
                                    )}
                                </div>
                            </div>
                            <div className="mt-6 sm:mt-4 sm:flex sm:flex-row-reverse gap-3">
                                <button
                                    type="submit"
                                    disabled={loading}
                                    className="inline-flex w-full justify-center items-center rounded-xl bg-indigo-600 px-4 py-3 sm:py-2.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-500 sm:w-auto disabled:opacity-50"
                                >
                                    {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                    Save RSVP
                                </button>
                                <button
                                    type="button"
                                    onClick={onClose}
                                    className="mt-2.5 sm:mt-0 inline-flex w-full justify-center items-center rounded-xl bg-white px-4 py-3 sm:py-2.5 text-sm font-semibold text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 hover:bg-gray-50 sm:w-auto"
                                >
                                    Cancel
                                </button>
                            </div>
                        </form>
                    </DialogPanel>
                </div>
            </div>
        </Dialog>
    )
}
