import { createClient } from '@/utils/supabase/server'

export interface TripActionContextOptions {
    tripSelect?: string
    includeProfile?: boolean
    includeParticipant?: boolean
}

export async function getTripActionContext(
    tripId: string,
    {
        tripSelect = 'owner_id, locations',
        includeProfile = true,
        includeParticipant = false,
    }: TripActionContextOptions = {}
) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
        return { supabase, user: null, profile: null, trip: null, isOwner: false, isAdmin: false, isGoing: false }
    }

    const tripPromise = supabase
        .from('trips')
        .select(tripSelect)
        .eq('id', tripId)
        .single()

    const profilePromise = includeProfile
        ? supabase.from('profiles').select('role, full_name, first_name, username, avatar_url').eq('id', user.id).single()
        : Promise.resolve({ data: null })

    const participantPromise = includeParticipant
        ? supabase
            .from('trip_participants')
            .select('status')
            .eq('trip_id', tripId)
            .eq('user_id', user.id)
            .maybeSingle()
        : Promise.resolve({ data: null })

    const [{ data: trip }, { data: profile }, { data: participant }] = await Promise.all([
        tripPromise,
        profilePromise,
        participantPromise,
    ])

    const tripRow = trip as any
    const profileRow = profile as {
        role?: string | null
        full_name?: string | null
        first_name?: string | null
        username?: string | null
        avatar_url?: string | null
    } | null
    const isOwner = tripRow?.owner_id === user.id
    const isAdmin = profileRow?.role === 'admin'
    const isGoing = (participant as any)?.status === 'going'

    return { supabase, user, profile: profileRow, trip: tripRow, isOwner, isAdmin, isGoing }
}

function parseTimeToSortableNumber(time: string | undefined): number {
    if (!time) return 0
    const colonIdx = time.indexOf(':')
    if (colonIdx === -1) return Number(time) || 0
    const hours = Number(time.slice(0, colonIdx)) || 0
    const minutes = Number(time.slice(colonIdx + 1)) || 0
    return hours * 100 + minutes
}

export function sortActivitiesByTime<T extends { time?: string }>(activities: T[]): T[] {
    return activities.sort((a, b) => parseTimeToSortableNumber(a.time) - parseTimeToSortableNumber(b.time))
}
