import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'

interface RouteContext {
    params: Promise<{ id: string }>
}

interface RawLocationRow {
    trip_id: string
    user_id: string
    lat: number
    lng: number
    accuracy: number | null
    source: 'gps' | 'manual' | 'spot'
    status_note: string | null
    spot_name: string | null
    sharing_enabled: boolean
    updated_at: string
    profile?:
        | {
              full_name: string | null
              first_name: string | null
              avatar_url: string | null
              username: string | null
          }
        | Array<{
              full_name: string | null
              first_name: string | null
              avatar_url: string | null
              username: string | null
          }>
        | null
}

function isTripActiveForMap(startDate?: string | null, endDate?: string | null): boolean {
    if (!startDate || !endDate) return false
    const now = new Date()
    const etFormatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/New_York',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    })
    const todayStr = etFormatter.format(now)
    const startDay = String(startDate).split('T')[0]
    const endDay = String(endDate).split('T')[0]
    return todayStr >= startDay && todayStr <= endDay
}

function normalizeLocation(row: RawLocationRow) {
    const rawProfile = Array.isArray(row.profile) ? row.profile[0] : row.profile
    const displayName =
        rawProfile?.full_name || rawProfile?.first_name || rawProfile?.username || 'Traveler'
    return {
        trip_id: row.trip_id,
        user_id: row.user_id,
        lat: Number(row.lat),
        lng: Number(row.lng),
        accuracy: row.accuracy,
        source: row.source,
        status_note: row.status_note,
        spot_name: row.spot_name,
        sharing_enabled: row.sharing_enabled,
        updated_at: row.updated_at,
        user: {
            full_name: displayName,
            first_name: rawProfile?.first_name || displayName.split(' ')[0] || displayName,
            avatar_url: rawProfile?.avatar_url || null,
            username: rawProfile?.username || null,
        },
    }
}

export async function GET(_request: Request, context: RouteContext) {
    try {
        const { id: tripId } = await context.params
        const supabase = await createClient()
        const {
            data: { user },
        } = await supabase.auth.getUser()

        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        }

        const [{ data: trip, error: tripError }, { data: profile }, { data: participation }] =
            await Promise.all([
                supabase
                    .from('trips')
                    .select('id, name, owner_id, start_date, end_date')
                    .eq('id', tripId)
                    .single(),
                supabase.from('profiles').select('role').eq('id', user.id).single(),
                supabase
                    .from('trip_participants')
                    .select('status')
                    .eq('trip_id', tripId)
                    .eq('user_id', user.id)
                    .maybeSingle(),
            ])

        if (tripError || !trip) {
            return NextResponse.json({ error: 'Trip not found' }, { status: 404 })
        }

        const isAdminOrOwner = profile?.role === 'admin' || trip.owner_id === user.id
        const isGoing = participation?.status === 'going'
        const canAccess = isAdminOrOwner || isGoing
        const isLive = isTripActiveForMap(trip.start_date, trip.end_date)

        if (!canAccess) {
            return NextResponse.json(
                { error: 'RSVP "I\'m in" to this trip to access Marauder\'s Map.' },
                { status: 403 }
            )
        }

        // Auto-expire once the trip is over (return empty locations so past trip pins vanish)
        if (!isLive) {
            return NextResponse.json({
                locations: [],
                myLocation: null,
                isLive: false,
                canShare: false,
            })
        }

        const { data: rows, error: locError } = await supabase
            .from('trip_member_locations')
            .select(
                `
                trip_id,
                user_id,
                lat,
                lng,
                accuracy,
                source,
                status_note,
                spot_name,
                sharing_enabled,
                updated_at,
                profile:profiles!trip_member_locations_user_id_fkey(
                    full_name,
                    first_name,
                    avatar_url,
                    username
                )
            `
            )
            .eq('trip_id', tripId)
            .eq('sharing_enabled', true)
            .order('updated_at', { ascending: false })

        if (locError) {
            console.error('[GET /api/trips/[id]/locations] Query error:', locError)
            return NextResponse.json(
                {
                    error: "Marauder's Map table is not initialized yet. Please run the Marauder's Map SQL migration in Supabase.",
                    needsMigration: true,
                },
                { status: 500 }
            )
        }

        const normalized = ((rows || []) as unknown as RawLocationRow[]).map(normalizeLocation)
        const myLocation = normalized.find((l) => l.user_id === user.id) || null

        return NextResponse.json({
            locations: normalized,
            myLocation,
            isLive: true,
            canShare: true,
        })
    } catch (err) {
        console.error('[GET /api/trips/[id]/locations] Error:', err)
        return NextResponse.json({ error: 'Failed to load locations' }, { status: 500 })
    }
}

