import { NextResponse } from 'next/server'

const GOOGLE_PLACES_API_URL = 'https://places.googleapis.com/v1/places:searchText'

interface LatLng {
    lat: number
    lng: number
}

// Lightweight in-memory geocode cache for origin addresses / trip locations
const originGeocodeCache = new Map<string, { coords: LatLng; expiresAt: number }>()
const ORIGIN_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000

async function geocodeOrigin(address: string, apiKey: string): Promise<LatLng | null> {
    const key = address.trim().toLowerCase()
    if (!key || key === 'nearby') return null

    const cached = originGeocodeCache.get(key)
    if (cached && cached.expiresAt > Date.now()) {
        return cached.coords
    }

    try {
        const url = new URL('https://maps.googleapis.com/maps/api/geocode/json')
        url.searchParams.set('address', address.trim())
        url.searchParams.set('key', apiKey)

        const res = await fetch(url.toString(), { signal: AbortSignal.timeout(4000) })
        if (!res.ok) return null

        const data = await res.json()
        const loc = data.results?.[0]?.geometry?.location
        if (typeof loc?.lat === 'number' && typeof loc?.lng === 'number') {
            const coords = { lat: loc.lat, lng: loc.lng }
            if (originGeocodeCache.size >= 300) {
                const oldest = originGeocodeCache.keys().next().value
                if (oldest !== undefined) originGeocodeCache.delete(oldest)
            }
            originGeocodeCache.set(key, { coords, expiresAt: Date.now() + ORIGIN_CACHE_TTL_MS })
            return coords
        }
    } catch {
        // Best-effort origin resolution
    }
    return null
}

