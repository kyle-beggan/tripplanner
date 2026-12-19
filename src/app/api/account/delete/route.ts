import { NextResponse } from 'next/server'
import { createClient as createSupabaseAdmin } from '@supabase/supabase-js'
import { createClient } from '@/utils/supabase/server'

// Self-service account deletion endpoint (required by Apple App Store Guideline 5.1.1(v) & Google Play Data Safety)
export async function DELETE() {
    const supabase = await createClient()
    const {
        data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const env = process.env
    const supabaseUrl = env['NEXT_PUBLIC_SUPABASE_URL']
    const serviceRoleKey = env['SUPABASE_SERVICE_ROLE_KEY']

    if (!supabaseUrl || !serviceRoleKey) {
        console.error('[DELETE /api/account/delete] Missing SUPABASE_SERVICE_ROLE_KEY')
        return NextResponse.json(
            {
                error: 'Account deletion service is not configured yet. Please contact an administrator.',
            },
            { status: 503 }
        )
    }

    try {
        const adminClient = createSupabaseAdmin(supabaseUrl, serviceRoleKey, {
            auth: {
                autoRefreshToken: false,
                persistSession: false,
            },
        })

        // Deleting from auth.users cascades to public.profiles, trips, and trip_participants
        const { error: deleteError } = await adminClient.auth.admin.deleteUser(user.id)

        if (deleteError) {
            console.error('[DELETE /api/account/delete] Failed to delete auth user:', deleteError)
            return NextResponse.json(
                { error: deleteError.message || 'Failed to delete account' },
                { status: 500 }
            )
        }

        // Clear session cookies on this response
        await supabase.auth.signOut()

        return NextResponse.json({ success: true })
    } catch (error) {
        console.error('[DELETE /api/account/delete] Unexpected error:', error)
        return NextResponse.json(
            { error: 'An unexpected error occurred while deleting your account.' },
            { status: 500 }
        )
    }
}
