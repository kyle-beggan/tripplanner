interface CalendarActivity {
    time?: string
    description?: string
    location_name?: string
    estimated_cost?: number
}

interface CalendarDay {
    date?: string
    activities?: CalendarActivity[]
}

interface CalendarLodging {
    id?: string
    name?: string
    address?: string
    booked?: boolean
}

interface CalendarLeg {
    name?: string
    start_date?: string | null
    end_date?: string | null
    lodging?: CalendarLodging[]
    schedule?: CalendarDay[]
}

export interface CalendarTripInput {
    id: string
    name: string
    description?: string | null
    start_date?: string | null
    end_date?: string | null
    locations?: CalendarLeg[] | null
}

function escapeIcsText(value: string): string {
    return value
        .replace(/\\/g, '\\\\')
        .replace(/\r?\n/g, '\\n')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,')
}

function foldIcsLine(line: string): string {
    if (line.length <= 75) return line
    const parts: string[] = []
    let remaining = line
    parts.push(remaining.slice(0, 75))
    remaining = remaining.slice(75)
    while (remaining.length > 0) {
        parts.push(' ' + remaining.slice(0, 74))
        remaining = remaining.slice(74)
    }
    return parts.join('\r\n')
}

function parseYmd(dateStr?: string | null): { y: number; m: number; d: number } | null {
    if (!dateStr) return null
    const part = dateStr.split('T')[0]
    const [yStr, mStr, dStr] = part.split('-')
    const y = Number(yStr)
    const m = Number(mStr)
    const d = Number(dStr)
    if (!y || !m || !d || Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d)) return null
    return { y, m, d }
}

function pad2(n: number): string {
    return String(n).padStart(2, '0')
}

function formatIcsDate(y: number, m: number, d: number): string {
    return `${y}${pad2(m)}${pad2(d)}`
}

function addDaysYmd(ymd: { y: number; m: number; d: number }, days: number): { y: number; m: number; d: number } {
    const dt = new Date(Date.UTC(ymd.y, ymd.m - 1, ymd.d + days))
    return {
        y: dt.getUTCFullYear(),
        m: dt.getUTCMonth() + 1,
        d: dt.getUTCDate(),
    }
}

function formatStampUtc(date = new Date()): string {
    return (
        date.getUTCFullYear() +
        pad2(date.getUTCMonth() + 1) +
        pad2(date.getUTCDate()) +
        'T' +
        pad2(date.getUTCHours()) +
        pad2(date.getUTCMinutes()) +
        pad2(date.getUTCSeconds()) +
        'Z'
    )
}