function haversineMiles(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 3958.7613
    const dLat = ((lat2 - lat1) * Math.PI) / 180
    const dLng = ((lng2 - lng1) * Math.PI) / 180
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos((lat1 * Math.PI) / 180) *
            Math.cos((lat2 * Math.PI) / 180) *
            Math.sin(dLng / 2) *
            Math.sin(dLng / 2)
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function enrichPlaces(
    places: any[],
    origin: LatLng | null,
    deliveryOnly: boolean
): any[] {
    let list = Array.isArray(places) ? places : []

    if (deliveryOnly) {
        // Exclude spots explicitly marked by Google as not offering delivery, and bubble confirmed delivery spots first
        list = list
            .filter((p) => p?.delivery !== false)
            .sort((a, b) => Number(b?.delivery === true) - Number(a?.delivery === true))
    }

    if (!origin) return list

    return list.map((p) => {
        const lat = p?.location?.latitude
        const lng = p?.location?.longitude
        if (typeof lat === 'number' && typeof lng === 'number') {
            const miles = haversineMiles(origin.lat, origin.lng, lat, lng)
            return {
                ...p,
                distanceMiles: Math.round(miles * 10) / 10,
            }
        }
        return p
    })
}

export async function POST(request: Request) {
    const apiKey = process.env.GOOGLE_MAPS_API_KEY

    if (!apiKey) {
        return NextResponse.json(
            { error: 'Server configuration error: Missing API Key' },
            { status: 500 }
        )
    }

    try {
        const body = await request.json()
        const rawQuery = String(body.query || body.textQuery || '').trim()
        const location = typeof body.location === 'string' ? body.location.trim() : ''
        const deliveryOnly = Boolean(body.deliveryOnly)
        const originAddress = typeof body.originAddress === 'string' ? body.originAddress.trim() : ''
        const rawOriginCoords = body.originCoords as { lat?: number; lng?: number } | undefined

        if (!rawQuery) {
            return NextResponse.json(
                { error: 'Missing query parameter' },
                { status: 400 }
            )
        }

        const queryWithDelivery =
            deliveryOnly && !/\bdelivery\b/i.test(rawQuery)
                ? `${rawQuery} delivery`
                : rawQuery

        // Construct the text query
        // e.g., "Chinese Restaurants delivery near Emerald Isle, NC"
        const textQuery = location ? `${queryWithDelivery} near ${location}` : queryWithDelivery

        // Resolve distance origin in parallel with the Places query
        let originLabel: string | null = null
        const originPromise: Promise<LatLng | null> = (async () => {
            if (
                rawOriginCoords &&
                typeof rawOriginCoords.lat === 'number' &&
                typeof rawOriginCoords.lng === 'number' &&
                Number.isFinite(rawOriginCoords.lat) &&
                Number.isFinite(rawOriginCoords.lng)
            ) {
                originLabel = 'your lodging'
                return { lat: rawOriginCoords.lat, lng: rawOriginCoords.lng }
            }
            if (originAddress) {
                const coords = await geocodeOrigin(originAddress, apiKey)
                if (coords) {
                    originLabel = 'your lodging'
                    return coords
                }
            }
            if (location && location.toLowerCase() !== 'nearby') {
                const coords = await geocodeOrigin(location, apiKey)
                if (coords) {
                    originLabel = location
                    return coords
                }
            }
            return null
        })()

        const [response, originCoords] = await Promise.all([
            fetch(GOOGLE_PLACES_API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Goog-Api-Key': apiKey,
                    'X-Goog-FieldMask':
                        'places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.googleMapsUri,places.photos,places.priceLevel,places.websiteUri,places.delivery,places.takeout,nextPageToken',
                },
                body: JSON.stringify({
                    textQuery,
                    maxResultCount: 10,
                    pageToken: body.pageToken,
                }),
            }),
            originPromise,
        ])

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}))
            console.warn('Google Places API (New) failed/denied. Trying legacy Places API...', errorData)

            try {
                const legacyUrl = new URL('https://maps.googleapis.com/maps/api/place/textsearch/json')
                legacyUrl.searchParams.set('query', textQuery)
                legacyUrl.searchParams.set('key', apiKey)
                if (body.pageToken) {
                    legacyUrl.searchParams.set('pagetoken', body.pageToken)
                }

                const legacyResponse = await fetch(legacyUrl.toString())

                if (!legacyResponse.ok) {
                    const legacyErrorData = await legacyResponse.json().catch(() => ({}))
                    console.error('Legacy Google Places API Error:', legacyErrorData)
                    return NextResponse.json(
                        {
                            error:
                                legacyErrorData.error_message ||
                                legacyErrorData.error?.message ||
                                'Failed to fetch places (Legacy API Error)',
                            details: legacyErrorData,
                        },
                        { status: legacyResponse.status }
                    )
                }

                const legacyData = await legacyResponse.json()

                if (legacyData.status !== 'OK' && legacyData.status !== 'ZERO_RESULTS') {
                    console.error('Legacy Google Places API Status Error:', legacyData)
                    return NextResponse.json(
                        {
                            error:
                                legacyData.error_message ||
                                `Google Places API status error: ${legacyData.status}`,
                            details: legacyData,
                        },
                        { status: 400 }
                    )
                }

                const places = (legacyData.results || []).map((p: any) => {
                    let priceLevelString: string | undefined = undefined
                    if (typeof p.price_level === 'number') {
                        const priceMap = [
                            'PRICE_LEVEL_FREE',
                            'PRICE_LEVEL_INEXPENSIVE',
                            'PRICE_LEVEL_MODERATE',
                            'PRICE_LEVEL_EXPENSIVE',
                            'PRICE_LEVEL_VERY_EXPENSIVE',
                        ]
                        priceLevelString = priceMap[p.price_level] || undefined
                    }

                    return {
                        id: p.place_id,
                        displayName: { text: p.name },
                        formattedAddress: p.formatted_address,
                        location: p.geometry?.location
                            ? {
                                  latitude: p.geometry.location.lat,
                                  longitude: p.geometry.location.lng,
                              }
                            : undefined,
                        rating: p.rating,
                        userRatingCount: p.user_ratings_total,
                        googleMapsUri: `https://www.google.com/maps/place/?q=place_id:${p.place_id}`,
                        priceLevel: priceLevelString,
                    }
                })

                return NextResponse.json({
                    places: enrichPlaces(places, originCoords, deliveryOnly),
                    nextPageToken: legacyData.next_page_token || null,
                    originLabel,
                })
            } catch (fallbackError) {
                console.error('Error during legacy Places API fallback:', fallbackError)
                return NextResponse.json(
                    { error: 'Failed to fetch places', details: errorData },
                    { status: response.status }
                )
            }
        }

        const data = await response.json()
        return NextResponse.json({
            ...data,
            places: enrichPlaces(data.places || [], originCoords, deliveryOnly),
            originLabel,
        })
    } catch (error) {
        console.error('API Route Error:', error)
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
    }
}
