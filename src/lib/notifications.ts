import { cert, getApps, initializeApp, type App } from 'firebase-admin/app'
import { getMessaging } from 'firebase-admin/messaging'
import { createClient as createSupabaseAdmin, type SupabaseClient } from '@supabase/supabase-js'
import { sendActivityNotificationEmail, type ActivityEmailKind } from '@/lib/email'

let firebaseApp: App | null | undefined

export function getAdminSupabase(): SupabaseClient | null {
    const env = process.env
    const supabaseUrl = env['NEXT_PUBLIC_SUPABASE_URL']
    const serviceRoleKey = env['SUPABASE_SERVICE_ROLE_KEY']
    if (!supabaseUrl || !serviceRoleKey) {
        return null
    }
    return createSupabaseAdmin(supabaseUrl, serviceRoleKey, {
        auth: {
            autoRefreshToken: false,
            persistSession: false,
        },
    })
}

function getFirebaseApp(): App | null {
    if (firebaseApp !== undefined) return firebaseApp

    const existing = getApps()
    if (existing.length > 0) {
        firebaseApp = existing[0]
        return firebaseApp
    }

    try {
        const env = process.env
        const rawServiceAccount = env['FIREBASE_SERVICE_ACCOUNT_JSON']
        if (rawServiceAccount) {
            const decoded = rawServiceAccount.trim().startsWith('{')
                ? rawServiceAccount
                : Buffer.from(rawServiceAccount, 'base64').toString('utf8')
            const parsed = JSON.parse(decoded)
            firebaseApp = initializeApp({ credential: cert(parsed) })
            return firebaseApp
        }

        const projectId = env['FIREBASE_PROJECT_ID']
        const clientEmail = env['FIREBASE_CLIENT_EMAIL']
        const privateKey = env['FIREBASE_PRIVATE_KEY']?.replace(/\\n/g, '\n')

        if (projectId && clientEmail && privateKey) {
            firebaseApp = initializeApp({
                credential: cert({ projectId, clientEmail, privateKey }),
            })
            return firebaseApp
        }
    } catch (err) {
        console.error('[Push] Failed to initialize Firebase Admin SDK:', err)
    }

    firebaseApp = null
    return null
}

export function formatActivityTime12h(timeStr?: string | null): string {
    if (!timeStr) return 'TBD'
    const [hStr, mStr] = timeStr.split(':')
    const hour = Number(hStr)
    if (Number.isNaN(hour)) return timeStr
    const ampm = hour >= 12 ? 'PM' : 'AM'
    const displayHour = hour > 12 ? hour - 12 : hour === 0 ? 12 : hour
    return `${displayHour}:${(mStr || '00').padStart(2, '0')} ${ampm}`
}

export function formatActivityDateShort(dateStr?: string | null): string {
    if (!dateStr) return 'TBD'
    const part = dateStr.split('T')[0]
    const [y, m, d] = part.split('-').map(Number)
    if (!y || !m || !d) return part
    const dt = new Date(Date.UTC(y, m - 1, d))
    return dt.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
    })
}

export function isFirebaseAdminConfigured(): boolean {
    return getFirebaseApp() !== null
}

export type NotificationKind = ActivityEmailKind | 'trip_chat' | 'feedback_comment'

const INVALID_TOKEN_CODES = new Set([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token',
])

