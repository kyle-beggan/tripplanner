'use server'

import { createClient } from '@/utils/supabase/server'
// @ts-ignore - amadeus types are not perfect
import Amadeus from 'amadeus'

export type FlightEstimateResponse =
    | { success: true; currency: string; total: string; airline: string; origin: string; destination: string; deepLink: string }
    | { success: false; message: string; code?: string; debugError?: any; origin?: string; destination?: string; deepLink?: string }

// Module-level Amadeus singleton so OAuth2 bearer tokens are reused across calls
let amadeusSingleton: any = null

function getAmadeusClient() {
    if (!amadeusSingleton) {
        amadeusSingleton = new Amadeus({
            clientId: process.env.AMADEUS_CLIENT_ID,
            clientSecret: process.env.AMADEUS_CLIENT_SECRET
        })
    }
    return amadeusSingleton
}

const iataCache = new Map<string, { code: string; expiresAt: number }>()
const flightOfferCache = new Map<string, { data: FlightEstimateResponse; expiresAt: number }>()
const IATA_TTL_MS = 24 * 60 * 60 * 1000
const FLIGHT_TTL_MS = 30 * 60 * 1000
const MAX_CACHE_ENTRIES = 200

function setBoundedCache<T>(map: Map<string, T>, key: string, value: T) {
    if (map.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = map.keys().next().value
        if (oldestKey !== undefined) map.delete(oldestKey)
    }
    map.set(key, value)
}

