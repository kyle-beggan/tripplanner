import { timingSafeEqual } from 'crypto'
import { NextResponse } from 'next/server'
import {
    formatActivityTime12h,
    getAdminSupabase,
    notifyUsersForActivity,
} from '@/lib/notifications'

const TARGET_TIMEZONE = 'America/New_York'
const WINDOW_MIN_MINUTES = 15
const WINDOW_MAX_MINUTES = 35

function safeSecretEqual(a: string, b: string): boolean {
    const aBuf = Buffer.from(a)
    const bBuf = Buffer.from(b)
    if (aBuf.length !== bBuf.length) return false
    return timingSafeEqual(aBuf, bBuf)
}

/**
 * Converts a local clock date (YYYY-MM-DD) and time (HH:MM) in America/New_York
 * to an exact UTC epoch timestamp in milliseconds, accounting for EST/EDT automatically.
 */
function easternLocalToUtcMs(dateStr: string, timeStr: string): number | null {
    const [yStr, mStr, dStr] = dateStr.split('T')[0].split('-')
    const [hStr, minStr] = (timeStr || '').split(':')
    const y = Number(yStr)
    const m = Number(mStr)
    const d = Number(dStr)
    const h = Number(hStr)
    const min = Number(minStr ?? '0')

    if (!y || !m || !d || Number.isNaN(h) || Number.isNaN(min)) return null

    // Start with a UTC guess at the same wall-clock components, then apply the exact IANA offset
    const guessUtc = Date.UTC(y, m - 1, d, h, min, 0)
    const dtf = new Intl.DateTimeFormat('en-US', {
        timeZone: TARGET_TIMEZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
    })

    const getOffsetMs = (utcMs: number) => {
        const parts = dtf.formatToParts(new Date(utcMs))
        const map: Record<string, number> = {}
        for (const p of parts) {
            if (p.type !== 'literal') map[p.type] = Number(p.value)
        }
        const zonedAsUtc = Date.UTC(
            map.year,
            map.month - 1,
            map.day,
            map.hour === 24 ? 0 : map.hour,
            map.minute,
            map.second
        )
        return zonedAsUtc - utcMs
    }

    // Two-pass refinement handles DST spring-forward/fall-back boundaries accurately
    const offset1 = getOffsetMs(guessUtc)
    const pass1 = guessUtc - offset1
    const offset2 = getOffsetMs(pass1)
    return guessUtc - offset2
}

interface ScheduledActivity {
    time?: string
    description?: string
    location_name?: string
    estimated_cost?: number
    participants?: string[]
}

interface DailySchedule {
    date?: string
    activities?: ScheduledActivity[]
}

interface TripLeg {
    name?: string
    schedule?: DailySchedule[]
}

async function handleReminderCron(request: Request) {
    const expectedSecret = process.env['CRON_SECRET']
    if (!expectedSecret) {
        return NextResponse.json(
            { error: 'CRON_SECRET is not configured on the server.' },
            { status: 503 }
        )
    }

    const authHeader = request.headers.get('authorization') || ''
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
    const querySecret = new URL(request.url).searchParams.get('secret') || ''
    const provided = bearerToken || querySecret

    if (!provided || !safeSecretEqual(provided, expectedSecret)) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const admin = getAdminSupabase()
    if (!admin) {
        return NextResponse.json(
            { error: 'SUPABASE_SERVICE_ROLE_KEY is not configured.' },
            { status: 503 }
        )
    }

    const nowMs = Date.now()
    // Broad +/- 2 day UTC date filter so we never miss a trip around midnight ET
    const minEndDate = new Date(nowMs - 2 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]

    const { data: trips, error } = await admin
        .from('trips')
        .select('id, name, locations')
        .or(`end_date.is.null,end_date.gte.${minEndDate}`)

    if (error) {
        console.error('[Cron activity-reminders] Failed to load trips:', error)
        return NextResponse.json({ error: error.message }, { status: 500 })
    }

    let activitiesChecked = 0
    let remindersSent = 0
    let pushSentTotal = 0
    let emailSentTotal = 0

    for (const trip of (trips || []) as Array<{ id: string; name: string; locations: TripLeg[] | null }>) {
        const legs = Array.isArray(trip.locations) ? trip.locations : []
        for (let legIdx = 0; legIdx < legs.length; legIdx++) {
            const schedule = Array.isArray(legs[legIdx]?.schedule) ? legs[legIdx].schedule! : []
            for (const day of schedule) {
                const dateStr = day.date?.split('T')[0]
                if (!dateStr) continue

                const activities = Array.isArray(day.activities) ? day.activities : []
                for (let actIdx = 0; actIdx < activities.length; actIdx++) {
                    const act = activities[actIdx]
                    if (!act.time || !act.description) continue
                    const participantIds = Array.isArray(act.participants)
                        ? Array.from(new Set(act.participants.filter(Boolean)))
                        : []
                    if (participantIds.length === 0) continue

                    activitiesChecked++
                    const startUtcMs = easternLocalToUtcMs(dateStr, act.time)
                    if (!startUtcMs) continue

                    const minutesUntilStart = (startUtcMs - nowMs) / 60_000
                    if (minutesUntilStart < WINDOW_MIN_MINUTES || minutesUntilStart > WINDOW_MAX_MINUTES) {
                        continue
                    }

                    // Atomically claim reminder slots via UNIQUE reminder_key so we never double-notify
                    const logRows = participantIds.map((uid) => ({
                        reminder_key: `${trip.id}:${legIdx}:${dateStr}:${act.time}:${act.description}:${uid}`,
                        trip_id: trip.id,
                        user_id: uid,
                    }))

                    const { data: insertedRows, error: logError } = await admin
                        .from('activity_reminder_logs')
                        .upsert(logRows, { onConflict: 'reminder_key', ignoreDuplicates: true })
                        .select('user_id')

                    if (logError) {
                        console.error('[Cron activity-reminders] Dedup log error:', logError)
                        continue
                    }

                    const usersToNotify = (insertedRows || []).map((r: { user_id: string }) => r.user_id)
                    if (usersToNotify.length === 0) continue

                    const timeLabel = formatActivityTime12h(act.time)
                    const result = await notifyUsersForActivity({
                        recipientUserIds: usersToNotify,
                        tripId: trip.id,
                        tripName: trip.name || 'Your Trip',
                        type: 'activity_reminder',
                        title: 'Starting in 30 Minutes',
                        subtitle: trip.name || 'Your Trip',
                        body: `"${act.description}" starts at ${timeLabel} ET${act.location_name ? ` — ${act.location_name}` : ''}`,
                        activityTitle: act.description,
                        date: dateStr,
                        time: act.time,
                        locationName: act.location_name,
                        estimatedCost: act.estimated_cost,
                        legIndex: legIdx,
                        activityIndex: actIdx,
                    })

                    remindersSent += usersToNotify.length
                    pushSentTotal += result.pushSent
                    emailSentTotal += result.emailSent
                }
            }
        }
    }

    return NextResponse.json({
        ok: true,
        timezone: TARGET_TIMEZONE,
        activitiesChecked,
        remindersSent,
        pushSent: pushSentTotal,
        emailSent: emailSentTotal,
    })
}

export async function GET(request: Request) {
    return handleReminderCron(request)
}

export async function POST(request: Request) {
    return handleReminderCron(request)
}
