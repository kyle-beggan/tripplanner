import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'

export async function GET() {
    const supabase = await createClient()
    const {
        data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
        return NextResponse.json({ notifications: [], unreadCount: 0 }, { status: 401 })
    }

    const [{ data: notifications, error: listError }, { count: unreadCount, error: countError }] =
        await Promise.all([
            supabase
                .from('notifications')
                .select('id, trip_id, type, title, body, url, read_at, created_at')
                .eq('user_id', user.id)
                .order('created_at', { ascending: false })
                .limit(30),
            supabase
                .from('notifications')
                .select('id', { count: 'exact', head: true })
                .eq('user_id', user.id)
                .is('read_at', null),
        ])

    if (listError || countError) {
        console.error('[GET /api/notifications] Query error:', listError || countError)
        // Gracefully return empty list if migration hasn't been applied yet
        return NextResponse.json({ notifications: [], unreadCount: 0 })
    }

    return NextResponse.json({
        notifications: notifications || [],
        unreadCount: unreadCount || 0,
    })
}

export async function PATCH(request: Request) {
    const supabase = await createClient()
    const {
        data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = (await request.json().catch(() => ({}))) as {
        id?: string
        markAll?: boolean
    }

    const now = new Date().toISOString()

    if (body.markAll) {
        await supabase
            .from('notifications')
            .update({ read_at: now })
            .eq('user_id', user.id)
            .is('read_at', null)
    } else if (body.id) {
        await supabase
            .from('notifications')
            .update({ read_at: now })
            .eq('user_id', user.id)
            .eq('id', body.id)
    }

    const { count: unreadCount } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .is('read_at', null)

    return NextResponse.json({
        success: true,
        unreadCount: unreadCount || 0,
    })
}

export async function DELETE(request: Request) {
    const supabase = await createClient()
    const {
        data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = (await request.json().catch(() => ({}))) as {
        id?: string
        clearRead?: boolean
    }

    if (body.clearRead) {
        const { error } = await supabase
            .from('notifications')
            .delete()
            .eq('user_id', user.id)
            .not('read_at', 'is', null)

        if (error) {
            console.error('[DELETE /api/notifications] Clear read error:', error)
            return NextResponse.json({ error: 'Failed to clear read notifications' }, { status: 500 })
        }
    } else if (body.id) {
        const { error } = await supabase
            .from('notifications')
            .delete()
            .eq('user_id', user.id)
            .eq('id', body.id)
            .not('read_at', 'is', null)

        if (error) {
            console.error('[DELETE /api/notifications] Delete error:', error)
            return NextResponse.json({ error: 'Failed to clear notification' }, { status: 500 })
        }
    } else {
        return NextResponse.json({ error: 'Specify id or clearRead' }, { status: 400 })
    }

    const { count: unreadCount } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .is('read_at', null)

    return NextResponse.json({
        success: true,
        unreadCount: unreadCount || 0,
    })
}