export async function POST(request: Request, context: RouteContext) {
    try {
        const { id: tripId } = await context.params
        const supabase = await createClient()
        const {
            data: { user },
        } = await supabase.auth.getUser()

        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        }

        const body = (await request.json().catch(() => ({}))) as {
            lat?: number
            lng?: number
            accuracy?: number | null
            source?: 'gps' | 'manual' | 'spot'
            statusNote?: string | null
            spotName?: string | null
        }

        const lat = Number(body.lat)
        const lng = Number(body.lng)
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
            return NextResponse.json({ error: 'Valid latitude and longitude are required.' }, { status: 400 })
        }

        const [{ data: trip, error: tripError }, { data: profile }, { data: participation }] =
            await Promise.all([
                supabase
                    .from('trips')
                    .select('id, owner_id, start_date, end_date')
                    .eq('id', tripId)
                    .single(),
                supabase.from('profiles').select('role').eq('id', user.id).single(),
                supabase
                    .from('trip_participants')
                    .select('status')
                    .eq('trip_id', tripId)
                    .eq('user_id', user.id)
                    .maybeSingle(),
            ])

        if (tripError || !trip) {
            return NextResponse.json({ error: 'Trip not found' }, { status: 404 })
        }

        const isAdminOrOwner = profile?.role === 'admin' || trip.owner_id === user.id
        const isGoing = participation?.status === 'going'
        if (!isAdminOrOwner && !isGoing) {
            return NextResponse.json(
                { error: 'RSVP "I\'m in" to this trip before sharing your location.' },
                { status: 403 }
            )
        }

        if (!isTripActiveForMap(trip.start_date, trip.end_date)) {
            return NextResponse.json(
                { error: 'Location sharing is only available while the trip is live.' },
                { status: 400 }
            )
        }

        const source: 'gps' | 'manual' | 'spot' =
            body.source === 'manual' || body.source === 'spot' ? body.source : 'gps'
        const statusNote =
            typeof body.statusNote === 'string' && body.statusNote.trim()
                ? body.statusNote.trim().slice(0, 120)
                : null
        const spotName =
            typeof body.spotName === 'string' && body.spotName.trim()
                ? body.spotName.trim().slice(0, 120)
                : null
        const accuracy =
            typeof body.accuracy === 'number' && Number.isFinite(body.accuracy) && body.accuracy >= 0
                ? Math.round(body.accuracy)
                : null

        const { data: upserted, error: upsertError } = await supabase
            .from('trip_member_locations')
            .upsert(
                {
                    trip_id: tripId,
                    user_id: user.id,
                    lat,
                    lng,
                    accuracy,
                    source,
                    status_note: statusNote,
                    spot_name: spotName,
                    sharing_enabled: true,
                    updated_at: new Date().toISOString(),
                },
                { onConflict: 'trip_id,user_id' }
            )
            .select(
                `
                trip_id,
                user_id,
                lat,
                lng,
                accuracy,
                source,
                status_note,
                spot_name,
                sharing_enabled,
                updated_at,
                profile:profiles!trip_member_locations_user_id_fkey(
                    full_name,
                    first_name,
                    avatar_url,
                    username
                )
            `
            )
            .single()

        if (upsertError || !upserted) {
            console.error('[POST /api/trips/[id]/locations] Upsert error:', upsertError)
            return NextResponse.json(
                { error: upsertError?.message || 'Failed to update location' },
                { status: 500 }
            )
        }

        return NextResponse.json({
            location: normalizeLocation(upserted as unknown as RawLocationRow),
        })
    } catch (err) {
        console.error('[POST /api/trips/[id]/locations] Error:', err)
        return NextResponse.json({ error: 'Failed to update location' }, { status: 500 })
    }
}

export async function DELETE(_request: Request, context: RouteContext) {
    try {
        const { id: tripId } = await context.params
        const supabase = await createClient()
        const {
            data: { user },
        } = await supabase.auth.getUser()

        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        }

        const { error } = await supabase
            .from('trip_member_locations')
            .delete()
            .eq('trip_id', tripId)
            .eq('user_id', user.id)

        if (error) {
            console.error('[DELETE /api/trips/[id]/locations] Delete error:', error)
            return NextResponse.json({ error: 'Failed to stop sharing location' }, { status: 500 })
        }

        return NextResponse.json({ success: true })
    } catch (err) {
        console.error('[DELETE /api/trips/[id]/locations] Error:', err)
        return NextResponse.json({ error: 'Failed to stop sharing location' }, { status: 500 })
    }
}
