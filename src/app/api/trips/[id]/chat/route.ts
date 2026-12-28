import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { getAdminSupabase, notifyUsersForTripChat } from '@/lib/notifications'

interface RouteContext {
    params: Promise<{ id: string }>
}

interface RawMessageRow {
    id: string
    trip_id: string
    user_id: string
    content: string
    created_at: string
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

function normalizeMessage(row: RawMessageRow) {
    const rawProfile = Array.isArray(row.profile) ? row.profile[0] : row.profile
    return {
        id: row.id,
        trip_id: row.trip_id,
        user_id: row.user_id,
        content: row.content,
        created_at: row.created_at,
        sender: {
            full_name: rawProfile?.full_name || rawProfile?.first_name || rawProfile?.username || 'Traveler',
            first_name: rawProfile?.first_name || null,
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

        const [
            { data: trip, error: tripError },
            { data: profile },
            { data: participation },
            { data: blocks },
            { data: messagesData, error: messagesError },
        ] = await Promise.all([
            supabase.from('trips').select('id, name, owner_id').eq('id', tripId).single(),
            supabase.from('profiles').select('role').eq('id', user.id).single(),
            supabase
                .from('trip_participants')
                .select('status')
                .eq('trip_id', tripId)
                .eq('user_id', user.id)
                .maybeSingle(),
            supabase
                .from('user_blocks')
                .select(
                    `
                    blocked_id,
                    blocked_profile:profiles!user_blocks_blocked_id_fkey(
                        id,
                        full_name,
                        username,
                        avatar_url
                    )
                `
                )
                .eq('blocker_id', user.id),
            supabase
                .from('trip_messages')
                .select(
                    `
                    id,
                    trip_id,
                    user_id,
                    content,
                    created_at,
                    profile:profiles!trip_messages_user_id_fkey(
                        full_name,
                        first_name,
                        avatar_url,
                        username
                    )
                `
                )
                .eq('trip_id', tripId)
                .order('created_at', { ascending: false })
                .limit(200),
        ])

        if (tripError || !trip) {
            return NextResponse.json({ error: 'Trip not found' }, { status: 404 })
        }

        if (messagesError) {
            console.error('[GET /api/trips/[id]/chat] Messages query error:', messagesError)
            return NextResponse.json(
                { error: 'Trip chat table is not initialized yet. Please run the trip chat migration.' },
                { status: 500 }
            )
        }

        const blockedSet = new Set<string>()
        const blockedUsers: Array<{
            id: string
            full_name: string
            avatar_url: string | null
        }> = []

        for (const b of (blocks || []) as Array<{
            blocked_id: string
            blocked_profile?:
                | { id: string; full_name: string | null; username: string | null; avatar_url: string | null }
                | Array<{ id: string; full_name: string | null; username: string | null; avatar_url: string | null }>
                | null
        }>) {
            blockedSet.add(b.blocked_id)
            const bp = Array.isArray(b.blocked_profile) ? b.blocked_profile[0] : b.blocked_profile
            blockedUsers.push({
                id: b.blocked_id,
                full_name: bp?.full_name || bp?.username || 'Blocked User',
                avatar_url: bp?.avatar_url || null,
            })
        }

        const filteredRawMessages = ((messagesData || []) as unknown as RawMessageRow[])
            .filter((m) => !blockedSet.has(m.user_id))
            .reverse()

        // Load reactions for visible messages (gracefully empty if migration not yet applied)
        const reactionsByMessage = new Map<
            string,
            Array<{ emoji: string; count: number; reactedByMe: boolean; users: string[] }>
        >()

        if (filteredRawMessages.length > 0) {
            const messageIds = filteredRawMessages.map((m) => m.id)
            const { data: reactionRows, error: reactionErr } = await supabase
                .from('trip_message_reactions')
                .select(
                    `
                    message_id,
                    user_id,
                    emoji,
                    profile:profiles!trip_message_reactions_user_id_fkey(
                        full_name,
                        first_name,
                        username
                    )
                `
                )
                .eq('trip_id', tripId)
                .in('message_id', messageIds)

            if (!reactionErr && reactionRows) {
                const grouped = new Map<
                    string,
                    Map<string, { emoji: string; count: number; reactedByMe: boolean; users: string[] }>
                >()

                for (const row of reactionRows as unknown as Array<{
                    message_id: string
                    user_id: string
                    emoji: string
                    profile?:
                        | { full_name: string | null; first_name: string | null; username: string | null }
                        | Array<{ full_name: string | null; first_name: string | null; username: string | null }>
                        | null
                }>) {
                    if (blockedSet.has(row.user_id)) continue
                    const rp = Array.isArray(row.profile) ? row.profile[0] : row.profile
                    const displayName = rp?.full_name || rp?.first_name || rp?.username || 'Someone'

                    let msgMap = grouped.get(row.message_id)
                    if (!msgMap) {
                        msgMap = new Map()
                        grouped.set(row.message_id, msgMap)
                    }
                    let entry = msgMap.get(row.emoji)
                    if (!entry) {
                        entry = { emoji: row.emoji, count: 0, reactedByMe: false, users: [] }
                        msgMap.set(row.emoji, entry)
                    }
                    entry.count++
                    if (row.user_id === user.id) entry.reactedByMe = true
                    entry.users.push(displayName)
                }

                for (const [msgId, emojiMap] of Array.from(grouped.entries())) {
                    reactionsByMessage.set(msgId, Array.from(emojiMap.values()))
                }
            }
        }

        const messages = filteredRawMessages.map((m) => ({
            ...normalizeMessage(m),
            reactions: reactionsByMessage.get(m.id) || [],
        }))

        const isAdminOrOwner = profile?.role === 'admin' || trip.owner_id === user.id
        const canPost = isAdminOrOwner || participation?.status === 'going'

        // Mark this trip's chat & trip_chat notifications as read for this user (best-effort)
        const nowIso = new Date().toISOString()
        void Promise.all([
            supabase
                .from('trip_chat_reads')
                .upsert(
                    { trip_id: tripId, user_id: user.id, last_read_at: nowIso },
                    { onConflict: 'trip_id,user_id' }
                ),
            supabase
                .from('notifications')
                .update({ read_at: nowIso })
                .eq('user_id', user.id)
                .eq('trip_id', tripId)
                .eq('type', 'trip_chat')
                .eq('url', `/trips/${tripId}?chat=1`)
                .is('read_at', null),
        ])

        return NextResponse.json({
            messages,
            blockedUsers,
            canPost,
            isAdminOrOwner,
        })
    } catch (err) {
        console.error('[GET /api/trips/[id]/chat] Error:', err)
        return NextResponse.json({ error: 'Failed to load chat messages' }, { status: 500 })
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

        const body = (await request.json().catch(() => ({}))) as { content?: string }
        const content = typeof body.content === 'string' ? body.content.trim() : ''

        if (!content) {
            return NextResponse.json({ error: 'Message cannot be empty' }, { status: 400 })
        }
        if (content.length > 2000) {
            return NextResponse.json({ error: 'Message is too long (max 2,000 characters)' }, { status: 400 })
        }

        const [{ data: trip, error: tripError }, { data: profile }, { data: participation }] = await Promise.all([
            supabase.from('trips').select('id, name, owner_id').eq('id', tripId).single(),
            supabase.from('profiles').select('role, full_name, first_name, avatar_url, username').eq('id', user.id).single(),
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

        if (!isGoing && !isAdminOrOwner) {
            return NextResponse.json(
                { error: 'Please RSVP "Yes, I\'m In!" to this trip before sending chat messages.' },
                { status: 403 }
            )
        }

        const { data: inserted, error: insertError } = await supabase
            .from('trip_messages')
            .insert({
                trip_id: tripId,
                user_id: user.id,
                content,
            })
            .select('id, trip_id, user_id, content, created_at')
            .single()

        if (insertError || !inserted) {
            console.error('[POST /api/trips/[id]/chat] Insert error:', insertError)
            return NextResponse.json({ error: insertError?.message || 'Failed to send message' }, { status: 500 })
        }

        // Update sender's own read watermark so their new message is already marked read
        void supabase
            .from('trip_chat_reads')
            .upsert(
                { trip_id: tripId, user_id: user.id, last_read_at: inserted.created_at || new Date().toISOString() },
                { onConflict: 'trip_id,user_id' }
            )

        const senderName =
            profile?.full_name || profile?.first_name || profile?.username || user.email?.split('@')[0] || 'Someone'

        // Notify all users who have RSVP'd "going" to the trip (excluding sender & anyone who blocked sender)
        try {
            const adminClient = getAdminSupabase() || supabase
            const [{ data: goingRows }, { data: blockerRows }] = await Promise.all([
                adminClient
                    .from('trip_participants')
                    .select('user_id')
                    .eq('trip_id', tripId)
                    .eq('status', 'going'),
                adminClient
                    .from('user_blocks')
                    .select('blocker_id')
                    .eq('blocked_id', user.id),
            ])

            const blockerIds = new Set(
                ((blockerRows || []) as Array<{ blocker_id: string }>).map((b) => b.blocker_id)
            )

            const recipientUserIds = ((goingRows || []) as Array<{ user_id: string }>)
                .map((p) => p.user_id)
                .filter((uid) => uid && uid !== user.id && !blockerIds.has(uid))

            if (recipientUserIds.length > 0) {
                await notifyUsersForTripChat({
                    recipientUserIds,
                    tripId,
                    tripName: trip.name || 'Trip Chat',
                    senderName,
                    messagePreview: content,
                })
            }
        } catch (notifyErr) {
            console.error('[POST /api/trips/[id]/chat] Notification error:', notifyErr)
        }

        return NextResponse.json({
            message: {
                ...inserted,
                sender: {
                    full_name: senderName,
                    first_name: profile?.first_name || null,
                    avatar_url: profile?.avatar_url || null,
                    username: profile?.username || null,
                },
                reactions: [],
            },
        })
    } catch (err) {
        console.error('[POST /api/trips/[id]/chat] Error:', err)
        return NextResponse.json({ error: 'Failed to send message' }, { status: 500 })
    }
}

export async function DELETE(request: Request, context: RouteContext) {
    try {
        const { id: tripId } = await context.params
        const supabase = await createClient()
        const {
            data: { user },
        } = await supabase.auth.getUser()

        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        }

        const { searchParams } = new URL(request.url)
        const messageId = searchParams.get('messageId')
        if (!messageId) {
            return NextResponse.json({ error: 'Missing messageId' }, { status: 400 })
        }

        const { error } = await supabase
            .from('trip_messages')
            .delete()
            .eq('id', messageId)
            .eq('trip_id', tripId)

        if (error) {
            return NextResponse.json({ error: error.message }, { status: 403 })
        }

        return NextResponse.json({ success: true })
    } catch (err) {
        console.error('[DELETE /api/trips/[id]/chat] Error:', err)
        return NextResponse.json({ error: 'Failed to delete message' }, { status: 500 })
    }
}
