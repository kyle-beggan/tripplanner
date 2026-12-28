import { Plus } from 'lucide-react'
import { format } from 'date-fns'
import TripLegItem from './TripLegItem'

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

interface Lodging {
    id: string
    name: string
    address: string
    type: 'hotel' | 'airbnb' | 'other' | 'custom'
    price_level?: number
    total_cost?: number
    rating?: number
    user_rating_count?: number
    google_maps_uri?: string
    website_uri?: string
    booked: boolean
    lat?: number
    lng?: number
}

interface TripLeg {
    name: string
    start_date: string | null
    end_date: string | null
    activities: string[]
    schedule?: DailySchedule[]
    lodging?: Lodging[]
}

interface TripLegsProps {
    legs: TripLeg[]
    tripId: string
    isEditable: boolean
    canManageBooking: boolean
    activityMap: Map<string, any>
    userId?: string
    participants?: any[]
    dataTimestamp?: number
    isUserGoing: boolean
    googleMapsApiKey?: string
    isLive?: boolean
}

export default function TripLegs({ legs, tripId, isEditable, canManageBooking, activityMap, userId, participants, dataTimestamp, isUserGoing, googleMapsApiKey, isLive }: TripLegsProps) {
    if (legs.length === 0) {
        return <p className="text-gray-500 italic">No locations added to this trip yet.</p>
    }

    return (
        <div className="space-y-12">
            {legs.map((leg, index) => (
                <TripLegItem
                    key={index}
                    leg={leg}
                    tripId={tripId}
                    legIndex={index}
                    totalLegs={legs.length}
                    isEditable={isEditable}
                    canManageBooking={canManageBooking}
                    activityMap={activityMap}
                    userId={userId}
                    participants={participants}
                    dataTimestamp={dataTimestamp}
                    isUserGoing={isUserGoing}
                    googleMapsApiKey={googleMapsApiKey}
                    isLive={isLive}
                />
            ))}
        </div>
    )
}
