import { createClient } from '@/utils/supabase/server'
import { getUserProfile } from '@/utils/get-user-profile'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { Calendar, ArrowLeft, User, Users, ImageIcon, Music, PlaneLanding, PlaneTakeoff } from 'lucide-react'
import { format, differenceInDays } from 'date-fns'
import TripRSVPButton from '@/components/trips/TripRSVPButton'
import TripLegs from '@/components/trips/TripLegs'
import TripInviteButton from '@/components/trips/TripInviteButton'
import TripCostSummary from '@/components/trips/TripCostSummary'
import FlightEstimateCard from '@/components/trips/FlightEstimateCard'
import TripJoinAllButton from '@/components/trips/TripJoinAllButton'
import CollapsibleSection from '@/components/ui/CollapsibleSection'
import TripPhotosSection from '@/components/trips/TripPhotosSection'
import TripPlaylistSection from '@/components/trips/TripPlaylistSection'
import type { TripPlaylistLinks, TripPlaylistSong } from '@/lib/playlist-types'
import TripDetailsSection from '@/components/trips/TripDetailsSection'
import LiveTripStatus from '@/components/trips/LiveTripStatus'
import TripHeaderGoingButton from '@/components/trips/TripHeaderGoingButton'
import TripFloatingNav from '@/components/trips/TripFloatingNav'
import TripQuickActions from '@/components/trips/TripQuickActions'
import RsvpRequiredBanner from '@/components/trips/RsvpRequiredBanner'
import TripChatButton from '@/components/trips/TripChatButton'

const TripWalkthrough = dynamic(() => import('@/components/trips/TripWalkthrough'))

interface ScheduledActivity {
    time: string
    description: string
    estimated_cost?: number
    location_name?: string
    participants?: string[]
    creator_id?: string
}

interface DailySchedule {
    date: string
    activities: ScheduledActivity[]
}

interface TripPhotoEntry {
    url: string
    uploaded_by?: string
    uploaded_by_name?: string
    created_at?: string
}

interface TripLeg {
    name: string
    start_date: string | null
    end_date: string | null
    activities: string[]
    schedule?: DailySchedule[]
    lodging?: Lodging[]
    photos?: Array<string | TripPhotoEntry>
    playlist?: TripPlaylistSong[]
    playlist_links?: TripPlaylistLinks
}

interface Lodging {
    id: string
    name: string
    address: string
    type: 'hotel' | 'airbnb' | 'other'
    price_level?: number
    rating?: number
    user_rating_count?: number
    google_maps_uri?: string
    website_uri?: string
    booked: boolean
    estimated_cost_per_person?: number
    total_cost?: number
    lat?: number
    lng?: number
}

interface PageProps {
    params: Promise<{
        id: string
    }>
}

