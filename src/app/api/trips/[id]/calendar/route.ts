import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { buildTripIcs } from '@/lib/calendar-ics'

export async function GET(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    const { id: rawId } = await context.params
    const id = typeof rawId === 'string' ? rawId.trim() : ''

    if (!id || id.length < 32) {
        return NextResponse.json({ error: 'Invalid trip ID' }, { status: 400 })
    }

    const supabase = await createClient()
    const {
        data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { data: trip, error } = await supabase
        .from('trips')
        .select('id, name, description, start_date, end_date, locations')
        .eq('id', id)
        .single()

    if (error || !trip) {
        return NextResponse.json({ error: 'Trip not found' }, { status: 404 })
    }

    const origin = new URL(request.url).origin
    const tripUrl = `${origin}/trips/${trip.id}`
    const icsBody = buildTripIcs(trip, tripUrl)

    const safeSlug =
        trip.name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 60) || 'lfg-trip'

    return new NextResponse(icsBody, {
        status: 200,
        headers: {
            'Content-Type': 'text/calendar; charset=utf-8',
            'Content-Disposition': `attachment; filename="${safeSlug}.ics"`,
            'Cache-Control': 'no-store',
        },
    })
}
