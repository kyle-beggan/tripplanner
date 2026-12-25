import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'

export type WeatherCategory =
    | 'sunny'
    | 'partly_cloudy'
    | 'cloudy'
    | 'fog'
    | 'drizzle'
    | 'rain'
    | 'snow'
    | 'thunderstorm'

export interface DailyWeatherCard {
    date: string // YYYY-MM-DD (trip date)
    legName: string
    resolvedLocation: string
    source: 'forecast' | 'historical'
    weatherCode: number
    category: WeatherCategory
    condition: string
    highF: number
    lowF: number
    precipChance: number | null
    precipInches: number | null
    windMph: number | null
    uvIndex: number | null
}

interface TripLeg {
    name?: string
    start_date?: string | null
    end_date?: string | null
    lodging?: Array<{ lat?: number; lng?: number }>
}

const geoCache = new Map<string, { lat: number; lng: number; label: string }>()

function mapWmoCode(code: number): { category: WeatherCategory; condition: string } {
    if (code === 0) return { category: 'sunny', condition: 'Sunny' }
    if (code === 1) return { category: 'sunny', condition: 'Mostly Sunny' }
    if (code === 2) return { category: 'partly_cloudy', condition: 'Partly Cloudy' }
    if (code === 3) return { category: 'cloudy', condition: 'Overcast' }
    if (code === 45 || code === 48) return { category: 'fog', condition: 'Foggy' }
    if (code >= 51 && code <= 57) return { category: 'drizzle', condition: 'Light Drizzle' }
    if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) {
        return { category: 'rain', condition: code >= 80 ? 'Rain Showers' : 'Rain' }
    }
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
        return { category: 'snow', condition: 'Snow' }
    }
    if (code >= 95) return { category: 'thunderstorm', condition: 'Thunderstorms' }
    return { category: 'partly_cloudy', condition: 'Partly Cloudy' }
}

function addDaysYmd(ymd: string, delta: number): string {
    const [y, m, d] = ymd.split('-').map(Number)
    const dt = new Date(Date.UTC(y, m - 1, d + delta))
    return dt.toISOString().split('T')[0]
}

function listDatesInclusive(startYmd: string, endYmd: string, maxDays = 21): string[] {
    const out: string[] = []
    let cur = startYmd
    while (cur <= endYmd && out.length < maxDays) {
        out.push(cur)
        cur = addDaysYmd(cur, 1)
    }
    return out
}

function shiftYearYmd(ymd: string, yearDelta: number): string {
    const [y, m, d] = ymd.split('-').map(Number)
    // Clamp Feb 29 -> Feb 28 when shifting into non-leap year
    const clampedDay = m === 2 && d === 29 ? 28 : d
    const dt = new Date(Date.UTC(y + yearDelta, m - 1, clampedDay))
    return dt.toISOString().split('T')[0]
}

