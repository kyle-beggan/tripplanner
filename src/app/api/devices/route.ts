import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { getAdminSupabase, isFirebaseAdminConfigured } from '@/lib/notifications'

export async function GET() {
    const supabase = await createClient()
    const {
        data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { data, error } = await supabase
        .from('user_device_tokens')
        .select('platform, updated_at')
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false })

    return NextResponse.json({
        deviceCount: error ? 0 : (data?.length || 0),
        platforms: error ? [] : (data || []).map((r) => r.platform),
        lastUpdated: error ? null : (data?.[0]?.updated_at || null),
        firebaseConfigured: isFirebaseAdminConfigured(),
        tableError: error ? error.message : null,
    })
}

export async function POST(request: Request) {
    const supabase = await createClient()
    const {
        data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = (await request.json().catch(() => ({}))) as {
        token?: string
        platform?: string
    }

    const token = typeof body.token === 'string' ? body.token.trim() : ''
    const platform = body.platform === 'ios' || body.platform === 'android' ? body.platform : null

    if (!token || !platform) {
        return NextResponse.json({ error: 'Invalid token or platform' }, { status: 400 })
    }

    // Use service role if available so a device previously logged into another account reassigns cleanly
    const writer = getAdminSupabase() || supabase
    const { error } = await writer.from('user_device_tokens').upsert(
        {
            user_id: user.id,
            token,
            platform,
            updated_at: new Date().toISOString(),
        },
        { onConflict: 'token' }
    )

    if (error) {
        console.error('[POST /api/devices] Failed to save token:', error)
        return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ success: true })
}

export async function DELETE(request: Request) {
    const supabase = await createClient()
    const {
        data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = (await request.json().catch(() => ({}))) as { token?: string }
    const token = typeof body.token === 'string' ? body.token.trim() : ''
    if (!token) {
        return NextResponse.json({ success: true })
    }

    const { error } = await supabase
        .from('user_device_tokens')
        .delete()
        .eq('user_id', user.id)
        .eq('token', token)

    if (error) {
        console.error('[DELETE /api/devices] Failed to remove token:', error)
        return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ success: true })
}
