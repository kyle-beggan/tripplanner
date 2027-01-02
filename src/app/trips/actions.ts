'use server'

import { createClient } from '@/utils/supabase/server'
import { getTripActionContext, sortActivitiesByTime } from '@/utils/trip-auth'
import {
    formatActivityDateShort,
    formatActivityTime12h,
    getAdminSupabase,
    notifyUsersForActivity,
    notifyUsersForActivityComment,
} from '@/lib/notifications'
import type { TripPlaylistLinks, TripPlaylistSong } from '@/lib/playlist-types'

export interface ActivityComment {
    id: string
    user_id: string
    author_name: string
    author_avatar?: string | null
    content: string
    created_at: string
    reactions?: Record<string, string[]>
}
import { revalidatePath } from 'next/cache'
import { differenceInDays } from 'date-fns'

export async function deleteTrip(tripId: string) {
    const supabase = await createClient()
    const {
        data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
        throw new Error('Unauthorized')
    }

    const { error } = await supabase.from('trips').delete().eq('id', tripId)

    if (error) {
        console.error('Error deleting trip:', error)
        throw new Error('Failed to delete trip')
    }

    revalidatePath('/trips')
}

export async function addToTripAgenda(tripId: string, place: any) {
    const { supabase, user, trip, isOwner, isAdmin } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, agenda',
        includeProfile: true
    })

    if (!user) {
        throw new Error('Unauthorized')
    }

    if (!isOwner && !isAdmin) {
        throw new Error('Unauthorized: Only the host or an admin can modify the agenda')
    }

    const currentAgenda = trip?.agenda || []
    const placeName = place.displayName?.text || place.name

    // Check if already in agenda
    const exists = Array.isArray(currentAgenda) && currentAgenda.some((item: any) =>
        (item.id && item.id === place.id) || item.name === placeName
    )

    if (exists) {
        return { success: true, message: 'Already in agenda' }
    }

    const newAgendaItem = {
        id: place.id,
        name: placeName,
        formattedAddress: place.formattedAddress,
        rating: place.rating,
        userRatingCount: place.userRatingCount,
        googleMapsUri: place.googleMapsUri,
        websiteUri: place.websiteUri,
        addedAt: new Date().toISOString()
    }

    const { error } = await supabase
        .from('trips')
        .update({
            agenda: [...(Array.isArray(currentAgenda) ? currentAgenda : []), newAgendaItem]
        })
        .eq('id', tripId)

    if (error) {
        console.error('Error adding to agenda:', error)
        throw new Error('Failed to update agenda')
    }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

// Lodging actions
export async function addLodgingToLeg(tripId: string, legIndex: number, lodgingData: any, estimatedCostPerPerson?: number) {
    const { supabase, user, trip, isOwner, isAdmin, isGoing } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, locations',
        includeProfile: true,
        includeParticipant: true
    })

    if (!user) throw new Error('Unauthorized')

    if (!trip || (!isOwner && !isAdmin && !isGoing)) {
        return { success: false, message: "You must RSVP \"I'm in\" for the trip before you can add lodging." }
    }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const leg = locations[legIndex]

    if (!leg) return { success: false, message: 'Leg not found' }

    if (!leg.lodging) leg.lodging = []

    // Convert Place object to Lodging object
    const lat = typeof lodgingData.location?.latitude === 'number'
        ? lodgingData.location.latitude
        : typeof lodgingData.lat === 'number'
            ? lodgingData.lat
            : undefined
    const lng = typeof lodgingData.location?.longitude === 'number'
        ? lodgingData.location.longitude
        : typeof lodgingData.lng === 'number'
            ? lodgingData.lng
            : undefined

    const newLodging = {
        id: lodgingData.id,
        name: lodgingData.displayName?.text || lodgingData.name,
        address: lodgingData.formattedAddress,
        lat,
        lng,
        type: 'hotel', // Default for Google Places
        price_level: lodgingData.priceLevel ? lodgingData.priceLevel.length : undefined, // Google returns "PRICE_LEVEL_EXPENSIVE" or "EXPENSIVE" usually, need adaptation if it's enum
        rating: lodgingData.rating,
        user_rating_count: lodgingData.userRatingCount,
        google_maps_uri: lodgingData.googleMapsUri,
        website_uri: lodgingData.websiteUri,
        booked: false,
        estimated_cost_per_person: estimatedCostPerPerson,
        host_id: user.id,
        host_name: user.user_metadata?.full_name || user.email,
        total_bedrooms: 1,
        available_bedrooms: 0,
        guest_ids: []
    }

    leg.lodging.push(newLodging)

    const { error } = await supabase
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function removeLodgingFromLeg(tripId: string, legIndex: number, lodgingId: string) {
    const { supabase, user, trip, isOwner, isAdmin } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, locations',
        includeProfile: true
    })

    if (!user) throw new Error('Unauthorized')
    if (!trip) return { success: false, message: 'Trip not found' }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const leg = locations[legIndex]

    if (!leg || !leg.lodging) return { success: false, message: 'Lodging not found' }

    const lodgingIdx = leg.lodging.findIndex((l: any) => l.id === lodgingId)
    if (lodgingIdx === -1) return { success: false, message: 'Lodging not found' }

    const isHost = leg.lodging[lodgingIdx].host_id === user.id

    if (!isOwner && !isAdmin && !isHost) {
        return { success: false, message: 'Unauthorized' }
    }

    leg.lodging.splice(lodgingIdx, 1)

    const { error } = await supabase
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function toggleLodgingBookingStatus(tripId: string, legIndex: number, lodgingId: string, isBooked: boolean) {
    const { supabase, user, trip, isOwner, isAdmin } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, locations',
        includeProfile: true
    })

    if (!user) throw new Error('Unauthorized')
    if (!trip) return { success: false, message: 'Trip not found' }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const leg = locations[legIndex]

    if (!leg || !leg.lodging) return { success: false, message: 'Lodging not found' }

    const lodging = leg.lodging.find((l: any) => l.id === lodgingId)
    if (!lodging) return { success: false, message: 'Lodging not found' }

    const isHost = lodging.host_id === user.id

    if (!isOwner && !isAdmin && !isHost) {
        return { success: false, message: 'Unauthorized' }
    }

    if (lodging) lodging.booked = isBooked

    const { error } = await supabase
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function addCustomLodgingToLeg(tripId: string, legIndex: number, lodgingData: {
    name: string
    address?: string
    total_cost?: number
    estimated_cost_per_person?: number
    website_uri?: string
    total_bedrooms?: number
    available_bedrooms?: number
}) {
    const { supabase, user, trip, isOwner, isAdmin, isGoing } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, locations',
        includeProfile: true,
        includeParticipant: true
    })

    if (!user) throw new Error('Unauthorized')

    if (!trip || (!isOwner && !isAdmin && !isGoing)) {
        return { success: false, message: "You must RSVP \"I'm in\" for the trip before you can add lodging." }
    }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const leg = locations[legIndex]

    if (!leg) return { success: false, message: 'Leg not found' }

    if (!leg.lodging) leg.lodging = []

    const newLodging = {
        id: crypto.randomUUID(),
        name: lodgingData.name,
        address: lodgingData.address || '',
        type: 'custom',
        total_cost: lodgingData.total_cost,
        website_uri: lodgingData.website_uri,
        booked: false,
        rating: null,
        user_rating_count: null,
        google_maps_uri: null,
        price_level: null,
        estimated_cost_per_person: lodgingData.estimated_cost_per_person,
        host_id: user.id,
        host_name: user.user_metadata?.full_name || user.email,
        total_bedrooms: 1,
        available_bedrooms: 0,
        guest_ids: []
    }

    leg.lodging.push(newLodging)

    const { error } = await supabase
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

function normalizeActivityUrl(raw?: string): string | undefined {
    const trimmed = raw?.trim()
    if (!trimmed) return undefined
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    try {
        const parsed = new URL(candidate)
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            return parsed.toString()
        }
    } catch {
        return undefined
    }
    return undefined
}

