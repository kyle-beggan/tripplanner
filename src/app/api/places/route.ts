import { NextResponse } from 'next/server'

const GOOGLE_PLACES_API_URL = 'https://places.googleapis.com/v1/places:searchText'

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
        const query = body.query || body.textQuery
        const location = body.location

        if (!query) {
            return NextResponse.json(
                { error: 'Missing query parameter' },
                { status: 400 }
            )
        }

        // Construct the text query
        // If a location is provided, append it to the query for better relevance
        // e.g., "Hiking near Austin, TX"
        const textQuery = location ? `${query} near ${location}` : query

        const response = await fetch(GOOGLE_PLACES_API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Goog-Api-Key': apiKey,
                // Request specific fields to manage billing/latency
                'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.googleMapsUri,places.photos,places.priceLevel,places.websiteUri,nextPageToken'
            },
            body: JSON.stringify({
                textQuery: textQuery,
                // Optional: Bias results to the provided location if we had lat/lng
                // For now, "near location" in textQuery is surprisingly effective
                maxResultCount: 10,
                pageToken: body.pageToken // Pass the page token if it exists
            })
        })

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}))
            console.warn('Google Places API (New) failed/denied. Trying legacy Places API...', errorData)

            try {
                // Call legacy Google Places Text Search API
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
                        { error: legacyErrorData.error_message || legacyErrorData.error?.message || 'Failed to fetch places (Legacy API Error)', details: legacyErrorData },
                        { status: legacyResponse.status }
                    )
                }

                const legacyData = await legacyResponse.json()

                if (legacyData.status !== 'OK' && legacyData.status !== 'ZERO_RESULTS') {
                    console.error('Legacy Google Places API Status Error:', legacyData)
                    return NextResponse.json(
                        { error: legacyData.error_message || `Google Places API status error: ${legacyData.status}`, details: legacyData },
                        { status: 400 }
                    )
                }

                // Map legacy results to v1 schema
                const places = (legacyData.results || []).map((p: any) => {
                    let priceLevelString: string | undefined = undefined
                    if (typeof p.price_level === 'number') {
                        const priceMap = [
                            'PRICE_LEVEL_FREE',
                            'PRICE_LEVEL_INEXPENSIVE',
                            'PRICE_LEVEL_MODERATE',
                            'PRICE_LEVEL_EXPENSIVE',
                            'PRICE_LEVEL_VERY_EXPENSIVE'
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
                        priceLevel: priceLevelString
                    }
                })

                return NextResponse.json({
                    places,
                    nextPageToken: legacyData.next_page_token || null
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
        return NextResponse.json(data)

    } catch (error) {
        console.error('API Route Error:', error)
        return NextResponse.json(
            { error: 'Internal Server Error' },
            { status: 500 }
        )
    }
}