export async function sendPushToUsers(
    userIds: string[],
    payload: {
        title: string
        subtitle?: string
        body: string
        url: string
        type: NotificationKind
        tripId?: string
        threadId?: string
    }
): Promise<{ sentCount: number; failCount: number; errors: string[] }> {
    const app = getFirebaseApp()
    const admin = getAdminSupabase()
    const uniqueIds = Array.from(new Set(userIds.filter(Boolean)))
    if (!app) {
        return { sentCount: 0, failCount: 0, errors: ['Firebase Admin is not configured on the server'] }
    }
    if (!admin || uniqueIds.length === 0) {
        return { sentCount: 0, failCount: 0, errors: [] }
    }

    const { data: tokenRows, error } = await admin
        .from('user_device_tokens')
        .select('user_id, token, platform')
        .in('user_id', uniqueIds)

    if (error || !tokenRows || tokenRows.length === 0) {
        return {
            sentCount: 0,
            failCount: 0,
            errors: error ? [error.message] : ['No registered push device tokens found for recipient(s)'],
        }
    }

    // Fetch live unread notification counts per user for app icon badge
    const activeUserIds = Array.from(new Set(tokenRows.map((r) => r.user_id as string)))
    const { data: unreadRows } = await admin
        .from('notifications')
        .select('user_id')
        .in('user_id', activeUserIds)
        .is('read_at', null)

    const unreadByUser: Record<string, number> = {}
    for (const row of unreadRows || []) {
        const uid = row.user_id as string
        unreadByUser[uid] = (unreadByUser[uid] || 0) + 1
    }

    const messaging = getMessaging(app)
    const staleTokens: string[] = []
    const errors: string[] = []
    let sentCount = 0
    let failCount = 0

    const androidTitle = payload.subtitle
        ? `${payload.title} — ${payload.subtitle}`
        : payload.title

    const messages = tokenRows.map((row) => {
        const badgeCount = Math.max(1, unreadByUser[row.user_id as string] || 1)
        return {
            token: row.token as string,
            notification: {
                title: androidTitle,
                body: payload.body,
            },
            data: {
                url: payload.url,
                type: payload.type,
                tripId: payload.tripId || '',
                title: payload.title,
                subtitle: payload.subtitle || '',
                badge: String(badgeCount),
            },
            apns: {
                headers: {
                    'apns-priority': '10',
                    'apns-push-type': 'alert',
                },
                payload: {
                    aps: {
                        alert: {
                            title: payload.title,
                            ...(payload.subtitle ? { subtitle: payload.subtitle } : {}),
                            body: payload.body,
                        },
                        badge: badgeCount,
                        sound: 'default',
                        'thread-id': payload.threadId || (payload.tripId ? `trip-${payload.tripId}` : 'lfg-alerts'),
                    },
                },
            },
            android: {
                priority: 'high' as const,
                notification: {
                    title: androidTitle,
                    channelId: 'lfg_alerts',
                    sound: 'default',
                    notificationCount: badgeCount,
                },
            },
        }
    })

    for (let i = 0; i < messages.length; i += 500) {
        const batch = messages.slice(i, i + 500)
        try {
            const response = await messaging.sendEach(batch)
            response.responses.forEach((res, idx) => {
                if (res.success) {
                    sentCount++
                } else {
                    failCount++
                    const code = res.error?.code
                    const msg = res.error?.message || code || 'Unknown FCM error'
                    errors.push(code ? `${code}: ${msg}` : msg)
                    if (code && INVALID_TOKEN_CODES.has(code)) {
                        staleTokens.push(batch[idx].token)
                    }
                }
            })
        } catch (err) {
            console.error('[Push] Batch send error:', err)
            errors.push(err instanceof Error ? err.message : 'Batch send failed')
            failCount += batch.length
        }
    }

    if (staleTokens.length > 0) {
        await admin.from('user_device_tokens').delete().in('token', staleTokens)
    }

    return { sentCount, failCount, errors }
}

export interface ActivityNotificationFanoutParams {
    recipientUserIds: string[]
    tripId: string
    tripName: string
    type: ActivityEmailKind
    title: string
    subtitle?: string
    body: string
    activityTitle: string
    date: string
    time: string
    locationName?: string | null
    estimatedCost?: number | null
    changeSummary?: string[]
    sendEmail?: boolean
    legIndex?: number
    activityIndex?: number
}

/**
 * Fans out an activity notification:
 * 1. In-app notification inbox (Postgres `notifications` table)
 * 2. Native push notifications (iOS APNs + Android FCM via Firebase Admin)
 * 3. Email (only when enabled; disabled by default for activity_added / activity_updated)
 */