export async function addActivityToLegSchedule(tripId: string, legIndex: number, date: string, time: string, title: string, place?: any, cost?: number, locationName?: string, venmoLink?: string, url?: string) {
    const { supabase, user, profile, trip, isOwner, isAdmin, isGoing } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, name, locations',
        includeProfile: true,
        includeParticipant: true
    })

    if (!user) throw new Error('Unauthorized')

    if (!trip || (!isOwner && !isAdmin && !isGoing)) {
        return { success: false, message: 'Only trip owners, admins, or attendees who have RSVP\'d "I\'m in" can add activities.' }
    }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const leg = locations[legIndex]

    if (!leg) return { success: false, message: 'Leg not found' }

    if (!leg.schedule) {
        // Initialize schedule if empty. 
        // We might want to pre-fill it based on start/end dates, but for now just create the array
        leg.schedule = []
    }

    // Find or create day entry
    let daySchedule = leg.schedule.find((d: any) => d.date.split('T')[0] === date)

    // If exact match not found, try to find by string comparison carefully? 
    // Assuming date passed in is YYYY-MM-DD
    if (!daySchedule) {
        daySchedule = {
            date: date,
            activities: []
        }
        leg.schedule.push(daySchedule)
        // Sort schedule by date
        leg.schedule.sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)))
    }

    if (!daySchedule.activities) daySchedule.activities = []

    // Add activity
    const addedByName =
        profile?.full_name ||
        profile?.first_name ||
        profile?.username ||
        user.email?.split('@')[0] ||
        'Someone'
    const normalizedUrl = normalizeActivityUrl(url || place?.websiteUri)
    const newActivity = {
        time,
        description: title,
        location_name: locationName,
        estimated_cost: cost,
        venmo_link: venmoLink,
        url: normalizedUrl,
        google_place_id: place?.id,
        google_maps_uri: place?.googleMapsUri,
        participants: [],
        photos: [],
        creator_id: user.id,
        creator_name: addedByName
    }
    daySchedule.activities.push(newActivity)

    // Sort activities by time
    sortActivitiesByTime(daySchedule.activities)
    const sortedActivityIndex = daySchedule.activities.indexOf(newActivity)

    const { error, data } = await supabase
        .from('trips')
        .update({ locations })
        .eq('id', tripId)
        .select('id')

    if (error) return { success: false, message: error.message }
    if (!data || data.length === 0) {
        return { 
            success: false, 
            message: 'Permission denied: Attendees must RSVP "I\'m in" to add activities. RLS policy might be blocking the update.' 
        }
    }

    // Notify all users who have RSVP'd "going" to the trip (excluding the person adding it)
    try {
        const queryClient = getAdminSupabase() || supabase
        const { data: goingParticipants } = await queryClient
            .from('trip_participants')
            .select('user_id')
            .eq('trip_id', tripId)
            .eq('status', 'going')

        const recipientUserIds = (goingParticipants || [])
            .map((p: { user_id: string }) => p.user_id)
            .filter((uid: string) => uid && uid !== user.id)

        if (recipientUserIds.length > 0) {
            const tripName = trip.name || 'Your Trip'
            const whenText = `${formatActivityDateShort(date)} at ${formatActivityTime12h(time)}`
            await notifyUsersForActivity({
                recipientUserIds,
                tripId,
                tripName,
                type: 'activity_added',
                title: 'New Activity Added',
                subtitle: tripName,
                body: `${addedByName} added "${title}" on ${whenText}${locationName ? ` — ${locationName}` : ''}`,
                activityTitle: title,
                date,
                time,
                locationName,
                estimatedCost: cost,
                legIndex,
                activityIndex: sortedActivityIndex,
            })
        }
    } catch (notifyErr) {
        console.error('[addActivityToLegSchedule] Notification error:', notifyErr)
    }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function sendTripInvitation(tripId: string, emails: string[], message: string) {
    // 1. Verify user session & permissions in parallel
    const { user, trip, isOwner, isAdmin } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, name, locations, estimated_participants',
        includeProfile: true
    })

    if (!user) return { success: false, message: 'Unauthorized' }
    if (!trip) return { success: false, message: 'Trip not found' }

    if (!isOwner && !isAdmin) {
        return { success: false, message: 'You do not have permission to invite people to this trip.' }
    }

    // --- Calculate Costs ---
    const estimatedParticipantsCount = trip.estimated_participants || 1
    const legs = Array.isArray(trip.locations) ? (trip.locations as any[]) : []

    // 1. Lodging Cost calculation
    const lodgingTotalPerPerson = legs.reduce((totalPerPerson, leg) => {
        const legLodging = leg.lodging || []
        let nights = 0
        if (leg.start_date && leg.end_date) {
            try {
                nights = differenceInDays(new Date(leg.end_date), new Date(leg.start_date))
            } catch (e) {
                console.error('Date error in lodging calc:', e)
            }
        }

        return totalPerPerson + legLodging.reduce((acc: number, l: any) => {
            if (l.type === 'hotel') {
                return acc + ((l.estimated_cost_per_person || 0) * (nights || 1))
            } else {
                return acc + ((l.total_cost || 0) / estimatedParticipantsCount)
            }
        }, 0)
    }, 0)

    // 2. Activities Cost calculation (Potential total)
    let activityTotalPotential = 0
    legs.forEach(leg => {
        const schedule = leg.schedule || []
        schedule.forEach((day: any) => {
            day.activities?.forEach((act: any) => {
                activityTotalPotential += (act.estimated_cost || 0)
            })
        })
    })

    // 3. Flight Cost (Estimate) - Removed by default per user request
    // --- End Costs ---

    const blufTotal = lodgingTotalPerPerson + activityTotalPotential
    // --- End Costs ---

    // 3. Send Emails via Resend
    const resendApiKey = process.env.RESEND_API_KEY

    if (!resendApiKey) {
        console.error('RESEND_API_KEY is not set')
        return { success: false, message: 'Server configuration error: Email service not configured.' }
    }

    try {
        const { Resend } = await import('resend')
        const { headers } = await import('next/headers')
        const resend = new Resend(resendApiKey)

        // Dynamically determine the base URL - prioritize env var for production
        let baseUrl = process.env.NEXT_PUBLIC_APP_URL
        if (!baseUrl) {
            const host = (await headers()).get('host')
            const protocol = host?.includes('localhost') ? 'http' : 'https'
            baseUrl = host ? `${protocol}://${host}` : 'https://lfgplaces.com'
        }

        // Precompute email HTML once instead of rebuilding itinerary HTML per recipient
        const itineraryHtml = formatItineraryHTML(trip.locations)
        const invitationHtml = `
                    <div style="font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 40px 20px; background-color: #ffffff; color: #1f2937;">
                        <div style="text-align: center; margin-bottom: 32px;">
                            <h1 style="color: #4f46e5; font-size: 28px; font-weight: 800; margin: 0;">LFG Places</h1>
                            <p style="color: #6b7280; font-size: 16px; margin-top: 8px;">We can help you plan, organize, and execute your next group outing.</p>
                        </div>
                        
                        <div style="background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%); padding: 32px; border-radius: 16px; color: #ffffff; margin-bottom: 24px; box-shadow: 0 10px 25px -5px rgba(79, 70, 229, 0.2);">
                            <h2 style="margin: 0; font-size: 22px; font-weight: 700;">You're invited!</h2>
                            <p style="margin: 12px 0 0 0; font-size: 16px; opacity: 0.96;">
                                ${user.user_metadata?.full_name || 'A friend'} invited you to join <strong>${trip.name}</strong>.
                            </p>
                        </div>

                        <!-- BLUF Section -->
                        <div style="background-color: #f0f7ff; border: 1px solid #bae6fd; border-radius: 12px; padding: 24px; margin-bottom: 32px;">
                            <div style="text-align: center; border-bottom: 1px solid #bae6fd; padding-bottom: 16px; margin-bottom: 16px;">
                                <div style="text-transform: uppercase; font-size: 12px; font-weight: 800; color: #0369a1; letter-spacing: 0.1em; margin-bottom: 4px;">Estimated Cost Per Person</div>
                                <div style="font-size: 36px; font-weight: 800; color: #0c4a6e;">$${blufTotal.toLocaleString()}</div>
                            </div>
                            <div style="display: flex; justify-content: space-around; font-size: 14px; text-align: center;">
                                <div>
                                    <div style="color: #64748b; margin-bottom: 4px;">Lodging</div>
                                    <div style="font-weight: 700; color: #1e293b;">$${lodgingTotalPerPerson.toLocaleString()}</div>
                                </div>
                                <div style="border-left: 1px solid #bae6fd; height: 32px; margin: 0 10px;"></div>
                                <div>
                                    <div style="color: #64748b; margin-bottom: 4px;">Activities</div>
                                    <div style="font-weight: 700; color: #1e293b;">$${activityTotalPotential.toLocaleString()}</div>
                                </div>
                            </div>
                            <div style="margin-top: 16px; font-size: 11px; color: #64748b; font-style: italic; text-align: center;">
                                Estimates are per person and subject to change. Lodging costs assume a full group of 20 participants. You have the ability to opt-in or out of activities on the itinerary to customize your overall price.
                            </div>
                        </div>

                        <div style="background-color: #f9fafb; padding: 24px; border-radius: 12px; border: 1px solid #e5e7eb; margin-bottom: 32px;">
                            <p style="margin: 0; font-size: 15px; line-height: 1.6; color: #374151; white-space: pre-wrap;">${message}</p>
                        </div>

                        <div style="margin-bottom: 32px;">
                            ${itineraryHtml}
                        </div>

                        <div style="text-align: center;">
                            <a href="${baseUrl}/trips/${tripId}" 
                               style="display: inline-block; background-color: #4f46e5; color: #ffffff; padding: 16px 32px; text-decoration: none; border-radius: 12px; font-weight: 700; font-size: 16px; transition: all 0.2s ease-in-out; box-shadow: 0 4px 6px -1px rgba(79, 70, 229, 0.1), 0 2px 4px -1px rgba(79, 70, 229, 0.06);">
                               View Trip & RSVP
                            </a>
                        </div>
                        
                        <div style="text-align: center; margin-top: 48px; border-top: 1px solid #f3f4f6; padding-top: 24px;">
                            <p style="color: #9ca3af; font-size: 13px; margin: 0;">
                                Sent with ❤️ from LFG Places
                            </p>
                            <p style="color: #d1d5db; font-size: 11px; margin-top: 8px;">
                                if you didn't expect this, you can safely ignore this email.
                            </p>
                        </div>
                    </div>
                `

        // Send to each recipient
        const emailPromises = emails.map(email => {
            return resend.emails.send({
                from: 'LFG Places <invites@lfgplaces.com>',
                to: email,
                subject: `Invitation to ${trip.name}`,
                html: invitationHtml
            })
        })

        await Promise.all(emailPromises)
        return { success: true }

    } catch (error) {
        console.error('Resend error:', error)
        return { success: false, message: 'Failed to send emails.' }
    }
}

