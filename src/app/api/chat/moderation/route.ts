import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'

export async function POST(request: Request) {
    try {
        const supabase = await createClient()
        const {
            data: { user },
        } = await supabase.auth.getUser()

        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        }

        const body = (await request.json().catch(() => ({}))) as {
            action?: 'block' | 'unblock' | 'report'
            targetUserId?: string
            messageId?: string
            tripId?: string
            reason?: string
        }

        if (body.action === 'block') {
            if (!body.targetUserId || body.targetUserId === user.id) {
                return NextResponse.json({ error: 'Invalid user to block' }, { status: 400 })
            }

            const { error } = await supabase
                .from('user_blocks')
                .upsert(
                    { blocker_id: user.id, blocked_id: body.targetUserId },
                    { onConflict: 'blocker_id,blocked_id' }
                )

            if (error) {
                return NextResponse.json({ error: error.message }, { status: 500 })
            }
            return NextResponse.json({ success: true })
        }

        if (body.action === 'unblock') {
            if (!body.targetUserId) {
                return NextResponse.json({ error: 'Invalid user to unblock' }, { status: 400 })
            }

            const { error } = await supabase
                .from('user_blocks')
                .delete()
                .eq('blocker_id', user.id)
                .eq('blocked_id', body.targetUserId)

            if (error) {
                return NextResponse.json({ error: error.message }, { status: 500 })
            }
            return NextResponse.json({ success: true })
        }

        if (body.action === 'report') {
            if (!body.tripId || !body.targetUserId) {
                return NextResponse.json({ error: 'Missing report fields' }, { status: 400 })
            }

            const { error } = await supabase.from('trip_message_reports').insert({
                message_id: body.messageId || null,
                trip_id: body.tripId,
                reporter_id: user.id,
                reported_user_id: body.targetUserId,
                reason: body.reason?.trim() || 'Inappropriate content',
            })

            if (error) {
                return NextResponse.json({ error: error.message }, { status: 500 })
            }
            return NextResponse.json({ success: true })
        }

        return NextResponse.json({ error: 'Unsupported action' }, { status: 400 })
    } catch (err) {
        console.error('[POST /api/chat/moderation] Error:', err)
        return NextResponse.json({ error: 'Moderation request failed' }, { status: 500 })
    }
}