export async function getEstimateFlightPrice(tripId: string): Promise<FlightEstimateResponse> {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
        return { success: false, message: 'Unauthorized' }
    }

    let amadeus: any
    try {
        amadeus = getAmadeusClient()
    } catch (error) {
        console.error('Amadeus SDK Initialization Error:', error)
        return { success: false, message: 'Flight service unavailable' }
    }

    // Fetch user home airport and trip details in parallel
    const [{ data: profile }, { data: trip }] = await Promise.all([
        supabase
            .from('profiles')
            .select('home_airport')
            .eq('id', user.id)
            .single(),
        supabase
            .from('trips')
            .select('locations, end_date, destination_airport_code')
            .eq('id', tripId)
            .single()
    ])

    if (!profile?.home_airport) {
        return { success: false, message: 'No home airport set' }
    }

    if (!trip || !trip.locations || trip.locations.length === 0) {
        return { success: false, message: 'Trip has no locations' }
    }

    const firstLeg = trip.locations[0]

    // We need a destination airport code. 
    // If the location name looks like an airport code (3 chars, uppercase), use it.
    // Otherwise, we might need to search for it.
    // For MVP, let's assume if it's not 3 chars, we try to find a city/airport match.

    let destinationCode = trip.destination_airport_code || ''

    let locationSearchError = null

    if (!destinationCode) {
        // Simple heuristic: if the name is 3 letters and uppercase, assume it's an IATA code
        if (firstLeg.name && firstLeg.name.length === 3 && firstLeg.name === firstLeg.name.toUpperCase()) {
            destinationCode = firstLeg.name
        } else {
            // Search for the city/airport code using Amadeus (with 24h in-memory cache)
            const keyword = firstLeg.name.split(',')[0].trim()
            const cacheKey = keyword.toLowerCase()
            const cachedIata = iataCache.get(cacheKey)
            if (cachedIata && cachedIata.expiresAt > Date.now()) {
                destinationCode = cachedIata.code
            } else {
                try {
                    const response = await amadeus.referenceData.locations.get({
                        keyword,
                        subType: Amadeus.location.city
                    })

                    if (response.data && response.data.length > 0) {
                        destinationCode = response.data[0].iataCode
                        setBoundedCache(iataCache, cacheKey, {
                            code: destinationCode,
                            expiresAt: Date.now() + IATA_TTL_MS
                        })
                    }
                } catch (error: any) {
                    console.error('Error finding destination code:', error)

                    // Capture error for debug return
                    locationSearchError = {
                        message: error.message,
                        name: error.name,
                        code: error.code,
                        response: error.response ? {
                            status: error.response.statusCode,
                            body: error.response.body
                        } : 'No response'
                    }
                }
            }
        }
    }

    if (!destinationCode) {
        // Return specific error code to trigger UI input
        return {
            success: false,
            message: 'Could not determine destination airport',
            code: 'MISSING_DESTINATION',
            debugError: locationSearchError // Return captured error
        }
    }

    if (!firstLeg.start_date) {
        return { success: false, message: 'Trip has no start date' }
    }

    // Construct Google Flights Deep Link immediately (Availability doesn't depend on API success)
    const departureDate = firstLeg.start_date.split('T')[0]
    let googleFlightsUrl = `https://www.google.com/travel/flights?q=Flights%20to%20${destinationCode}%20from%20${profile.home_airport}%20on%20${departureDate}`

    if (trip.end_date) {
        const returnDate = trip.end_date.split('T')[0]
        googleFlightsUrl += `%20through%20${returnDate}`
    }

    const fallbackResult = {
        origin: profile.home_airport,
        destination: destinationCode,
        deepLink: googleFlightsUrl
    }

    // 3. Search Flight Offers (with 30m in-memory cache for identical routes/dates)
    const returnDateStr = trip.end_date ? trip.end_date.split('T')[0] : ''
    const offerCacheKey = `${profile.home_airport}|${destinationCode}|${departureDate}|${returnDateStr}`
    const cachedOffer = flightOfferCache.get(offerCacheKey)
    if (cachedOffer && cachedOffer.expiresAt > Date.now()) {
        return cachedOffer.data
    }

    try {
        const searchParams: Record<string, any> = {
            originLocationCode: profile.home_airport,
            destinationLocationCode: destinationCode,
            departureDate, // Ensure YYYY-MM-DD
            currencyCode: 'USD',
            adults: 1, // Changed to number
            max: 5 // Increased to 5, sometimes 1 is too restrictive for algorithms
        }

        // Add return date if trip has an end date
        if (returnDateStr) {
            searchParams.returnDate = returnDateStr
        }

        const response = await amadeus.shopping.flightOffersSearch.get(searchParams)

        if (response && response.data && Array.isArray(response.data) && response.data.length > 0) {
            const offer = response.data[0]
            const result: FlightEstimateResponse = {
                success: true,
                currency: offer.price.currency,
                total: offer.price.total,
                airline: offer.validatingAirlineCodes[0],
                ...fallbackResult
            }
            setBoundedCache(flightOfferCache, offerCacheKey, {
                data: result,
                expiresAt: Date.now() + FLIGHT_TTL_MS
            })
            return result
        } else {
            return {
                success: false,
                message: 'No flights found',
                ...fallbackResult
            }
        }

    } catch (error: any) {
        // Attempt to extract response body safely
        let responseBody = null
        try {
            if (error.response?.body) {
                responseBody = typeof error.response.body === 'string'
                    ? JSON.parse(error.response.body)
                    : error.response.body
            }
        } catch (e) {
            responseBody = error.response?.body
        }

        console.error('Amadeus API Error Details:', {
            message: error.message,
            code: error.code,
            response: responseBody || error.response,
            stack: error.stack
        })

        // Return debug info to client since user can't see server logs
        return {
            success: false,
            message: 'Could not fetch estimate',
            debugError: responseBody || { message: error.message },
            // Return the deep link so UI can still be helpful!
            ...fallbackResult
        }
    }
}

export async function updateTripDestination(tripId: string, destinationCode: string) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
        return { success: false, message: 'Unauthorized' }
    }

    // Check permissions in parallel
    const [{ data: trip }, { data: profile }] = await Promise.all([
        supabase
            .from('trips')
            .select('owner_id')
            .eq('id', tripId)
            .single(),
        supabase
            .from('profiles')
            .select('role')
            .eq('id', user.id)
            .single()
    ])

    const isOwner = trip?.owner_id === user.id
    const isAdmin = profile?.role === 'admin'

    if (!trip || (!isOwner && !isAdmin)) {
        return { success: false, message: 'Unauthorized' }
    }

    const { error } = await supabase
        .from('trips')
        .update({ destination_airport_code: destinationCode.toUpperCase() })
        .eq('id', tripId)

    if (error) {
        console.error('Error updating destination code:', error)
        return { success: false, message: 'Failed to update destination' }
    }

    // Revalidate paths that might display this
    return { success: true }
}