// Helper to format itinerary
const formatItineraryHTML = (locations: any) => {
    if (!Array.isArray(locations) || locations.length === 0) return ''

    let html = '<div style="margin: 24px 0; border: 1px solid #f3f4f6; border-radius: 12px; overflow: hidden; background-color: #ffffff;">'
    html += '<div style="background-color: #f9fafb; padding: 14px 20px; border-bottom: 1px solid #f3f4f6; font-weight: 700; color: #111827; font-size: 14px; text-transform: uppercase; letter-spacing: 0.05em;">Trip Itinerary</div>'

    locations.forEach((leg: any, index: number) => {
        const hasActivities = leg.schedule && Array.isArray(leg.schedule) && leg.schedule.length > 0
        const hasLodging = leg.lodging && Array.isArray(leg.lodging) && leg.lodging.length > 0

        html += `<div style="padding: 24px; border-bottom: ${index === locations.length - 1 ? 'none' : '1px solid #f3f4f6'};">`
        html += `<h3 style="margin: 0 0 4px 0; color: #4f46e5; font-size: 18px; font-weight: 700;">${leg.name || `Leg ${index + 1}`}</h3>`

        if (leg.start_date && leg.end_date) {
            const start = new Date(`${String(leg.start_date).split('T')[0]}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
            const end = new Date(`${String(leg.end_date).split('T')[0]}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
            html += `<p style="margin: 0 0 16px 0; color: #9ca3af; font-size: 13px; font-weight: 500;">${start} — ${end}</p>`
        }

        // Add Lodging section if exists
        if (hasLodging) {
            html += '<div style="margin-bottom: 20px;">'
            html += '<div style="font-size: 13px; font-weight: 700; color: #6b7280; text-transform: uppercase; margin-bottom: 8px;">Lodging</div>'
            leg.lodging.forEach((hotel: any) => {
                html += `<div style="background-color: #f8fafc; padding: 12px; border-radius: 8px; border: 1px solid #e2e8f0; margin-bottom: 8px;">`
                html += `<div style="font-weight: 600; color: #1e293b; font-size: 14px;">${hotel.name}</div>`
                if (hotel.estimated_cost_per_person) {
                    html += `<div style="color: #059669; font-weight: 700; font-size: 13px; margin-top: 4px;">Est. $${hotel.estimated_cost_per_person.toLocaleString()} per person</div>`
                }
                html += `</div>`
            })
            html += '</div>'
        }

        if (hasActivities) {
            html += '<div style="font-size: 13px; font-weight: 700; color: #6b7280; text-transform: uppercase; margin-bottom: 12px;">Activities</div>'
            html += '<div style="space-y: 12px;">'
            leg.schedule.forEach((day: any) => {
                const date = new Date(`${String(day.date).split('T')[0]}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' })
                html += `<div style="margin-bottom: 16px;">`
                html += `<div style="font-size: 14px; font-weight: 700; color: #374151; margin-bottom: 8px; display: flex; align-items: center;">`
                html += `<span style="width: 8px; height: 8px; background-color: #6366f1; border-radius: 50%; display: inline-block; margin-right: 8px;"></span>${date}`
                html += `</div>`

                if (day.activities && day.activities.length > 0) {
                    html += '<div style="padding-left: 16px; border-left: 2px solid #f3f4f6; margin-left: 3px;">'
                    day.activities.forEach((activity: any) => {
                        html += `<div style="margin-bottom: 8px; font-size: 14px; color: #4b5563;">`
                        html += `<span style="color: #6366f1; font-weight: 600; margin-right: 8px;">${activity.time}</span>`
                        html += `<span>${activity.description}</span>`
                        if (activity.estimated_cost) {
                            html += `<span style="color: #059669; font-weight: 600; margin-left: 8px;">($${activity.estimated_cost.toLocaleString()})</span>`
                        }
                        html += `</div>`
                    })
                    html += '</div>'
                } else {
                    html += '<p style="margin: 4px 0 0 16px; font-size: 13px; color: #9ca3af; font-style: italic;">No activities scheduled</p>'
                }
                html += '</div>'
            })
            html += '</div>'
        } else if (!hasLodging) {
            html += '<p style="margin: 0; color: #9ca3af; font-style: italic; font-size: 14px; text-align: center; padding: 20px 0;">No itinerary details yet.</p>'
        }
        html += '</div>'
    })

    html += '</div>'
    return html
}

export async function getTripItineraryPreview(tripId: string) {
    const supabase = await createClient()

    const { data: trip } = await supabase
        .from('trips')
        .select('locations')
        .eq('id', tripId)
        .single()

    if (!trip) return ''

    return formatItineraryHTML(trip.locations)
}

export async function updateLodgingInLeg(tripId: string, legIndex: number, lodgingId: string, updates: {
    name?: string
    address?: string
    total_cost?: number
    estimated_cost_per_person?: number
    website_uri?: string
    total_bedrooms?: number
    available_bedrooms?: number
}) {
    const { supabase, user, trip, isOwner, isAdmin } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, locations',
        includeProfile: true
    })

    if (!user) throw new Error('Unauthorized')
    if (!trip) return { success: false, message: 'Trip not found' }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const leg = locations[legIndex]

    if (!leg || !leg.lodging) return { success: false, message: 'Lodging not found' }

    const lodgingIndex = leg.lodging.findIndex((l: any) => l.id === lodgingId)
    if (lodgingIndex === -1) return { success: false, message: 'Lodging not found' }

    const lodging = leg.lodging[lodgingIndex]
    const isHost = lodging.host_id === user.id

    if (!isOwner && !isAdmin && !isHost) {
        return { success: false, message: 'Unauthorized' }
    }

    // Merge updates (clear cached coordinates if address changed so map re-geocodes)
    const currentLodging = leg.lodging[lodgingIndex]
    const addressChanged =
        updates.address !== undefined &&
        (updates.address || '').trim() !== (currentLodging.address || '').trim()

    leg.lodging[lodgingIndex] = {
        ...currentLodging,
        ...updates,
        ...(addressChanged ? { lat: undefined, lng: undefined } : {})
    }

    const { error } = await supabase
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function toggleActivityParticipation(tripId: string, legIndex: number, date: string, activityIndex: number) {
    const { supabase, user, trip, isGoing } = await getTripActionContext(tripId, {
        tripSelect: 'locations',
        includeProfile: false,
        includeParticipant: true
    })

    if (!user) throw new Error('Unauthorized')
    if (!trip) return { success: false, message: 'Trip not found' }

    if (!isGoing) {
        return { success: false, message: 'You must RSVP "I\'m in" for the trip before joining activities.' }
    }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const leg = locations[legIndex]

    if (!leg || !leg.schedule) return { success: false, message: 'Schedule not found' }

    const daySchedule = leg.schedule.find((d: any) => d.date.split('T')[0] === date.split('T')[0])
    if (!daySchedule || !daySchedule.activities) return { success: false, message: 'Activity not found' }

    sortActivitiesByTime(daySchedule.activities)

    const activity = daySchedule.activities[activityIndex]

    if (!activity) return { success: false, message: 'Activity not found' }

    if (!activity.participants) activity.participants = []

    const userIndex = activity.participants.indexOf(user.id)

    if (userIndex === -1) {
        activity.participants.push(user.id) // Join
    } else {
        activity.participants.splice(userIndex, 1) // Leave
    }

    const { error } = await supabase
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function joinAllTripActivities(tripId: string) {
    const { supabase, user, trip, isGoing } = await getTripActionContext(tripId, {
        tripSelect: 'locations',
        includeProfile: false,
        includeParticipant: true
    })

    if (!user) throw new Error('Unauthorized')
    if (!trip) return { success: false, message: 'Trip not found' }

    if (!isGoing) {
        return { success: false, message: 'You must RSVP "I\'m in" for the trip before joining activities.' }
    }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    let modified = false

    locations.forEach((leg: any) => {
        if (leg.schedule && Array.isArray(leg.schedule)) {
            leg.schedule.forEach((day: any) => {
                if (day.activities && Array.isArray(day.activities)) {
                    day.activities.forEach((activity: any) => {
                        if (!activity.participants) activity.participants = []
                        if (!activity.participants.includes(user.id)) {
                            activity.participants.push(user.id)
                            modified = true
                        }
                    })
                }
            })
        }
    })

    if (!modified) {
        return { success: true, message: 'Already joined all activities' }
    }

    const { error } = await supabase
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function unjoinAllTripActivities(tripId: string) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) throw new Error('Unauthorized')

    const { data: trip } = await supabase
        .from('trips')
        .select('locations')
        .eq('id', tripId)
        .single()

    if (!trip) return { success: false, message: 'Trip not found' }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    let modified = false

    locations.forEach((leg: any) => {
        if (leg.schedule && Array.isArray(leg.schedule)) {
            leg.schedule.forEach((day: any) => {
                if (day.activities && Array.isArray(day.activities)) {
                    day.activities.forEach((activity: any) => {
                        if (activity.participants && Array.isArray(activity.participants)) {
                            const initialLength = activity.participants.length
                            activity.participants = activity.participants.filter((id: string) => id !== user.id)
                            if (activity.participants.length !== initialLength) {
                                modified = true
                            }
                        }
                    })
                }
            })
        }
    })

    if (!modified) {
        return { success: true, message: 'Already unjoined all activities' }
    }

    const { error } = await supabase
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function updateParticipantIsFlying(tripId: string, isFlying: boolean) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
        return { success: false, message: 'Unauthorized' }
    }

    // Verify user is a participant or owner
    const { error } = await supabase
        .from('trip_participants')
        .update({ is_flying: isFlying })
        .eq('trip_id', tripId)
        .eq('user_id', user.id)

    if (error) {
        console.error('Error updating flight status:', error)
        return { success: false, message: 'Failed to update status' }
    }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function removeActivityFromLegSchedule(tripId: string, legIndex: number, date: string, activityIndex: number) {
    const { supabase, user, trip, isOwner, isAdmin } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, locations',
        includeProfile: true
    })

    if (!user) throw new Error('Unauthorized')
    if (!trip) return { success: false, message: 'Trip not found' }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const leg = locations[legIndex]

    if (!leg || !leg.schedule) return { success: false, message: 'Schedule not found' }

    const daySchedule = leg.schedule.find((d: any) => d.date.split('T')[0] === date.split('T')[0])
    if (!daySchedule || !daySchedule.activities) return { success: false, message: 'Activity not found' }

    sortActivitiesByTime(daySchedule.activities)

    if (activityIndex < 0 || activityIndex >= daySchedule.activities.length) {
        return { success: false, message: 'Invalid activity index' }
    }

    const activity = daySchedule.activities[activityIndex]
    const isCreator = activity.creator_id === user.id

    if (!trip || (!isOwner && !isAdmin && !isCreator)) {
        return { success: false, message: 'Only the activity creator, trip owner, or admin can remove this activity.' }
    }

    // Remove the activity
    daySchedule.activities.splice(activityIndex, 1)

    // Optional: If day is now empty, we could remove the day entry entirely
    // if (daySchedule.activities.length === 0) {
    //     leg.schedule = leg.schedule.filter((d: any) => d.date.split('T')[0] !== date.split('T')[0])
    // }

    const { error } = await supabase
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function updateActivityInLegSchedule(
    tripId: string,
    legIndex: number,
    date: string,
    activityIndex: number,
    updatedData: {
        date?: string,
        time: string,
        description: string,
        estimatedCost?: number,
        locationName?: string,
        venmoLink?: string,
        url?: string
    }
) {
    const { supabase, user, trip, isOwner, isAdmin } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, name, locations',
        includeProfile: true
    })

    if (!user) throw new Error('Unauthorized')
    if (!trip) return { success: false, message: 'Trip not found' }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const leg = locations[legIndex]

    if (!leg || !leg.schedule) return { success: false, message: 'Schedule not found' }

    const originalDateStr = date.split('T')[0]
    const matchingDays = leg.schedule.filter((d: any) => d.date.split('T')[0] === originalDateStr)
    const daySchedule =
        matchingDays.find((d: any) => Array.isArray(d.activities) && activityIndex >= 0 && activityIndex < d.activities.length) ||
        matchingDays[0]

    if (!daySchedule || !daySchedule.activities) return { success: false, message: 'Activity not found' }

    sortActivitiesByTime(daySchedule.activities)

    if (activityIndex < 0 || activityIndex >= daySchedule.activities.length) {
        return { success: false, message: 'Invalid activity index' }
    }

    const activity = daySchedule.activities[activityIndex]
    const isCreator = activity.creator_id === user.id

    if (!isOwner && !isAdmin && !isCreator) {
        return { success: false, message: 'Only the activity creator, trip owner, or admin can edit this activity.' }
    }

    const prevTime = activity.time
    const prevDescription = activity.description
    const prevCost = activity.estimated_cost
    const prevLocation = activity.location_name
    const prevVenmo = activity.venmo_link
    const prevUrl = activity.url
    const normalizedUrl = normalizeActivityUrl(updatedData.url)

    const timeChanged = prevTime !== updatedData.time
    const newDateStr = updatedData.date ? updatedData.date.split('T')[0] : originalDateStr
    const dateChanged = Boolean(newDateStr && newDateStr !== originalDateStr)

    const changeSummary: string[] = []
    if (prevDescription !== updatedData.description) {
        changeSummary.push(`Title changed to "${updatedData.description}"`)
    }
    if (dateChanged) {
        changeSummary.push(`Date moved to ${formatActivityDateShort(newDateStr)}`)
    }
    if (timeChanged) {
        changeSummary.push(`Time changed to ${formatActivityTime12h(updatedData.time)} ET`)
    }
    if ((prevLocation || '') !== (updatedData.locationName || '')) {
        changeSummary.push(
            updatedData.locationName
                ? `Location updated to ${updatedData.locationName}`
                : 'Location removed'
        )
    }
    if ((prevCost ?? null) !== (updatedData.estimatedCost ?? null)) {
        changeSummary.push(
            updatedData.estimatedCost && updatedData.estimatedCost > 0
                ? `Estimated cost updated to $${updatedData.estimatedCost.toFixed(2)}`
                : 'Estimated cost updated to free'
        )
    }
    if ((prevVenmo || '') !== (updatedData.venmoLink || '')) {
        changeSummary.push('Payment link updated')
    }
    if ((prevUrl || '') !== (normalizedUrl || '')) {
        changeSummary.push(normalizedUrl ? 'Website URL updated' : 'Website URL removed')
    }

    // Update the activity fields
    activity.time = updatedData.time
    activity.description = updatedData.description
    activity.estimated_cost = updatedData.estimatedCost
    activity.location_name = updatedData.locationName
    activity.venmo_link = updatedData.venmoLink
    activity.url = normalizedUrl

    let finalDaySchedule = daySchedule
    if (dateChanged) {
        // Move activity from original day to the new day
        daySchedule.activities.splice(activityIndex, 1)

        let targetDaySchedule = leg.schedule.find((d: any) => d.date.split('T')[0] === newDateStr)
        if (!targetDaySchedule) {
            targetDaySchedule = {
                date: newDateStr,
                activities: []
            }
            leg.schedule.push(targetDaySchedule)
            leg.schedule.sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)))
        }
        if (!targetDaySchedule.activities) targetDaySchedule.activities = []
        targetDaySchedule.activities.push(activity)
        sortActivitiesByTime(targetDaySchedule.activities)
        finalDaySchedule = targetDaySchedule
    } else if (timeChanged) {
        // Re-sort activities only if time changed
        sortActivitiesByTime(daySchedule.activities)
    }
    const finalActivityIndex = finalDaySchedule.activities.indexOf(activity)

    const { error } = await supabase
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    // Notify all users registered for this activity (excluding the editor) if details changed
    try {
        const registeredIds = Array.isArray(activity.participants)
            ? (activity.participants as string[]).filter((uid) => uid && uid !== user.id)
            : []

        if (changeSummary.length > 0 && registeredIds.length > 0) {
            const tripName = trip.name || 'Your Trip'
            await notifyUsersForActivity({
                recipientUserIds: registeredIds,
                tripId,
                tripName,
                type: 'activity_updated',
                title: 'Activity Updated',
                subtitle: tripName,
                body: `"${activity.description}": ${changeSummary.join(' • ')}`,
                activityTitle: activity.description,
                date: newDateStr,
                time: activity.time,
                locationName: activity.location_name,
                estimatedCost: activity.estimated_cost,
                changeSummary,
                legIndex,
                activityIndex: finalActivityIndex,
            })
        }
    } catch (notifyErr) {
        console.error('[updateActivityInLegSchedule] Notification error:', notifyErr)
    }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function addActivityPhotos(
    tripId: string,
    legIndex: number,
    date: string,
    activityIndex: number,
    photoUrls: string[]
) {
    if (!photoUrls || photoUrls.length === 0) return { success: true }

    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Unauthorized')

    const { data: trip } = await supabase
        .from('trips')
        .select('locations')
        .eq('id', tripId)
        .single()

    if (!trip) return { success: false, message: 'Trip not found' }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const leg = locations[legIndex]
    if (!leg || !leg.schedule) return { success: false, message: 'Schedule not found' }

    const dateKey = date.split('T')[0]
    const daySchedule = leg.schedule.find((d: any) => d.date.split('T')[0] === dateKey)
    if (!daySchedule || !daySchedule.activities) return { success: false, message: 'Activity not found' }

    sortActivitiesByTime(daySchedule.activities)

    const activity = daySchedule.activities[activityIndex]
    if (!activity) return { success: false, message: 'Activity not found' }

    if (!activity.photos) activity.photos = []
    activity.photos.push(...photoUrls)

    const { error } = await supabase
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function addActivityPhoto(
    tripId: string,
    legIndex: number,
    date: string,
    activityIndex: number,
    photoUrl: string
) {
    return addActivityPhotos(tripId, legIndex, date, activityIndex, [photoUrl])
}

export async function removeActivityPhoto(
    tripId: string,
    legIndex: number,
    date: string,
    activityIndex: number,
    photoUrl: string
) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Unauthorized')

    const { data: trip } = await supabase
        .from('trips')
        .select('locations')
        .eq('id', tripId)
        .single()

    if (!trip) return { success: false, message: 'Trip not found' }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const leg = locations[legIndex]
    if (!leg || !leg.schedule) return { success: false, message: 'Schedule not found' }

    const dateKey = date.split('T')[0]
    const daySchedule = leg.schedule.find((d: any) => d.date.split('T')[0] === dateKey)
    if (!daySchedule || !daySchedule.activities) return { success: false, message: 'Activity not found' }

    sortActivitiesByTime(daySchedule.activities)

    const activity = daySchedule.activities[activityIndex]
    if (!activity) return { success: false, message: 'Activity not found' }

    if (activity.photos) {
        activity.photos = activity.photos.filter((p: string) => p !== photoUrl)
    }

    const { error } = await supabase
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function addTripPhotos(
    tripId: string,
    photoUrls: string[]
): Promise<{ success: boolean; message?: string }> {
    if (!photoUrls || photoUrls.length === 0) return { success: true }

    const { supabase, user, profile, trip, isOwner, isAdmin, isGoing } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, name, start_date, end_date, locations',
        includeProfile: true,
        includeParticipant: true,
    })

    if (!user) return { success: false, message: 'Unauthorized' }
    if (!trip) return { success: false, message: 'Trip not found' }
    if (!isOwner && !isAdmin && !isGoing) {
        return { success: false, message: 'You must RSVP "I\'m in" to upload photos to this trip.' }
    }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    if (locations.length === 0) {
        locations.push({
            name: trip.name || 'Trip',
            start_date: trip.start_date || null,
            end_date: trip.end_date || null,
            activities: [],
            photos: [],
        })
    }

    const uploaderName =
        profile?.full_name ||
        profile?.first_name ||
        profile?.username ||
        user.email?.split('@')[0] ||
        'Traveler'

    const existingPhotos = Array.isArray(locations[0].photos) ? [...locations[0].photos] : []
    const nowIso = new Date().toISOString()

    for (const url of photoUrls) {
        if (!url) continue
        existingPhotos.push({
            url,
            uploaded_by: user.id,
            uploaded_by_name: uploaderName,
            created_at: nowIso,
        })
    }

    locations[0] = {
        ...locations[0],
        photos: existingPhotos,
    }

    const writeClient = getAdminSupabase() || supabase
    const { error } = await writeClient
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function removeTripPhoto(
    tripId: string,
    photoUrl: string
): Promise<{ success: boolean; message?: string }> {
    const { supabase, user, trip, isOwner, isAdmin } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, locations',
        includeProfile: true,
    })

    if (!user) return { success: false, message: 'Unauthorized' }
    if (!trip) return { success: false, message: 'Trip not found' }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    let removed = false

    for (let i = 0; i < locations.length; i++) {
        const legPhotos = locations[i]?.photos
        if (!Array.isArray(legPhotos)) continue

        const match = legPhotos.find((entry: any) =>
            typeof entry === 'string' ? entry === photoUrl : entry?.url === photoUrl
        )
        if (!match) continue

        const uploadedBy = typeof match === 'string' ? null : match.uploaded_by
        if (!isOwner && !isAdmin && uploadedBy !== user.id) {
            return { success: false, message: 'You can only remove photos you uploaded.' }
        }

        locations[i] = {
            ...locations[i],
            photos: legPhotos.filter((entry: any) =>
                typeof entry === 'string' ? entry !== photoUrl : entry?.url !== photoUrl
            ),
        }
        removed = true
        break
    }

    if (!removed) {
        return { success: false, message: 'Photo not found.' }
    }

    const writeClient = getAdminSupabase() || supabase
    const { error } = await writeClient
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function addActivityComment(
    tripId: string,
    legIndex: number,
    date: string,
    activityIndex: number,
    content: string
): Promise<{ success: boolean; message?: string; comment?: ActivityComment }> {
    const trimmed = content?.trim()
    if (!trimmed) {
        return { success: false, message: 'Please enter a question or comment.' }
    }
    if (trimmed.length > 2000) {
        return { success: false, message: 'Comment must be 2,000 characters or fewer.' }
    }

    const { supabase, user, profile, trip, isOwner, isAdmin, isGoing } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, name, locations',
        includeProfile: true,
        includeParticipant: true,
    })

    if (!user) return { success: false, message: 'You must be logged in to comment.' }
    if (!trip) return { success: false, message: 'Trip not found.' }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const leg = locations[legIndex]
    if (!leg || !leg.schedule) return { success: false, message: 'Schedule not found.' }

    const dateKey = date.split('T')[0]
    const daySchedule = leg.schedule.find((d: any) => d.date.split('T')[0] === dateKey)
    if (!daySchedule || !daySchedule.activities) return { success: false, message: 'Activity not found.' }

    sortActivitiesByTime(daySchedule.activities)

    const activity = daySchedule.activities[activityIndex]
    if (!activity) return { success: false, message: 'Activity not found.' }

    const isParticipating = Array.isArray(activity.participants) && activity.participants.includes(user.id)
    if (!isOwner && !isAdmin && !isGoing && !isParticipating) {
        return {
            success: false,
            message: 'You must RSVP "I\'m in" for this trip before asking questions about activities.',
        }
    }

    const authorName =
        profile?.full_name ||
        profile?.first_name ||
        profile?.username ||
        user.email?.split('@')[0] ||
        'Traveler'

    const newComment: ActivityComment = {
        id: crypto.randomUUID(),
        user_id: user.id,
        author_name: authorName,
        author_avatar: profile?.avatar_url || null,
        content: trimmed,
        created_at: new Date().toISOString(),
    }

    if (!Array.isArray(activity.comments)) {
        activity.comments = []
    }
    activity.comments.push(newComment)
    if (!activity.comment_read_at || typeof activity.comment_read_at !== 'object') {
        activity.comment_read_at = {}
    }
    activity.comment_read_at[user.id] = newComment.created_at

    const writeClient = getAdminSupabase() || supabase
    const { error } = await writeClient
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) {
        return { success: false, message: error.message }
    }

    // Notify all users registered for this activity (excluding the commenter)
    try {
        const registeredIds = Array.isArray(activity.participants)
            ? (activity.participants as string[]).filter((uid) => uid && uid !== user.id)
            : []

        if (registeredIds.length > 0) {
            await notifyUsersForActivityComment({
                recipientUserIds: registeredIds,
                tripId,
                tripName: trip.name || 'Your Trip',
                senderName: authorName,
                activityTitle: activity.description || 'Activity',
                commentPreview: trimmed,
                date: dateKey,
                time: activity.time || '',
                legIndex,
                activityIndex,
            })
        }
    } catch (notifyErr) {
        console.error('[addActivityComment] Notification error:', notifyErr)
    }

    revalidatePath(`/trips/${tripId}`)
    return { success: true, comment: newComment }
}

export async function deleteActivityComment(
    tripId: string,
    legIndex: number,
    date: string,
    activityIndex: number,
    commentId: string
): Promise<{ success: boolean; message?: string }> {
    const { supabase, user, trip, isOwner, isAdmin } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, locations',
        includeProfile: true,
    })

    if (!user) return { success: false, message: 'Unauthorized' }
    if (!trip) return { success: false, message: 'Trip not found.' }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const leg = locations[legIndex]
    if (!leg || !leg.schedule) return { success: false, message: 'Schedule not found.' }

    const dateKey = date.split('T')[0]
    const daySchedule = leg.schedule.find((d: any) => d.date.split('T')[0] === dateKey)
    if (!daySchedule || !daySchedule.activities) return { success: false, message: 'Activity not found.' }

    sortActivitiesByTime(daySchedule.activities)

    const activity = daySchedule.activities[activityIndex]
    if (!activity || !Array.isArray(activity.comments)) {
        return { success: false, message: 'Comment not found.' }
    }

    const targetComment = activity.comments.find((c: ActivityComment) => c.id === commentId)
    if (!targetComment) {
        return { success: false, message: 'Comment not found.' }
    }

    if (targetComment.user_id !== user.id && !isOwner && !isAdmin) {
        return { success: false, message: 'You can only delete your own comments.' }
    }

    activity.comments = activity.comments.filter((c: ActivityComment) => c.id !== commentId)

    const writeClient = getAdminSupabase() || supabase
    const { error } = await writeClient
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) {
        return { success: false, message: error.message }
    }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

const ALLOWED_ACTIVITY_COMMENT_EMOJIS = new Set(['👍', '❤️', '😂', '🔥', '😮', '🎉'])

export async function toggleActivityCommentReaction(
    tripId: string,
    legIndex: number,
    date: string,
    activityIndex: number,
    commentId: string,
    emoji: string
): Promise<{ success: boolean; message?: string; reactions?: Record<string, string[]> }> {
    if (!ALLOWED_ACTIVITY_COMMENT_EMOJIS.has(emoji)) {
        return { success: false, message: 'Unsupported reaction emoji.' }
    }

    const { supabase, user, trip, isOwner, isAdmin, isGoing } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, locations',
        includeProfile: true,
        includeParticipant: true,
    })

    if (!user) return { success: false, message: 'Unauthorized' }
    if (!trip) return { success: false, message: 'Trip not found.' }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const leg = locations[legIndex]
    if (!leg || !leg.schedule) return { success: false, message: 'Schedule not found.' }

    const dateKey = date.split('T')[0]
    const daySchedule = leg.schedule.find((d: any) => d.date.split('T')[0] === dateKey)
    if (!daySchedule || !daySchedule.activities) return { success: false, message: 'Activity not found.' }

    sortActivitiesByTime(daySchedule.activities)

    const activity = daySchedule.activities[activityIndex]
    if (!activity || !Array.isArray(activity.comments)) {
        return { success: false, message: 'Comment not found.' }
    }

    const isParticipating = Array.isArray(activity.participants) && activity.participants.includes(user.id)
    if (!isOwner && !isAdmin && !isGoing && !isParticipating) {
        return { success: false, message: 'RSVP to this trip to react to activity comments.' }
    }

    const targetComment = activity.comments.find((c: ActivityComment) => c.id === commentId) as ActivityComment | undefined
    if (!targetComment) {
        return { success: false, message: 'Comment not found.' }
    }

    const reactions: Record<string, string[]> = { ...(targetComment.reactions || {}) }
    const currentUsers = Array.isArray(reactions[emoji]) ? [...reactions[emoji]] : []
    const existingIdx = currentUsers.indexOf(user.id)

    if (existingIdx >= 0) {
        currentUsers.splice(existingIdx, 1)
    } else {
        currentUsers.push(user.id)
    }

    if (currentUsers.length > 0) {
        reactions[emoji] = currentUsers
    } else {
        delete reactions[emoji]
    }

    targetComment.reactions = reactions

    const writeClient = getAdminSupabase() || supabase
    const { error } = await writeClient
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) {
        return { success: false, message: error.message }
    }

    revalidatePath(`/trips/${tripId}`)
    return { success: true, reactions }
}

export async function markActivityChatRead(
    tripId: string,
    legIndex: number,
    date: string,
    activityIndex: number
): Promise<{ success: boolean; readAt?: string }> {
    const { supabase, user, trip } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, locations',
        includeProfile: false,
    })

    if (!user || !trip) return { success: false }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const leg = locations[legIndex]
    if (!leg || !leg.schedule) return { success: false }

    const dateKey = date.split('T')[0]
    const daySchedule = leg.schedule.find((d: any) => d.date.split('T')[0] === dateKey)
    if (!daySchedule || !daySchedule.activities) return { success: false }

    sortActivitiesByTime(daySchedule.activities)

    const activity = daySchedule.activities[activityIndex]
    if (!activity) return { success: false }

    const comments: ActivityComment[] = Array.isArray(activity.comments) ? activity.comments : []
    if (comments.length === 0) return { success: true }

    const nowMs = Date.now()
    let latestMs = nowMs
    for (const c of comments) {
        const ts = Date.parse(c.created_at)
        if (!Number.isNaN(ts) && ts > latestMs) {
            latestMs = ts
        }
    }
    const readAtIso = new Date(latestMs).toISOString()

    if (!activity.comment_read_at || typeof activity.comment_read_at !== 'object') {
        activity.comment_read_at = {}
    }
    const prevReadAt = activity.comment_read_at[user.id]
    if (prevReadAt && Date.parse(prevReadAt) >= latestMs) {
        return { success: true, readAt: prevReadAt }
    }

    activity.comment_read_at[user.id] = readAtIso

    const writeClient = getAdminSupabase() || supabase
    await Promise.all([
        writeClient
            .from('trips')
            .update({ locations })
            .eq('id', tripId),
        supabase
            .from('notifications')
            .update({ read_at: new Date().toISOString() })
            .eq('user_id', user.id)
            .eq('trip_id', tripId)
            .eq('type', 'trip_chat')
            .like('url', `%day=${dateKey}%tab=chat%`)
            .is('read_at', null),
    ])

    return { success: true, readAt: readAtIso }
}

export async function updateTripDescription(tripId: string, description: string) {
    const { supabase, user, trip, isOwner, isAdmin } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id',
        includeProfile: true
    })

    if (!user) throw new Error('Unauthorized')

    if (!trip || (!isOwner && !isAdmin)) {
        return { success: false, message: 'Unauthorized' }
    }

    const { error } = await supabase
        .from('trips')
        .update({ description })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function createNewActivityCategory(name: string, requiresGps: boolean) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) return { success: false, message: 'Unauthorized' }

    // Check if category already exists
    const { data: existing } = await supabase
        .from('activities')
        .select('name')
        .ilike('name', name)
        .maybeSingle()

    if (existing) {
        return { success: false, message: 'A category with this name already exists.' }
    }

    const { error } = await supabase
        .from('activities')
        .insert({
            name,
            requires_gps: requiresGps
        })

    if (error) {
        console.error('Error creating activity category:', error)
        return { success: false, message: 'Failed to create category' }
    }

    revalidatePath('/trips') // Revalidate pages that use activities
    return { success: true }
}

export async function joinLodging(tripId: string, legIndex: number, lodgingId: string) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Unauthorized')

    const { data: trip } = await supabase
        .from('trips')
        .select('locations')
        .eq('id', tripId)
        .single()

    if (!trip) return { success: false, message: 'Trip not found' }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const leg = locations[legIndex]
    if (!leg || !leg.lodging) return { success: false, message: 'Lodging not found' }

    const lodging = leg.lodging.find((l: any) => l.id === lodgingId)
    if (!lodging) return { success: false, message: 'Lodging not found' }

    if (!lodging.guest_ids) lodging.guest_ids = []
    if (lodging.guest_ids.includes(user.id)) return { success: true, message: 'Already joined' }

    lodging.guest_ids.push(user.id)
    if (lodging.available_bedrooms > 0) {
        lodging.available_bedrooms -= 1
    }

    const { error } = await supabase
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function leaveLodging(tripId: string, legIndex: number, lodgingId: string) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Unauthorized')

    const { data: trip } = await supabase
        .from('trips')
        .select('locations')
        .eq('id', tripId)
        .single()

    if (!trip) return { success: false, message: 'Trip not found' }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const leg = locations[legIndex]
    if (!leg || !leg.lodging) return { success: false, message: 'Lodging not found' }

    const lodging = leg.lodging.find((l: any) => l.id === lodgingId)
    if (!lodging) return { success: false, message: 'Lodging not found' }

    if (!lodging.guest_ids) lodging.guest_ids = []
    const index = lodging.guest_ids.indexOf(user.id)
    if (index === -1) return { success: true, message: 'Not a guest' }

    lodging.guest_ids.splice(index, 1)
    if (lodging.available_bedrooms < lodging.total_bedrooms) {
        lodging.available_bedrooms += 1
    }

    const { error } = await supabase
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function completeWalkthrough() {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) throw new Error('Unauthorized')

    const { error } = await supabase
        .from('profiles')
        .update({ has_seen_trip_walkthrough: true })
        .eq('id', user.id)

    if (error) {
        console.error('Error completing walkthrough:', error)
        return { success: false, error: error.message }
    }

    return { success: true }
}

function normalizeOptionalUrl(raw?: string | null): string | null {
    const trimmed = raw?.trim()
    if (!trimmed) return null
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    try {
        const parsed = new URL(candidate)
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
        return parsed.toString()
    } catch {
        return null
    }
}

export async function addTripPlaylistSong(
    tripId: string,
    input: {
        title: string
        artist: string
        album?: string | null
        artwork_url?: string | null
        preview_url?: string | null
        duration_ms?: number | null
        apple_music_url?: string | null
        spotify_url?: string | null
        is_music_night: boolean
        note?: string | null
    }
): Promise<{ success: boolean; message?: string; song?: TripPlaylistSong }> {
    const title = input.title?.trim()
    const artist = input.artist?.trim()
    if (!title || !artist) {
        return { success: false, message: 'Please provide both a song title and artist.' }
    }

    const { supabase, user, profile, trip, isOwner, isAdmin, isGoing } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, name, start_date, end_date, locations',
        includeProfile: true,
        includeParticipant: true,
    })

    if (!user) return { success: false, message: 'Unauthorized' }
    if (!trip) return { success: false, message: 'Trip not found' }
    if (!isOwner && !isAdmin && !isGoing) {
        return { success: false, message: 'You must RSVP "I\'m in" to nominate songs for this trip.' }
    }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    if (locations.length === 0) {
        locations.push({
            name: trip.name || 'Trip',
            start_date: trip.start_date || null,
            end_date: trip.end_date || null,
            activities: [],
            playlist: [],
        })
    }

    const existingSongs: TripPlaylistSong[] = Array.isArray(locations[0].playlist)
        ? [...locations[0].playlist]
        : []

    const normTitle = title.toLowerCase()
    const normArtist = artist.toLowerCase()
    const duplicate = existingSongs.find(
        (s) => s.title.toLowerCase().trim() === normTitle && s.artist.toLowerCase().trim() === normArtist
    )
    if (duplicate) {
        return {
            success: false,
            message: `"${duplicate.title}" by ${duplicate.artist} is already on the playlist! Upvote it or toggle Music Night on its card.`,
        }
    }

    const addedByName =
        profile?.full_name ||
        profile?.first_name ||
        profile?.username ||
        user.email?.split('@')[0] ||
        'Traveler'

    const newSong: TripPlaylistSong = {
        id: crypto.randomUUID(),
        title: title.slice(0, 160),
        artist: artist.slice(0, 160),
        album: input.album?.trim().slice(0, 160) || null,
        artwork_url: normalizeOptionalUrl(input.artwork_url),
        preview_url: normalizeOptionalUrl(input.preview_url),
        duration_ms: typeof input.duration_ms === 'number' && input.duration_ms > 0 ? input.duration_ms : null,
        apple_music_url: normalizeOptionalUrl(input.apple_music_url),
        spotify_url: normalizeOptionalUrl(input.spotify_url),
        is_music_night: Boolean(input.is_music_night),
        is_played: false,
        note: input.note?.trim().slice(0, 240) || null,
        added_by: user.id,
        added_by_name: addedByName,
        added_by_avatar: profile?.avatar_url || null,
        upvotes: [user.id],
        created_at: new Date().toISOString(),
    }

    locations[0] = {
        ...locations[0],
        playlist: [newSong, ...existingSongs],
    }

    const writeClient = getAdminSupabase() || supabase
    const { error } = await writeClient
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true, song: newSong }
}

export async function toggleTripPlaylistSongUpvote(
    tripId: string,
    songId: string
): Promise<{ success: boolean; message?: string; upvotes?: string[] }> {
    const { supabase, user, trip, isOwner, isAdmin, isGoing } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, locations',
        includeProfile: true,
        includeParticipant: true,
    })

    if (!user) return { success: false, message: 'Unauthorized' }
    if (!trip) return { success: false, message: 'Trip not found' }
    if (!isOwner && !isAdmin && !isGoing) {
        return { success: false, message: 'You must RSVP "I\'m in" to vote on songs.' }
    }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const songs: TripPlaylistSong[] = Array.isArray(locations[0]?.playlist)
        ? [...locations[0].playlist]
        : []

    const idx = songs.findIndex((s) => s.id === songId)
    if (idx === -1) return { success: false, message: 'Song not found.' }

    const currentUpvotes = Array.isArray(songs[idx].upvotes) ? [...songs[idx].upvotes] : []
    const existingIdx = currentUpvotes.indexOf(user.id)
    if (existingIdx >= 0) {
        currentUpvotes.splice(existingIdx, 1)
    } else {
        currentUpvotes.push(user.id)
    }

    songs[idx] = { ...songs[idx], upvotes: currentUpvotes }
    locations[0] = { ...locations[0], playlist: songs }

    const writeClient = getAdminSupabase() || supabase
    const { error } = await writeClient
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true, upvotes: currentUpvotes }
}

export async function updateTripPlaylistSong(
    tripId: string,
    songId: string,
    updates: {
        is_music_night?: boolean
        is_played?: boolean
        note?: string | null
    }
): Promise<{ success: boolean; message?: string; song?: TripPlaylistSong }> {
    const { supabase, user, trip, isOwner, isAdmin, isGoing } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, locations',
        includeProfile: true,
        includeParticipant: true,
    })

    if (!user) return { success: false, message: 'Unauthorized' }
    if (!trip) return { success: false, message: 'Trip not found' }
    if (!isOwner && !isAdmin && !isGoing) {
        return { success: false, message: 'You must RSVP "I\'m in" to update playlist songs.' }
    }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const songs: TripPlaylistSong[] = Array.isArray(locations[0]?.playlist)
        ? [...locations[0].playlist]
        : []

    const idx = songs.findIndex((s) => s.id === songId)
    if (idx === -1) return { success: false, message: 'Song not found.' }

    const song = songs[idx]
    const nextSong: TripPlaylistSong = {
        ...song,
        ...(typeof updates.is_music_night === 'boolean' ? { is_music_night: updates.is_music_night } : {}),
        ...(typeof updates.is_played === 'boolean' ? { is_played: updates.is_played } : {}),
        ...(updates.note !== undefined && (isOwner || isAdmin || song.added_by === user.id)
            ? { note: updates.note?.trim().slice(0, 240) || null }
            : {}),
    }

    songs[idx] = nextSong
    locations[0] = { ...locations[0], playlist: songs }

    const writeClient = getAdminSupabase() || supabase
    const { error } = await writeClient
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true, song: nextSong }
}

export async function removeTripPlaylistSong(
    tripId: string,
    songId: string
): Promise<{ success: boolean; message?: string }> {
    const { supabase, user, trip, isOwner, isAdmin } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, locations',
        includeProfile: true,
    })

    if (!user) return { success: false, message: 'Unauthorized' }
    if (!trip) return { success: false, message: 'Trip not found' }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    const songs: TripPlaylistSong[] = Array.isArray(locations[0]?.playlist)
        ? [...locations[0].playlist]
        : []

    const match = songs.find((s) => s.id === songId)
    if (!match) return { success: false, message: 'Song not found.' }

    if (!isOwner && !isAdmin && match.added_by !== user.id) {
        return { success: false, message: 'You can only remove songs you nominated.' }
    }

    locations[0] = {
        ...locations[0],
        playlist: songs.filter((s) => s.id !== songId),
    }

    const writeClient = getAdminSupabase() || supabase
    const { error } = await writeClient
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true }
}

export async function updateTripPlaylistLinks(
    tripId: string,
    links: TripPlaylistLinks
): Promise<{ success: boolean; message?: string; links?: TripPlaylistLinks }> {
    const { supabase, user, trip, isOwner, isAdmin } = await getTripActionContext(tripId, {
        tripSelect: 'owner_id, name, start_date, end_date, locations',
        includeProfile: true,
    })

    if (!user) return { success: false, message: 'Unauthorized' }
    if (!trip) return { success: false, message: 'Trip not found' }
    if (!isOwner && !isAdmin) {
        return { success: false, message: 'Only the trip host or admins can update playlist links.' }
    }

    const spotifyUrl = links.spotify_url?.trim() ? normalizeOptionalUrl(links.spotify_url) : null
    const appleMusicUrl = links.apple_music_url?.trim() ? normalizeOptionalUrl(links.apple_music_url) : null

    if (links.spotify_url?.trim() && !spotifyUrl) {
        return { success: false, message: 'Please enter a valid Spotify playlist URL.' }
    }
    if (links.apple_music_url?.trim() && !appleMusicUrl) {
        return { success: false, message: 'Please enter a valid Apple Music playlist URL.' }
    }

    const locations = Array.isArray(trip.locations) ? [...trip.locations] : []
    if (locations.length === 0) {
        locations.push({
            name: trip.name || 'Trip',
            start_date: trip.start_date || null,
            end_date: trip.end_date || null,
            activities: [],
        })
    }

    const nextLinks: TripPlaylistLinks = {
        spotify_url: spotifyUrl,
        apple_music_url: appleMusicUrl,
    }

    locations[0] = {
        ...locations[0],
        playlist_links: nextLinks,
    }

    const writeClient = getAdminSupabase() || supabase
    const { error } = await writeClient
        .from('trips')
        .update({ locations })
        .eq('id', tripId)

    if (error) return { success: false, message: error.message }

    revalidatePath(`/trips/${tripId}`)
    return { success: true, links: nextLinks }
}

