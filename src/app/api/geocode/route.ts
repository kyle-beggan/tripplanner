import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'

interface GeocodeItem {
    id: string
    name: string
    address?: string
    locationContext?: string
    type?: string
    googleMapsUri?: string
}

interface LatLng {
    lat: number
    lng: number
}

const MAX_BATCH_SIZE = 50
const UPSTREAM_TIMEOUT_MS = 5000
const GEOCODE_TTL_MS = 7 * 24 * 60 * 60 * 1000
const MAX_CACHE_SIZE = 500

// Module-level cache for resolved coordinates (non-null only, so transient failures aren't sticky)
const persistentGeocodeCache = new Map<string, { coords: LatLng; expiresAt: number }>()

function getPersistentCache(key: string): LatLng | null {
    const entry = persistentGeocodeCache.get(key)
    if (!entry) return null
    if (entry.expiresAt <= Date.now()) {
        persistentGeocodeCache.delete(key)
        return null
    }
    return entry.coords
}

function setPersistentCache(key: string, coords: LatLng) {
    if (persistentGeocodeCache.size >= MAX_CACHE_SIZE) {
        const oldestKey = persistentGeocodeCache.keys().next().value
        if (oldestKey !== undefined) persistentGeocodeCache.delete(oldestKey)
    }
    persistentGeocodeCache.set(key, { coords, expiresAt: Date.now() + GEOCODE_TTL_MS })
}

function extractCoordsFromUri(uri?: string | null): LatLng | null {
    if (!uri) return null
    // Matches Google Maps URLs containing @lat,lng or q=lat,lng
    const atMatch = uri.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/)
    if (atMatch) {
        const lat = Number(atMatch[1])
        const lng = Number(atMatch[2])
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
            return { lat, lng }
        }
    }
    return null
}

async function geocodeWithGoogleGeocodingApi(query: string, apiKey: string): Promise<LatLng | null> {
    try {
        const url = new URL('https://maps.googleapis.com/maps/api/geocode/json')
        url.searchParams.set('address', query)
        url.searchParams.set('key', apiKey)

        const res = await fetch(url.toString(), { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) })
        if (!res.ok) return null

        const data = await res.json()
        if (data.status === 'OK' && data.results?.[0]?.geometry?.location) {
            const { lat, lng } = data.results[0].geometry.location
            if (typeof lat === 'number' && typeof lng === 'number') {
                return { lat, lng }
            }
        }
        return null
    } catch {
        return null
    }
}

async function geocodeWithPlacesNewApi(query: string, apiKey: string): Promise<LatLng | null> {
    try {
        const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Goog-Api-Key': apiKey,
                'X-Goog-FieldMask': 'places.location',
            },
            body: JSON.stringify({
                textQuery: query,
                maxResultCount: 1,
            }),
            signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        })

        if (!res.ok) return null
        const data = await res.json()
        const loc = data.places?.[0]?.location
        if (typeof loc?.latitude === 'number' && typeof loc?.longitude === 'number') {
            return { lat: loc.latitude, lng: loc.longitude }
        }
        return null
    } catch {
        return null
    }
}

async function geocodeWithLegacyPlacesApi(query: string, apiKey: string): Promise<LatLng | null> {
    try {
        const url = new URL('https://maps.googleapis.com/maps/api/place/textsearch/json')
        url.searchParams.set('query', query)
        url.searchParams.set('key', apiKey)

        const res = await fetch(url.toString(), { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) })
        if (!res.ok) return null

        const data = await res.json()
        const loc = data.results?.[0]?.geometry?.location
        if (data.status === 'OK' && typeof loc?.lat === 'number' && typeof loc?.lng === 'number') {
            return { lat: loc.lat, lng: loc.lng }
        }
        return null
    } catch {
        return null
    }
}

async function resolveQuery(query: string, apiKey: string): Promise<LatLng | null> {
    const geocoded = await geocodeWithGoogleGeocodingApi(query, apiKey)
    if (geocoded) return geocoded

    const fromPlacesNew = await geocodeWithPlacesNewApi(query, apiKey)
    if (fromPlacesNew) return fromPlacesNew

    return geocodeWithLegacyPlacesApi(query, apiKey)
}

export async function POST(request: Request) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const runtimeEnv = process.env
    const apiKey = runtimeEnv['GOOGLE_MAPS_API_KEY'] || runtimeEnv['NEXT_PUBLIC_GOOGLE_MAPS_API_KEY']
    if (!apiKey) {
        return NextResponse.json(
            { error: 'Server configuration error: Missing Google Maps API Key' },
            { status: 500 }
        )
    }

    try {
        const body = await request.json()
        const items: GeocodeItem[] = Array.isArray(body?.items) ? body.items.slice(0, MAX_BATCH_SIZE) : []

        if (items.length === 0) {
            return NextResponse.json({ results: {} })
        }

        const queryCache = new Map<string, Promise<LatLng | null>>()
        const getCached = (query: string) => {
            const normalized = query.trim().toLowerCase()
            const cached = getPersistentCache(normalized)
            if (cached) {
                return Promise.resolve(cached)
            }
            if (!queryCache.has(normalized)) {
                queryCache.set(
                    normalized,
                    resolveQuery(query.trim(), apiKey).then((coords) => {
                        if (coords) {
                            setPersistentCache(normalized, coords)
                        }
                        return coords
                    })
                )
            }
            return queryCache.get(normalized)!
        }

        const entries = await Promise.all(
            items.map(async (item): Promise<[string, LatLng | null]> => {
                const fromUri = extractCoordsFromUri(item.googleMapsUri)
                if (fromUri) {
                    return [item.id, fromUri]
                }

                const cleanAddress = item.address?.trim() || ''
                const cleanName = item.name?.trim() || ''
                const cleanContext = item.locationContext?.trim() || ''

                let coords: LatLng | null = null

                if (cleanAddress) {
                    coords = await getCached(cleanAddress)
                    if (!coords && cleanContext && !cleanAddress.toLowerCase().includes(cleanContext.toLowerCase())) {
                        coords = await getCached(`${cleanAddress}, ${cleanContext}`)
                    }
                    if (!coords && cleanName) {
                        coords = await getCached(`${cleanName}, ${cleanAddress}`)
                    }
                } else if (item.type === 'hotel' && cleanName) {
                    const query = cleanContext ? `${cleanName}, ${cleanContext}` : cleanName
                    coords = await getCached(query)
                }

                return [item.id, coords]
            })
        )

        const results: Record<string, LatLng | null> = Object.fromEntries(entries)
        return NextResponse.json({ results })
    } catch (error) {
        console.error('Geocode API Error:', error)
        return NextResponse.json({ error: 'Failed to geocode lodging options' }, { status: 500 })
    }
}