async function geocodeLocation(query: string): Promise<{ lat: number; lng: number; label: string } | null> {
    const clean = query.trim()
    if (!clean) return null

    const cacheKey = clean.toLowerCase()
    const cached = geoCache.get(cacheKey)
    if (cached) return cached

    // 1. Try Open-Meteo Geocoding API (free, no key needed)
    // Open-Meteo matches best on city name alone, then we disambiguate with state/region text if present
    const parts = clean.split(',').map((s) => s.trim()).filter(Boolean)
    const cityToken = parts[0] || clean
    const regionHint = (parts[1] || '').toLowerCase()

    try {
        const res = await fetch(
            `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityToken)}&count=10&language=en&format=json`,
            { next: { revalidate: 86400 } }
        )
        if (res.ok) {
            const data = (await res.json()) as {
                results?: Array<{
                    name: string
                    admin1?: string
                    country?: string
                    country_code?: string
                    latitude: number
                    longitude: number
                }>
            }
            const results = data.results || []
            if (results.length > 0) {
                const US_STATES: Record<string, string> = {
                    al: 'alabama', ak: 'alaska', az: 'arizona', ar: 'arkansas', ca: 'california',
                    co: 'colorado', ct: 'connecticut', de: 'delaware', fl: 'florida', ga: 'georgia',
                    hi: 'hawaii', id: 'idaho', il: 'illinois', in: 'indiana', ia: 'iowa',
                    ks: 'kansas', ky: 'kentucky', la: 'louisiana', me: 'maine', md: 'maryland',
                    ma: 'massachusetts', mi: 'michigan', mn: 'minnesota', ms: 'mississippi', mo: 'missouri',
                    mt: 'montana', ne: 'nebraska', nv: 'nevada', nh: 'new hampshire', nj: 'new jersey',
                    nm: 'new mexico', ny: 'new york', nc: 'north carolina', nd: 'north dakota', oh: 'ohio',
                    ok: 'oklahoma', or: 'oregon', pa: 'pennsylvania', ri: 'rhode island', sc: 'south carolina',
                    sd: 'south dakota', tn: 'tennessee', tx: 'texas', ut: 'utah', vt: 'vermont',
                    va: 'virginia', wa: 'washington', wv: 'west virginia', wi: 'wisconsin', wy: 'wyoming',
                    dc: 'district of columbia',
                }
                const expandedHint = US_STATES[regionHint] || regionHint

                const matched =
                    (expandedHint
                        ? results.find(
                              (r) =>
                                  r.admin1?.toLowerCase().includes(expandedHint) ||
                                  r.country?.toLowerCase().includes(expandedHint) ||
                                  r.country_code?.toLowerCase() === regionHint
                          )
                        : null) || results[0]

                const resolved = {
                    lat: matched.latitude,
                    lng: matched.longitude,
                    label: [matched.name, matched.admin1].filter(Boolean).join(', '),
                }
                geoCache.set(cacheKey, resolved)
                return resolved
            }
        }
    } catch {
        // Fall through to Google Geocoding
    }

    // 2. Fallback to Google Geocoding API if configured
    const env = process.env
    const googleKey = env['GOOGLE_MAPS_API_KEY'] || env['NEXT_PUBLIC_GOOGLE_MAPS_API_KEY']
    if (googleKey) {
        try {
            const gRes = await fetch(
                `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(clean)}&key=${encodeURIComponent(googleKey)}`,
                { next: { revalidate: 86400 } }
            )
            if (gRes.ok) {
                const gData = (await gRes.json()) as {
                    results?: Array<{
                        formatted_address?: string
                        geometry?: { location?: { lat: number; lng: number } }
                    }>
                }
                const loc = gData.results?.[0]?.geometry?.location
                if (loc && typeof loc.lat === 'number' && typeof loc.lng === 'number') {
                    const resolved = {
                        lat: loc.lat,
                        lng: loc.lng,
                        label: gData.results?.[0]?.formatted_address || clean,
                    }
                    geoCache.set(cacheKey, resolved)
                    return resolved
                }
            }
        } catch {
            // Ignore
        }
    }

    return null
}

interface OpenMeteoDailyResponse {
    daily?: {
        time?: string[]
        weather_code?: Array<number | null>
        temperature_2m_max?: Array<number | null>
        temperature_2m_min?: Array<number | null>
        precipitation_probability_max?: Array<number | null>
        precipitation_sum?: Array<number | null>
        wind_speed_10m_max?: Array<number | null>
        uv_index_max?: Array<number | null>
    }
}