export async function notifyUsersForActivity(
    params: ActivityNotificationFanoutParams
): Promise<{ inAppCount: number; pushSent: number; emailSent: number }> {
    const uniqueRecipients = Array.from(new Set(params.recipientUserIds.filter(Boolean)))
    if (uniqueRecipients.length === 0) {
        return { inAppCount: 0, pushSent: 0, emailSent: 0 }
    }

    const admin = getAdminSupabase()
    if (!admin) {
        console.warn('[Notifications] SUPABASE_SERVICE_ROLE_KEY not configured; skipping notification fan-out.')
        return { inAppCount: 0, pushSent: 0, emailSent: 0 }
    }

    const baseUrl = (
        process.env['NEXT_PUBLIC_SITE_URL'] ||
        process.env['NEXT_PUBLIC_APP_URL'] ||
        'https://lfgplaces.com'
    ).replace(/\/+$/, '')

    const urlParams = new URLSearchParams()
    if (typeof params.legIndex === 'number') urlParams.set('leg', String(params.legIndex))
    if (params.date) urlParams.set('day', params.date.split('T')[0])
    if (typeof params.activityIndex === 'number' && params.activityIndex >= 0) {
        urlParams.set('activity', String(params.activityIndex))
    }
    if (params.activityTitle) urlParams.set('title', params.activityTitle)
    if (params.time) urlParams.set('time', params.time)
    const queryStr = urlParams.toString()

    const relativeUrl = queryStr
        ? `/trips/${params.tripId}?${queryStr}#itinerary`
        : `/trips/${params.tripId}#itinerary`
    const absoluteUrl = `${baseUrl}${relativeUrl}`
    const dateLabel = formatActivityDateShort(params.date)
    const timeLabel = formatActivityTime12h(params.time)

    // Activity adds and updates notify on phone (push + in-app) only — never email.
    const shouldSendEmail =
        params.sendEmail ?? (params.type !== 'activity_added' && params.type !== 'activity_updated')

    // 1. Insert in-app notifications first so badge counts include these new alerts
    let inAppCount = 0
    try {
        const rows = uniqueRecipients.map((uid) => ({
            user_id: uid,
            trip_id: params.tripId,
            type: params.type,
            title: params.title,
            body: params.body,
            url: relativeUrl,
        }))
        const { error: insertError } = await admin.from('notifications').insert(rows)
        if (insertError) {
            console.error('[Notifications] Failed to insert in-app notifications:', insertError)
        } else {
            inAppCount = rows.length
        }
    } catch (err) {
        console.error('[Notifications] In-app insert exception:', err)
    }

    // 2. Send native phone push notifications (+ fetch email profiles only when sending email)
    const pushPromise = sendPushToUsers(uniqueRecipients, {
        title: params.title,
        subtitle: params.subtitle || params.tripName,
        body: params.body,
        url: relativeUrl,
        type: params.type,
        tripId: params.tripId,
    }).catch((err) => {
        console.error('[Notifications] Push error:', err)
        return { sentCount: 0, failCount: 0 }
    })

    if (!shouldSendEmail) {
        const pushResult = await pushPromise
        return {
            inAppCount,
            pushSent: pushResult.sentCount,
            emailSent: 0,
        }
    }

    const [pushResult, profilesResult] = await Promise.all([
        pushPromise,
        admin
            .from('profiles')
            .select('id, email, first_name, full_name')
            .in('id', uniqueRecipients),
    ])

    // 3. Send emails via Resend in parallel
    let emailSent = 0
    const profiles = (profilesResult.data || []) as Array<{
        id: string
        email?: string | null
        first_name?: string | null
        full_name?: string | null
    }>

    const emailResults = await Promise.all(
        profiles
            .filter((p) => p.email)
            .map((p) =>
                sendActivityNotificationEmail({
                    to: p.email!,
                    recipientName: p.first_name || p.full_name,
                    kind: params.type,
                    tripName: params.tripName,
                    activityTitle: params.activityTitle,
                    dateLabel,
                    timeLabel,
                    locationName: params.locationName,
                    estimatedCost: params.estimatedCost,
                    changeSummary: params.changeSummary,
                    tripUrl: absoluteUrl,
                })
            )
    )

    for (const r of emailResults) {
        if (r.sent) emailSent++
    }

    return {
        inAppCount,
        pushSent: pushResult.sentCount,
        emailSent,
    }
}

