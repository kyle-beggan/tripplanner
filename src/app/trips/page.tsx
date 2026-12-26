import { createClient } from '@/utils/supabase/server'
import { getUserProfile } from '@/utils/get-user-profile'
import TripCard from '@/components/trips/TripCard'
import Link from 'next/link'
import { Plus, Compass } from 'lucide-react'

export default async function MyTripsPage() {
    const { user, profile } = await getUserProfile()
    const supabase = await createClient()

    if (!user) return null

    const { data: trips, error } = await supabase.rpc('get_user_trips', {
        query_user_id: user.id
    })

    if (error) {
        console.error('Error fetching trips:', error)
    }

    return (
        <div className="px-4 py-5 sm:p-8 max-w-7xl mx-auto">
            <div className="flex items-center justify-between gap-3 mb-5 sm:mb-8">
                <div className="min-w-0">
                    <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900">
                        Trips
                    </h1>
                    <p className="mt-0.5 text-xs sm:text-sm text-gray-500">
                        {trips && trips.length > 0
                            ? 'Tap a trip to view schedule, lodging & weather.'
                            : "You haven't planned any trips yet."}
                    </p>
                </div>
                <Link
                    href="/trips/new"
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-indigo-600 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-indigo-500 active:scale-95 transition-all"
                >
                    <Plus className="h-4 w-4" strokeWidth={2.5} />
                    <span>New Trip</span>
                </Link>
            </div>

            {!trips || trips.length === 0 ? (
                <div className="text-center py-16 px-6 bg-white rounded-3xl border border-gray-200/80 shadow-xs">
                    <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                        <Compass className="h-7 w-7" />
                    </div>
                    <h3 className="text-base font-bold text-gray-900">No trips found</h3>
                    <p className="mt-1 text-sm text-gray-500 max-w-xs mx-auto">
                        Get started by creating a new group adventure.
                    </p>
                    <div className="mt-6">
                        <Link
                            href="/trips/new"
                            className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-500 active:scale-95 transition-all"
                        >
                            <Plus className="h-4 w-4" strokeWidth={2.5} />
                            Plan a Trip
                        </Link>
                    </div>
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-4 sm:gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {trips.map((trip: any) => (
                        <TripCard
                            key={trip.id}
                            trip={trip}
                            currentUserId={user.id}
                            isAdmin={profile?.role === 'admin'}
                        />
                    ))}
                </div>
            )}
        </div>
    )
}