async function fetchLegWeather(
    legName: string,
    coords: { lat: number; lng: number; label: string },
    dates: string[],
    todayEt: string
): Promise<DailyWeatherCard[]> {
    if (dates.length === 0) return []

    const forecastMinDate = addDaysYmd(todayEt, -1)
    const forecastMaxDate = addDaysYmd(todayEt, 15)

    const forecastDates = dates.filter((d) => d >= forecastMinDate && d <= forecastMaxDate)
    const historicalDates = dates.filter((d) => d < forecastMinDate || d > forecastMaxDate)

    const cardsByDate = new Map<string, DailyWeatherCard>()

    // 1. Live forecast via Open-Meteo Forecast API
    if (forecastDates.length > 0) {
        const start = forecastDates[0]
        const end = forecastDates[forecastDates.length - 1]
        const url =
            `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}` +
            `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,uv_index_max` +
            `&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=auto` +
            `&start_date=${start}&end_date=${end}`

        try {
            const res = await fetch(url, { next: { revalidate: 3600 } })
            if (res.ok) {
                const data = (await res.json()) as OpenMeteoDailyResponse
                const times = data.daily?.time || []
                times.forEach((d, idx) => {
                    const code = Number(data.daily?.weather_code?.[idx] ?? 2)
                    const high = data.daily?.temperature_2m_max?.[idx]
                    const low = data.daily?.temperature_2m_min?.[idx]
                    if (typeof high !== 'number' || typeof low !== 'number') return
                    const mapped = mapWmoCode(code)
                    const precipProb = data.daily?.precipitation_probability_max?.[idx]
                    const precipIn = data.daily?.precipitation_sum?.[idx]
                    const wind = data.daily?.wind_speed_10m_max?.[idx]
                    const uv = data.daily?.uv_index_max?.[idx]

                    cardsByDate.set(d, {
                        date: d,
                        legName,
                        resolvedLocation: coords.label,
                        source: 'forecast',
                        weatherCode: code,
                        category: mapped.category,
                        condition: mapped.condition,
                        highF: Math.round(high),
                        lowF: Math.round(low),
                        precipChance: typeof precipProb === 'number' ? Math.round(precipProb) : null,
                        precipInches: typeof precipIn === 'number' ? Number(precipIn.toFixed(2)) : null,
                        windMph: typeof wind === 'number' ? Math.round(wind) : null,
                        uvIndex: typeof uv === 'number' ? Math.round(uv) : null,
                    })
                })
            }
        } catch (err) {
            console.error('[Weather] Forecast fetch failed:', err)
        }
    }

    // 2. Typical seasonal weather via Open-Meteo Archive API (same dates last year for future trips > 15d out, or actual past dates)
    if (historicalDates.length > 0) {
        const mappedPairs = historicalDates.map((tripDate) => {
            // If trip date is in the future (or within last 5 days where archive may lag), use same date 1 year prior
            const archiveCutoff = addDaysYmd(todayEt, -6)
            const queryDate = tripDate > archiveCutoff ? shiftYearYmd(tripDate, -1) : tripDate
            return { tripDate, queryDate }
        })

        // Group contiguous/same-range archive fetch
        const sortedQueryDates = mappedPairs.map((p) => p.queryDate).sort()
        const archiveStart = sortedQueryDates[0]
        const archiveEnd = sortedQueryDates[sortedQueryDates.length - 1]

        const url =
            `https://archive-api.open-meteo.com/v1/archive?latitude=${coords.lat}&longitude=${coords.lng}` +
            `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max` +
            `&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=auto` +
            `&start_date=${archiveStart}&end_date=${archiveEnd}`

        try {
            const res = await fetch(url, { next: { revalidate: 86400 } })
            if (res.ok) {
                const data = (await res.json()) as OpenMeteoDailyResponse
                const times = data.daily?.time || []
                const indexByArchiveDate = new Map<string, number>()
                times.forEach((t, i) => indexByArchiveDate.set(t, i))

                for (const { tripDate, queryDate } of mappedPairs) {
                    const idx = indexByArchiveDate.get(queryDate)
                    if (idx === undefined) continue
                    const code = Number(data.daily?.weather_code?.[idx] ?? 2)
                    const high = data.daily?.temperature_2m_max?.[idx]
                    const low = data.daily?.temperature_2m_min?.[idx]
                    if (typeof high !== 'number' || typeof low !== 'number') continue
                    const mapped = mapWmoCode(code)
                    const precipIn = data.daily?.precipitation_sum?.[idx]
                    const wind = data.daily?.wind_speed_10m_max?.[idx]

                    cardsByDate.set(tripDate, {
                        date: tripDate,
                        legName,
                        resolvedLocation: coords.label,
                        source: 'historical',
                        weatherCode: code,
                        category: mapped.category,
                        condition: mapped.condition,
                        highF: Math.round(high),
                        lowF: Math.round(low),
                        precipChance: null,
                        precipInches: typeof precipIn === 'number' ? Number(precipIn.toFixed(2)) : null,
                        windMph: typeof wind === 'number' ? Math.round(wind) : null,
                        uvIndex: null,
                    })
                }
            }
        } catch (err) {
            console.error('[Weather] Historical fetch failed:', err)
        }
    }

    return dates
        .map((d) => cardsByDate.get(d))
        .filter((c): c is DailyWeatherCard => Boolean(c))
}