export interface TripChatNotificationParams {
    recipientUserIds: string[]
    tripId: string
    tripName: string
    senderName: string
    messagePreview: string
}

/**
 * Fans out a trip chat notification to phone push + in-app notification inbox (no email).
 */
export async function notifyUsersForTripChat(
    params: TripChatNotificationParams
): Promise<{ inAppCount: number; pushSent: number }> {
    const uniqueRecipients = Array.from(new Set(params.recipientUserIds.filter(Boolean)))
    if (uniqueRecipients.length === 0) {
        return { inAppCount: 0, pushSent: 0 }
    }

    const admin = getAdminSupabase()
    if (!admin) {
        console.warn('[Notifications] SUPABASE_SERVICE_ROLE_KEY not configured; skipping chat notification fan-out.')
        return { inAppCount: 0, pushSent: 0 }
    }

    const relativeUrl = `/trips/${params.tripId}?chat=1`
    const trimmedPreview = params.messagePreview.trim()
    const body = trimmedPreview.length > 140 ? `${trimmedPreview.slice(0, 137)}...` : trimmedPreview
    const title = `${params.senderName} in ${params.tripName}`

    let inAppCount = 0
    try {
        const rows = uniqueRecipients.map((uid) => ({
            user_id: uid,
            trip_id: params.tripId,
            type: 'trip_chat' as const,
            title,
            body,
            url: relativeUrl,
        }))
        const { error: insertError } = await admin.from('notifications').insert(rows)
        if (insertError) {
            console.error('[Notifications] Failed to insert chat in-app notifications:', insertError)
        } else {
            inAppCount = rows.length
        }
    } catch (err) {
        console.error('[Notifications] Chat in-app insert exception:', err)
    }

    const pushResult = await sendPushToUsers(uniqueRecipients, {
        title: params.senderName,
        subtitle: params.tripName,
        body,
        url: relativeUrl,
        type: 'trip_chat',
        tripId: params.tripId,
    }).catch((err) => {
        console.error('[Notifications] Chat push error:', err)
        return { sentCount: 0, failCount: 0 }
    })

    return {
        inAppCount,
        pushSent: pushResult.sentCount,
    }
}

export interface ActivityCommentNotificationParams {
    recipientUserIds: string[]
    tripId: string
    tripName: string
    senderName: string
    activityTitle: string
    commentPreview: string
    date: string
    time: string
    legIndex: number
    activityIndex: number
}

/**
 * Fans out an activity chat / Q&A notification to registered activity attendees
 * via phone push + in-app notification inbox (no email).
 */
