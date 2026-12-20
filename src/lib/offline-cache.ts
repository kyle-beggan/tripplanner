'use client'

export interface CachedLodging {
    id: string
    name: string
    address?: string
    booked?: boolean
    estimated_cost_per_person?: number
    lat?: number
    lng?: number
}

export interface CachedActivity {
    time: string
    description: string
    location_name?: string
    estimated_cost?: number
}

export interface CachedLeg {
    name: string
    start_date?: string | null
    end_date?: string | null
    lodging?: CachedLodging[]
    schedule?: Array<{
        date: string
        activities: CachedActivity[]
    }>
}

export interface CachedTripSnapshot {
    id: string
    name: string
    description?: string | null
    start_date?: string | null
    end_date?: string | null
    owner_name?: string | null
    legs: CachedLeg[]
    cachedAt: string
}

const STORAGE_KEY = 'lfg_offline_trips_v1'
const MAX_CACHED_TRIPS = 20

function readAll(): Record<string, CachedTripSnapshot> {
    if (typeof window === 'undefined') return {}
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY)
        if (!raw) return {}
        const parsed = JSON.parse(raw)
        return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
        return {}
    }
}

function writeAll(map: Record<string, CachedTripSnapshot>) {
    if (typeof window === 'undefined') return
    try {
        const entries = Object.values(map)
            .sort((a, b) => b.cachedAt.localeCompare(a.cachedAt))
            .slice(0, MAX_CACHED_TRIPS)
        const trimmed: Record<string, CachedTripSnapshot> = {}
        for (const item of entries) {
            trimmed[item.id] = item
        }
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed))
    } catch {
        // Ignore quota / private mode storage errors
    }
}

export function saveOfflineTrip(snapshot: Omit<CachedTripSnapshot, 'cachedAt'>) {
    const all = readAll()
    all[snapshot.id] = {
        ...snapshot,
        cachedAt: new Date().toISOString(),
    }
    writeAll(all)
}

export function getOfflineTrips(): CachedTripSnapshot[] {
    return Object.values(readAll()).sort((a, b) => {
        const aDate = a.start_date || '9999-12-31'
        const bDate = b.start_date || '9999-12-31'
        return aDate.localeCompare(bDate)
    })
}

export function getOfflineTrip(id: string): CachedTripSnapshot | null {
    return readAll()[id] || null
}