export function buildTripIcs(trip: CalendarTripInput, tripUrl?: string): string {
    const dtStamp = formatStampUtc()
    const lines: string[] = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//LFG Places//Trip Planner//EN',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        `X-WR-CALNAME:${escapeIcsText(trip.name)}`,
    ]

    const pushEvent = (fields: string[]) => {
        lines.push('BEGIN:VEVENT')
        for (const f of fields) {
            lines.push(foldIcsLine(f))
        }
        lines.push('END:VEVENT')
    }

    // 1. Overall trip all-day event
    const tripStart = parseYmd(trip.start_date)
    const tripEnd = parseYmd(trip.end_date) || tripStart
    if (tripStart && tripEnd) {
        const exclusiveEnd = addDaysYmd(tripEnd, 1)
        const descParts = [trip.description?.trim(), tripUrl ? `View trip: ${tripUrl}` : ''].filter(Boolean)
        pushEvent([
            `UID:trip-${trip.id}@lfgplaces.com`,
            `DTSTAMP:${dtStamp}`,
            `DTSTART;VALUE=DATE:${formatIcsDate(tripStart.y, tripStart.m, tripStart.d)}`,
            `DTEND;VALUE=DATE:${formatIcsDate(exclusiveEnd.y, exclusiveEnd.m, exclusiveEnd.d)}`,
            `SUMMARY:${escapeIcsText(trip.name)}`,
            ...(descParts.length > 0 ? [`DESCRIPTION:${escapeIcsText(descParts.join('\n\n'))}`] : []),
            ...(tripUrl ? [`URL:${tripUrl}`] : []),
        ])
    }

    const legs = Array.isArray(trip.locations) ? trip.locations : []

    legs.forEach((leg, legIdx) => {
        const legStart = parseYmd(leg.start_date) || tripStart
        const legEnd = parseYmd(leg.end_date) || legStart

        // 2. Booked lodging stays
        const bookedLodging = (leg.lodging || []).filter((l) => l.booked && l.name)
        bookedLodging.forEach((lodging, lIdx) => {
            if (!legStart || !legEnd) return
            const exclusiveEnd = addDaysYmd(legEnd, 1)
            pushEvent([
                `UID:trip-${trip.id}-leg-${legIdx}-lodging-${lodging.id || lIdx}@lfgplaces.com`,
                `DTSTAMP:${dtStamp}`,
                `DTSTART;VALUE=DATE:${formatIcsDate(legStart.y, legStart.m, legStart.d)}`,
                `DTEND;VALUE=DATE:${formatIcsDate(exclusiveEnd.y, exclusiveEnd.m, exclusiveEnd.d)}`,
                `SUMMARY:${escapeIcsText(`Stay: ${lodging.name}`)}`,
                ...(lodging.address ? [`LOCATION:${escapeIcsText(lodging.address)}`] : []),
                `DESCRIPTION:${escapeIcsText(`${trip.name}${leg.name ? ` — ${leg.name}` : ''}`)}`,
            ])
        })

        // 3. Scheduled activities
        const schedule = Array.isArray(leg.schedule) ? leg.schedule : []
        schedule.forEach((day, dayIdx) => {
            const ymd = parseYmd(day.date)
            if (!ymd) return
            const acts = Array.isArray(day.activities) ? day.activities : []
            acts.forEach((act, actIdx) => {
                if (!act.description) return

                const [hRaw, mRaw] = (act.time || '09:00').split(':')
                const startH = Math.min(23, Math.max(0, Number(hRaw) || 9))
                const startM = Math.min(59, Math.max(0, Number(mRaw) || 0))
                const totalEndMinutes = startH * 60 + startM + 90
                const endDayOffset = Math.floor(totalEndMinutes / (24 * 60))
                const endH = Math.floor((totalEndMinutes % (24 * 60)) / 60)
                const endM = totalEndMinutes % 60
                const endYmd = addDaysYmd(ymd, endDayOffset)

                const dtStart = `${formatIcsDate(ymd.y, ymd.m, ymd.d)}T${pad2(startH)}${pad2(startM)}00`
                const dtEnd = `${formatIcsDate(endYmd.y, endYmd.m, endYmd.d)}T${pad2(endH)}${pad2(endM)}00`

                const descParts = [
                    `Trip: ${trip.name}${leg.name ? ` (${leg.name})` : ''}`,
                    act.estimated_cost && act.estimated_cost > 0
                        ? `Estimated cost: $${act.estimated_cost.toFixed(2)}`
                        : '',
                    tripUrl ? `Details: ${tripUrl}` : '',
                ].filter(Boolean)

                pushEvent([
                    `UID:trip-${trip.id}-leg-${legIdx}-day-${dayIdx}-act-${actIdx}@lfgplaces.com`,
                    `DTSTAMP:${dtStamp}`,
                    `DTSTART:${dtStart}`,
                    `DTEND:${dtEnd}`,
                    `SUMMARY:${escapeIcsText(act.description)}`,
                    ...(act.location_name ? [`LOCATION:${escapeIcsText(act.location_name)}`] : []),
                    `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
                ])
            })
        })
    })

    lines.push('END:VCALENDAR')
    return lines.join('\r\n') + '\r\n'
}