export async function notifyUsersForActivityComment(
    params: ActivityCommentNotificationParams
): Promise<{ inAppCount: number; pushSent: number }> {
    const uniqueRecipients = Array.from(new Set(params.recipientUserIds.filter(Boolean)))
    if (uniqueRecipients.length === 0) {
        return { inAppCount: 0, pushSent: 0 }
    }

    const admin = getAdminSupabase()
    if (!admin) {
        console.warn('[Notifications] SUPABASE_SERVICE_ROLE_KEY not configured; skipping activity comment notification fan-out.')
        return { inAppCount: 0, pushSent: 0 }
    }

    const urlParams = new URLSearchParams()
    urlParams.set('leg', String(params.legIndex))
    if (params.date) urlParams.set('day', params.date.split('T')[0])
    if (params.activityIndex >= 0) urlParams.set('activity', String(params.activityIndex))
    if (params.activityTitle) urlParams.set('title', params.activityTitle)
    if (params.time) urlParams.set('time', params.time)
    urlParams.set('tab', 'chat')

    const relativeUrl = `/trips/${params.tripId}?${urlParams.toString()}#itinerary`
    const trimmedPreview = params.commentPreview.trim()
    const body = trimmedPreview.length > 140 ? `${trimmedPreview.slice(0, 137)}...` : trimmedPreview
    const title = `${params.senderName} on "${params.activityTitle}"`

    let inAppCount = 0
    try {
        const rows = uniqueRecipients.map((uid) => ({
            user_id: uid,
            trip_id: params.tripId,
            type: 'trip_chat' as const,
            title,
            body,
            url: relativeUrl,
        }))
        const { error: insertError } = await admin.from('notifications').insert(rows)
        if (insertError) {
            console.error('[Notifications] Failed to insert activity comment in-app notifications:', insertError)
        } else {
            inAppCount = rows.length
        }
    } catch (err) {
        console.error('[Notifications] Activity comment in-app insert exception:', err)
    }

    const pushResult = await sendPushToUsers(uniqueRecipients, {
        title: `${params.senderName} • ${params.activityTitle}`,
        subtitle: params.tripName,
        body,
        url: relativeUrl,
        type: 'trip_chat',
        tripId: params.tripId,
    }).catch((err) => {
        console.error('[Notifications] Activity comment push error:', err)
        return { sentCount: 0, failCount: 0 }
    })

    return {
        inAppCount,
        pushSent: pushResult.sentCount,
    }
}

export interface FeedbackCommentNotificationParams {
    recipientUserIds: string[]
    feedbackId: string
    feedbackTitle: string
    senderName: string
    commentPreview: string
}

/**
 * Fans out a feedback comment notification to the feedback submitter and admins
 * via phone push (APNs/FCM) + in-app notification inbox (no email).
 */
export async function notifyUsersForFeedbackComment(
    params: FeedbackCommentNotificationParams
): Promise<{ inAppCount: number; pushSent: number }> {
    const uniqueRecipients = Array.from(new Set(params.recipientUserIds.filter(Boolean)))
    if (uniqueRecipients.length === 0) {
        return { inAppCount: 0, pushSent: 0 }
    }

    const admin = getAdminSupabase()
    if (!admin) {
        console.warn('[Notifications] SUPABASE_SERVICE_ROLE_KEY not configured; skipping feedback comment notification fan-out.')
        return { inAppCount: 0, pushSent: 0 }
    }

    const relativeUrl = `/feedback/${params.feedbackId}`
    const trimmedPreview = params.commentPreview.trim()
    const body = trimmedPreview.length > 140 ? `${trimmedPreview.slice(0, 137)}...` : trimmedPreview
    const title = `${params.senderName} on "${params.feedbackTitle}"`

    let inAppCount = 0
    try {
        const rows = uniqueRecipients.map((uid) => ({
            user_id: uid,
            trip_id: null,
            type: 'trip_chat' as const,
            title,
            body,
            url: relativeUrl,
        }))
        const { error: insertError } = await admin.from('notifications').insert(rows)
        if (insertError) {
            console.error('[Notifications] Failed to insert feedback comment in-app notifications:', insertError)
        } else {
            inAppCount = rows.length
        }
    } catch (err) {
        console.error('[Notifications] Feedback comment in-app insert exception:', err)
    }

    const pushResult = await sendPushToUsers(uniqueRecipients, {
        title: `${params.senderName} • Feedback`,
        subtitle: params.feedbackTitle,
        body,
        url: relativeUrl,
        type: 'feedback_comment',
        threadId: `feedback-${params.feedbackId}`,
    }).catch((err) => {
        console.error('[Notifications] Feedback comment push error:', err)
        return { sentCount: 0, failCount: 0 }
    })

    return {
        inAppCount,
        pushSent: pushResult.sentCount,
    }
}