export default async function TripDetailsPage({ params }: PageProps) {
    const [{ id: rawId }, supabase, { user, profile }] = await Promise.all([
        params,
        createClient(),
        getUserProfile()
    ])
    const id = typeof rawId === 'string' ? rawId.trim() : ''

    if (!id || id.length < 32) {
        console.error('Invalid ID:', id)
        notFound()
    }

    // Fetch core data in parallel (reusing RootLayout's cached user/profile)
    const [
        { data: trip, error: tripError },
        { data: participantsData, error: participantsError },
        { data: activitiesData },
        chatReadResult
    ] = await Promise.all([
        supabase
            .from('trips')
            .select('*')
            .eq('id', id)
            .single(),
        supabase.from('trip_participants').select(`
            id,
            user_id,
            status,
            role,
            guests,
            arrival_date,
            departure_date,
            is_flying,
            interested_activities,
            profile:profiles!trip_participants_user_id_fkey(
                first_name,
                last_name,
                full_name,
                avatar_url,
                username
            )
        `).eq('trip_id', id),
        supabase.from('activities').select('name, requires_gps').order('name', { ascending: true }),
        user
            ? supabase
                .from('trip_chat_reads')
                .select('last_read_at')
                .eq('trip_id', id)
                .eq('user_id', user.id)
                .maybeSingle()
            : Promise.resolve({ data: null, error: null })
    ])

    let unreadChatCount = 0
    if (user && !chatReadResult.error) {
        const lastReadAt = chatReadResult.data?.last_read_at as string | undefined
        let unreadQuery = supabase
            .from('trip_messages')
            .select('id', { count: 'exact', head: true })
            .eq('trip_id', id)
            .neq('user_id', user.id)
        if (lastReadAt) {
            unreadQuery = unreadQuery.gt('created_at', lastReadAt)
        }
        const { count, error: unreadErr } = await unreadQuery
        if (!unreadErr && typeof count === 'number') {
            unreadChatCount = count
        }
    }

    if (tripError || !trip) {
        console.error('Trip fetch error details:', {
            message: tripError?.message,
            details: tripError?.details,
            hint: tripError?.hint,
            code: tripError?.code
        })
        notFound()
    }

    if (participantsError) {
        console.error('Participants fetch error:', participantsError)
    }

    // Reuse owner profile from participants if owner is already in participants list, else fetch
    const participants = (participantsData || []) as any[]
    const ownerParticipant = participants.find(p => p.user_id === trip.owner_id)
    let owner: { full_name?: string | null; avatar_url?: string | null } | null =
        ownerParticipant?.profile
            ? (Array.isArray(ownerParticipant.profile) ? ownerParticipant.profile[0] : ownerParticipant.profile)
            : null

    if (!owner) {
        const { data: ownerData } = await supabase
            .from('profiles')
            .select('full_name, avatar_url')
            .eq('id', trip.owner_id)
            .single()
        owner = ownerData
    }

    const isOwner = user?.id === trip.owner_id
    const isAdmin = profile?.role === 'admin'
    const isEditable = isOwner || isAdmin

    const legs = Array.isArray(trip.locations) ? (trip.locations as TripLeg[]) : []
    const activityMap = new Map((activitiesData || []).map(a => [a.name, a]))

    // Helper to format dates consistently without timezone shifts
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
        } catch (e) {
            console.error('Date formatting error:', e)
            return ''
        }
    }

    // Single pass over participants
    const going: typeof participants = []
    const notComing: typeof participants = []
    let totalConfirmed = 0
    let userParticipation: (typeof participants)[number] | null = null

    for (const p of participants) {
        if (user && p.user_id === user.id) {
            userParticipation = p
        }
        if (p.status === 'going') {
            going.push(p)
            totalConfirmed += 1 + (Array.isArray(p.guests) ? p.guests.length : 0)
        } else if (p.status === 'declined') {
            notComing.push(p)
        }
    }

    const isUserGoing = userParticipation?.status === 'going'
    const estimatedParticipantsCount = trip.estimated_participants || 1

    // Live Trip Detection (use America/New_York so AWS UTC server matches US Eastern dates)
    const now = new Date()
    const etDateFormatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/New_York',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    })
    const todayStr = etDateFormatter.format(now)
    const tomorrowStr = etDateFormatter.format(new Date(now.getTime() + 24 * 60 * 60 * 1000))
    const nowTime = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).format(now)

    let isLive = false
    if (trip.start_date && trip.end_date) {
        const startDay = String(trip.start_date).split('T')[0]
        const endDay = String(trip.end_date).split('T')[0]
        isLive = todayStr >= startDay && todayStr <= endDay
    }

    // Single pass over legs for lodging cost, activity costs/counts, photos, and live status
    let lodgingEstPerPerson = 0
    let totalActivityPotential = 0
    let myActivityCost = 0
    let totalActivities = 0
    let joinedActivities = 0
    const allPhotos: { url: string; activityName: string; isTripPhoto?: boolean; uploadedBy?: string | null }[] = []
    const playlistSongs: TripPlaylistSong[] = Array.isArray(legs[0]?.playlist) ? legs[0].playlist : []
    const playlistLinks: TripPlaylistLinks | null = legs[0]?.playlist_links || null
    const musicNightCount = playlistSongs.filter((s) => s.is_music_night).length
    let currentActivity: (ScheduledActivity & { legIndex?: number; dayDate?: string }) | null = null
    let nextActivity: (ScheduledActivity & { legIndex?: number; dayDate?: string }) | null = null
    let foundLiveDay = false

    for (let legIdx = 0; legIdx < legs.length; legIdx++) {
        const leg = legs[legIdx]
        if (Array.isArray(leg.photos)) {
            for (const entry of leg.photos) {
                if (typeof entry === 'string' && entry) {
                    allPhotos.push({ url: entry, activityName: 'Trip Photos', isTripPhoto: true })
                } else if (entry && typeof entry === 'object' && entry.url) {
                    allPhotos.push({
                        url: entry.url,
                        activityName: 'Trip Photos',
                        isTripPhoto: true,
                        uploadedBy: entry.uploaded_by || null,
                    })
                }
            }
        }
        const legLodging = leg.lodging || []
        const nights = leg.start_date && leg.end_date
            ? differenceInDays(new Date(leg.end_date), new Date(leg.start_date))
            : 0

        for (const l of legLodging) {
            if (l.type === 'hotel') {
                lodgingEstPerPerson += (l.estimated_cost_per_person || 0) * nights
            } else {
                lodgingEstPerPerson += (l.total_cost || 0) / estimatedParticipantsCount
            }
        }

        const schedule = leg.schedule || []
        for (const day of schedule) {
            for (const act of day.activities) {
                const cost = act.estimated_cost || 0
                totalActivityPotential += cost

                const actParticipants = act.participants || []
                if (user) {
                    totalActivities++
                    if (actParticipants.includes(user.id)) {
                        myActivityCost += cost
                        joinedActivities++
                    }
                }

                const actPhotos = (act as any).photos
                if (Array.isArray(actPhotos)) {
                    for (const url of actPhotos) {
                        allPhotos.push({ url, activityName: act.description })
                    }
                }
            }

            if (isLive && !foundLiveDay && day.date.split('T')[0] === todayStr) {
                foundLiveDay = true
                const sortedActs = [...day.activities].sort((a, b) => a.time.localeCompare(b.time))
                for (const act of sortedActs) {
                    if (act.time <= nowTime) {
                        currentActivity = { ...act, legIndex: legIdx, dayDate: todayStr }
                    } else {
                        nextActivity = { ...act, legIndex: legIdx, dayDate: todayStr }
                        break
                    }
                }
            }
        }
    }

    const hasActivities = !!user && totalActivities > 0

    // Flight estimates are handled client-side on-demand to speed up page load
    const flightEstimate = null
    const flightCost = null

    // Read dynamically at runtime so updating .env.local + restarting PM2 works without rebuilding
    const runtimeEnv = process.env
    const googleMapsApiKey =
        runtimeEnv['NEXT_PUBLIC_GOOGLE_MAPS_API_KEY'] ||
        runtimeEnv['GOOGLE_MAPS_API_KEY'] ||
        ''

    // Slim trip prop for TripRSVPButton (avoids duplicating large locations JSONB in RSC flight payload)
    const rsvpTrip = {
        id: trip.id,
        name: trip.name,
        start_date: trip.start_date,
        end_date: trip.end_date,
        activities: trip.activities
    }

    const headerImageUrl =
        typeof (trip as { header_image_url?: string | null }).header_image_url === 'string'
            ? (trip as { header_image_url?: string | null }).header_image_url!.trim()
            : ''
    const hasHeaderImage = Boolean(headerImageUrl)

    // Collect lodging + today's activities as landmarks for Marauder's Map during live trips
    const marauderLandmarks: Array<{
        id: string
        name: string
        address?: string
        locationContext?: string
        kind: 'lodging' | 'activity'
        time?: string
        lat?: number
        lng?: number
        googleMapsUri?: string
    }> = []

    if (isLive) {
        legs.forEach((leg, lIdx) => {
            const bookedFirst = [...(leg.lodging || [])].sort(
                (a, b) => Number(Boolean(b.booked)) - Number(Boolean(a.booked))
            )
            for (const l of bookedFirst) {
                marauderLandmarks.push({
                    id: `lodging-${lIdx}-${l.id}`,
                    name: l.name,
                    address: l.address,
                    locationContext: leg.name,
                    kind: 'lodging',
                    lat: l.lat,
                    lng: l.lng,
                    googleMapsUri: l.google_maps_uri,
                })
            }
            const todaySchedule = (leg.schedule || []).find(
                (d) => d.date.split('T')[0] === todayStr
            )
            if (todaySchedule?.activities) {
                todaySchedule.activities.forEach((act, aIdx) => {
                    if (act.location_name) {
                        marauderLandmarks.push({
                            id: `act-${lIdx}-${aIdx}`,
                            name: act.description,
                            address: act.location_name,
                            locationContext: leg.name,
                            kind: 'activity',
                            time: act.time,
                        })
                    }
                })
            }
        })
    }

    const destinationContext = legs[0]?.name || undefined

    return (
        <div className="min-h-full pb-12">
            {profile?.status === 'approved' && !profile?.has_seen_trip_walkthrough && (
                <TripWalkthrough />
            )}
            <TripFloatingNav hasNotComing={notComing.length > 0} />
            {/* Header */}
            <div
                id="walkthrough-header"
                className={
                    hasHeaderImage
                        ? 'relative overflow-hidden border-b border-gray-900/15 bg-gray-900'
                        : 'bg-white border-b border-gray-200/80'
                }
            >
                {hasHeaderImage && (
                    <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            src={headerImageUrl}
                            alt=""
                            aria-hidden="true"
                            className="absolute inset-0 h-full w-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-gray-950/85 via-gray-900/55 to-gray-900/45" />
                    </>
                )}
                <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-7">
                    <div className="mb-2.5 sm:mb-4">
                        <Link
                            href="/trips"
                            className={`inline-flex items-center gap-1 text-xs sm:text-sm font-semibold ${hasHeaderImage
                                    ? 'text-white/90 hover:text-white drop-shadow-xs'
                                    : 'text-indigo-600 hover:text-indigo-700'
                                }`}
                        >
                            <ArrowLeft className="h-4 w-4" />
                            Trips
                        </Link>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                        <h1
                            className={`text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight min-w-0 ${hasHeaderImage ? 'text-white drop-shadow-sm' : 'text-gray-900'
                                }`}
                        >
                            {trip.name}
                        </h1>
                        {user && (
                            <TripChatButton
                                tripId={trip.id}
                                tripName={trip.name}
                                currentUserId={user.id}
                                canPost={Boolean(isUserGoing || isOwner || isAdmin)}
                                isAdminOrOwner={Boolean(isOwner || isAdmin)}
                                initialUnreadCount={unreadChatCount}
                            />
                        )}
                    </div>
                    <div className="mt-2.5 md:flex md:items-center md:justify-between gap-4">
                        <div
                            className={`flex flex-wrap items-center gap-x-4 gap-y-2 text-xs sm:text-sm ${hasHeaderImage ? 'text-white/90' : 'text-gray-600'
                                }`}
                        >
                            <div className="flex items-center font-medium">
                                <Calendar
                                    className={`mr-1.5 h-4 w-4 flex-shrink-0 ${hasHeaderImage ? 'text-indigo-200' : 'text-indigo-500'
                                        }`}
                                />
                                {trip.start_date ? formatDate(trip.start_date, 'MMM d') : 'TBD'}
                                {trip.end_date && ` – ${formatDate(trip.end_date)}`}
                            </div>
                            <div className="flex items-center">
                                <User
                                    className={`mr-1.5 h-4 w-4 flex-shrink-0 ${hasHeaderImage ? 'text-white/75' : 'text-gray-400'
                                        }`}
                                />
                                {owner?.full_name || 'Unknown'}
                            </div>
                            <TripHeaderGoingButton totalConfirmed={totalConfirmed} />
                        </div>
                        <div className={`mt-4 grid ${isOwner ? 'grid-cols-3' : 'grid-cols-2'} sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto md:mt-0`}>
                            <TripRSVPButton
                                trip={rsvpTrip}
                                initialData={userParticipation}
                            />
                            <TripQuickActions
                                tripId={trip.id}
                                tripName={trip.name}
                                description={trip.description}
                                startDate={trip.start_date}
                                endDate={trip.end_date}
                                ownerName={owner?.full_name}
                                legs={legs.map((l) => ({
                                    name: l.name,
                                    start_date: l.start_date,
                                    end_date: l.end_date,
                                    lodging: (l.lodging || []).map((item) => ({
                                        id: item.id,
                                        name: item.name,
                                        address: item.address,
                                        booked: item.booked,
                                        estimated_cost_per_person: item.estimated_cost_per_person,
                                        lat: item.lat,
                                        lng: item.lng,
                                    })),
                                    schedule: (l.schedule || []).map((day) => ({
                                        date: day.date,
                                        activities: (day.activities || []).map((act) => ({
                                            time: act.time,
                                            description: act.description,
                                            location_name: act.location_name,
                                            estimated_cost: act.estimated_cost,
                                        })),
                                    })),
                                }))}
                            />
                            {isOwner && (
                                <Link
                                    href={`/trips/${trip.id}/edit`}
                                    className="inline-flex w-full sm:w-auto items-center justify-center rounded-xl bg-white px-1.5 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold text-gray-900 shadow-xs ring-1 ring-inset ring-gray-200 hover:bg-gray-50 active:scale-95 transition-all whitespace-nowrap"
                                >
                                    Edit Trip
                                </Link>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* Main Content */}
            <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-5 sm:space-y-8 relative">

                {user && !isUserGoing && (
                    <RsvpRequiredBanner status={userParticipation?.status} />
                )}

                {isLive && (
                    <LiveTripStatus
                        currentActivity={currentActivity}
                        nextActivity={nextActivity}
                        tripId={trip.id}
                        tripName={trip.name}
                        destinationContext={destinationContext}
                        currentUserId={user?.id}
                        canUseMaraudersMap={Boolean(user && (isUserGoing || isEditable))}
                        landmarks={marauderLandmarks}
                        googleMapsApiKey={googleMapsApiKey}
                    />
                )}
                {/* Details & Cost Summary Grid */}
                <div id="details" className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    <div>
                        <TripDetailsSection
                            tripId={trip.id}
                            tripName={trip.name}
                            description={trip.description}
                            legs={legs}
                            startDate={trip.start_date}
                            endDate={trip.end_date}
                            participants={participants}
                            isEditable={isEditable}
                            isLive={isLive}
                        />
                    </div>

                    {/* Right Column: Cost Summary */}
                    <div>
                        <TripCostSummary
                            tripId={trip.id}
                            flightEstimate={flightCost}
                            lodgingEstPerPerson={lodgingEstPerPerson}
                            activityEstPerPerson={totalActivityPotential}
                            myActivityCost={myActivityCost}
                            estimatedParticipants={trip.estimated_participants || 0}
                            initialIsFlying={userParticipation?.is_flying}
                        />
                    </div>
                </div>

                {/* Flight Estimate Row */}
                <section id="walkthrough-flights">
                    <FlightEstimateCard
                        tripId={trip.id}
                        initialEstimate={flightEstimate}
                        hasHomeAirport={!!profile?.home_airport}
                    />
                </section>

                {/* Itinerary Section */}
                <section id="itinerary" className="scroll-mt-16 sm:scroll-mt-6 bg-white shadow-sm ring-1 ring-gray-200/80 rounded-2xl p-4 sm:p-6">
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                        <h2 className="text-lg sm:text-xl font-bold text-gray-900 flex items-center gap-2">
                            Trip Itinerary
                        </h2>
                        {hasActivities && user && (
                            <TripJoinAllButton
                                tripId={trip.id}
                                joinedCount={joinedActivities}
                                totalCount={totalActivities}
                                isUserGoing={isUserGoing}
                            />
                        )}
                    </div>

                    <TripLegs
                        legs={legs}
                        tripId={trip.id}
                        isEditable={isEditable}
                        canManageBooking={isOwner || isAdmin}
                        activityMap={activityMap}
                        userId={user?.id}
                        participants={participants}
                        isUserGoing={isUserGoing}
                        googleMapsApiKey={googleMapsApiKey}
                        isLive={isLive}
                    />
                </section>

                {/* Aggregate Photos & Videos Section */}
                <CollapsibleSection
                    id="photos"
                    title="Photos & Videos"
                    badge={allPhotos.length}
                    icon={<ImageIcon className="w-5 h-5 text-indigo-500" />}
                >
                    <TripPhotosSection
                        photos={allPhotos}
                        tripId={trip.id}
                        canUpload={Boolean(user && (isUserGoing || isEditable))}
                        currentUserId={user?.id}
                        isAdminOrOwner={isEditable}
                    />
                </CollapsibleSection>

                {/* Trip Playlist & Music Night Section */}
                <CollapsibleSection
                    id="playlist"
                    title="Trip Playlist"
                    badge={
                        musicNightCount > 0
                            ? `${playlistSongs.length} • ${musicNightCount} Music Night`
                            : playlistSongs.length
                    }
                    icon={<Music className="w-5 h-5 text-indigo-500" />}
                >
                    <TripPlaylistSection
                        tripId={trip.id}
                        tripName={trip.name}
                        initialSongs={playlistSongs}
                        initialLinks={playlistLinks}
                        canContribute={Boolean(user && (isUserGoing || isEditable))}
                        canEditLinks={isOwner || isAdmin}
                        currentUserId={user?.id}
                        isAdminOrOwner={isEditable}
                    />
                </CollapsibleSection>

                {/* Who's Coming Section */}
                <CollapsibleSection
                    id="whos-coming"
                    title="Who's Coming"
                    badge={`${totalConfirmed} confirmed`}
                    icon={<Users className="w-5 h-5 text-indigo-500" />}
                    headerAction={
                        <TripInviteButton
                            tripId={trip.id}
                            tripName={trip.name}
                            isOwnerOrAdmin={isOwner || isAdmin}
                        />
                    }
                >
                    {going.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-3">
                            {going.map((participant) => {
                                const arrivalDay = participant.arrival_date
                                    ? String(participant.arrival_date).split('T')[0]
                                    : null
                                const departureDay = participant.departure_date
                                    ? String(participant.departure_date).split('T')[0]
                                    : null
                                const isArrivingToday = arrivalDay === todayStr
                                const isDepartingTomorrow = departureDay === tomorrowStr

                                return (
                                    <div key={participant.id} className="flex items-center gap-3 p-2.5 sm:p-3 rounded-xl border border-gray-200/80 bg-gray-50/80 hover:bg-white hover:shadow-sm transition-all text-left">
                                        <div className="flex-shrink-0">
                                            {participant.profile?.avatar_url ? (
                                                <>
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img
                                                        src={participant.profile.avatar_url}
                                                        alt={participant.profile.full_name || participant.profile.username || 'User avatar'}
                                                        width={44}
                                                        height={44}
                                                        loading="lazy"
                                                        decoding="async"
                                                        className="h-10 w-10 sm:h-11 sm:w-11 rounded-full object-cover bg-gray-100 ring-2 ring-white"
                                                    />
                                                </>
                                            ) : (
                                                <div className="h-10 w-10 sm:h-11 sm:w-11 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-600 font-bold text-sm sm:text-base ring-2 ring-white">
                                                    {participant.profile?.full_name?.charAt(0) || participant.profile?.username?.charAt(0) || '?'}
                                                </div>
                                            )}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                <p className="text-sm font-semibold text-gray-900 truncate">
                                                    {participant.profile?.full_name || participant.profile?.username || 'Unknown User'}
                                                </p>
                                                <span className="shrink-0 rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600">
                                                    {participant.role === 'owner' ? 'Host' : 'Guest'}
                                                </span>
                                            </div>
                                            {participant.arrival_date && participant.departure_date && (
                                                <p className="text-xs text-gray-500 truncate mt-0.5">
                                                    {formatDate(participant.arrival_date, 'MMM d')} – {formatDate(participant.departure_date, 'MMM d')}
                                                </p>
                                            )}
                                            {(isArrivingToday || isDepartingTomorrow) && (
                                                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                                                    {isArrivingToday && (
                                                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                                                            <PlaneLanding className="h-3 w-3 shrink-0" />
                                                            Arriving Today
                                                        </span>
                                                    )}
                                                    {isDepartingTomorrow && (
                                                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 border border-amber-200">
                                                            <PlaneTakeoff className="h-3 w-3 shrink-0" />
                                                            Departing Tomorrow
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                    ) : (
                        <p className="text-gray-500 italic">No one has RSVP&apos;d yet. Be the first!</p>
                    )}
                </CollapsibleSection>

                {/* Who's Not Coming Section */}
                {notComing.length > 0 && (
                    <CollapsibleSection
                        id="not-coming"
                        title="Who's Not Coming"
                        badge={`${notComing.length} declined`}
                        icon={<Users className="w-5 h-5 text-red-500" />}
                    >
                        <div className="flex flex-wrap gap-3">
                            {notComing.map((participant) => (
                                <div key={participant.id} className="flex items-center gap-2 bg-gray-50 rounded-full px-3 py-1">
                                    <div className="flex-shrink-0">
                                        {participant.profile?.avatar_url ? (
                                            <>
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                <img
                                                    src={participant.profile.avatar_url}
                                                    alt={participant.profile.username}
                                                    width={24}
                                                    height={24}
                                                    loading="lazy"
                                                    decoding="async"
                                                    className="h-6 w-6 rounded-full object-cover bg-gray-100 ring-1 ring-white"
                                                />
                                            </>
                                        ) : (
                                            <div className="h-6 w-6 rounded-full bg-red-100 flex items-center justify-center text-red-600 font-bold text-[10px] ring-1 ring-white">
                                                {participant.profile?.full_name?.charAt(0) || participant.profile?.username?.charAt(0) || '?'}
                                            </div>
                                        )}
                                    </div>
                                    <span className="text-xs font-medium text-gray-700">
                                        {participant.profile?.full_name || participant.profile?.username || 'Unknown User'}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </CollapsibleSection>
                )}
            </div>
        </div>
    )
}