export async function GET(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    const { id: rawId } = await context.params
    const id = typeof rawId === 'string' ? rawId.trim() : ''
    if (!id || id.length < 32) {
        return NextResponse.json({ error: 'Invalid trip ID' }, { status: 400 })
    }

    const legIndexParam = new URL(request.url).searchParams.get('legIndex')
    const parsedLegIndex =
        legIndexParam !== null && legIndexParam !== '' ? Number(legIndexParam) : null

    const supabase = await createClient()
    const {
        data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { data: trip, error } = await supabase
        .from('trips')
        .select('id, name, start_date, end_date, locations')
        .eq('id', id)
        .single()

    if (error || !trip) {
        return NextResponse.json({ error: 'Trip not found' }, { status: 404 })
    }

    const todayEt = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/New_York',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date())

    const allLegs = Array.isArray(trip.locations) ? (trip.locations as TripLeg[]) : []
    const legs =
        parsedLegIndex !== null &&
        Number.isInteger(parsedLegIndex) &&
        parsedLegIndex >= 0 &&
        parsedLegIndex < allLegs.length
            ? [allLegs[parsedLegIndex]]
            : allLegs
    const allDays: DailyWeatherCard[] = []
    const seenDates = new Set<string>()

    const legResults = await Promise.all(
        legs.map(async (leg) => {
            const startRaw = leg.start_date || trip.start_date
            const endRaw = leg.end_date || trip.end_date || startRaw
            if (!startRaw || !endRaw) return []

            const startYmd = startRaw.split('T')[0]
            const endYmd = endRaw.split('T')[0]
            if (startYmd > endYmd) return []

            const dates = listDatesInclusive(startYmd, endYmd, 16)
            const legName = leg.name?.trim() || trip.name

            // Reuse existing lodging coordinates if available, else geocode leg destination
            const lodgingWithCoords = (leg.lodging || []).find(
                (l) => typeof l.lat === 'number' && typeof l.lng === 'number'
            )
            const coords = lodgingWithCoords
                ? {
                      lat: lodgingWithCoords.lat!,
                      lng: lodgingWithCoords.lng!,
                      label: legName,
                  }
                : await geocodeLocation(legName)

            if (!coords) return []
            return fetchLegWeather(legName, coords, dates, todayEt)
        })
    )

    for (const cards of legResults) {
        for (const card of cards) {
            const key = `${card.date}::${card.legName}`
            if (!seenDates.has(key)) {
                seenDates.add(key)
                allDays.push(card)
            }
        }
    }

    allDays.sort((a, b) => a.date.localeCompare(b.date))

    return NextResponse.json({
        days: allDays,
        hasForecast: allDays.some((d) => d.source === 'forecast'),
        hasHistorical: allDays.some((d) => d.source === 'historical'),
    })
}
