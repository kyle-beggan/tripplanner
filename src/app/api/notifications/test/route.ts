import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { isFirebaseAdminConfigured, sendPushToUsers } from '@/lib/notifications'

export async function POST() {
    const supabase = await createClient()
    const {
        data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const firebaseConfigured = isFirebaseAdminConfigured()
    const result = await sendPushToUsers([user.id], {
        title: 'LFG Places Test Push',
        subtitle: 'Push notifications are working!',
        body: 'You will now receive instant alerts for Trip Chat and activity updates.',
        url: '/trips',
        type: 'trip_chat',
        tripId: 'test',
    })

    return NextResponse.json({
        firebaseConfigured,
        sentCount: result.sentCount,
        failCount: result.failCount,
        errors: result.errors,
    })
}
