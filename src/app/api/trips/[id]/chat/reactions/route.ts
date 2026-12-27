import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'

interface RouteContext {
    params: Promise<{ id: string }>
}

const ALLOWED_EMOJIS = new Set(['👍', '❤️', '😂', '🔥', '😮', '🎉', '🙌', '👏', '😢', '✈️'])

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
            messageId?: string
            emoji?: string
        }

        const messageId = typeof body.messageId === 'string' ? body.messageId.trim() : ''
        const emoji = typeof body.emoji === 'string' ? body.emoji.trim() : ''

        if (!messageId || !emoji || !ALLOWED_EMOJIS.has(emoji)) {
            return NextResponse.json({ error: 'Invalid reaction' }, { status: 400 })
        }

        const [{ data: trip }, { data: profile }, { data: participation }] = await Promise.all([
            supabase.from('trips').select('id, owner_id').eq('id', tripId).single(),
            supabase.from('profiles').select('role').eq('id', user.id).single(),
            supabase
                .from('trip_participants')
                .select('status')
                .eq('trip_id', tripId)
                .eq('user_id', user.id)
                .maybeSingle(),
        ])

        if (!trip) {
            return NextResponse.json({ error: 'Trip not found' }, { status: 404 })
        }

        const isAdminOrOwner = profile?.role === 'admin' || trip.owner_id === user.id
        const isGoing = participation?.status === 'going'

        if (!isGoing && !isAdminOrOwner) {
            return NextResponse.json(
                { error: 'Please RSVP to this trip before reacting to messages.' },
                { status: 403 }
            )
        }

        // Toggle reaction
        const { data: existing, error: existingErr } = await supabase
            .from('trip_message_reactions')
            .select('id')
            .eq('message_id', messageId)
            .eq('user_id', user.id)
            .eq('emoji', emoji)
            .maybeSingle()

        if (existingErr) {
            console.error('[POST /api/trips/[id]/chat/reactions] Lookup error:', existingErr)
            return NextResponse.json(
                { error: existingErr.message || 'Reactions table not initialized yet.' },
                { status: 500 }
            )
        }

        if (existing) {
            const { error: deleteErr } = await supabase
                .from('trip_message_reactions')
                .delete()
                .eq('id', existing.id)

            if (deleteErr) {
                return NextResponse.json({ error: deleteErr.message }, { status: 500 })
            }
            return NextResponse.json({ success: true, added: false, messageId, emoji })
        }

        const { error: insertErr } = await supabase
            .from('trip_message_reactions')
            .insert({
                message_id: messageId,
                trip_id: tripId,
                user_id: user.id,
                emoji,
            })

        if (insertErr) {
            return NextResponse.json({ error: insertErr.message }, { status: 500 })
        }

        return NextResponse.json({ success: true, added: true, messageId, emoji })
    } catch (err) {
        console.error('[POST /api/trips/[id]/chat/reactions] Error:', err)
        return NextResponse.json({ error: 'Failed to update reaction' }, { status: 500 })
    }
}
