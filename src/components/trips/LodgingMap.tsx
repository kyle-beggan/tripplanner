'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { MapPin, Loader2, ExternalLink, RotateCcw, AlertCircle } from 'lucide-react'
import { loadGoogleMapsApi, subscribeGoogleMapsAuthFailure } from '@/lib/google-maps'

export interface MapLodging {
    id: string
    name: string
    address: string
    type: 'hotel' | 'airbnb' | 'other' | 'custom'
    price_level?: number
    total_cost?: number
    estimated_cost_per_person?: number
    rating?: number
    user_rating_count?: number
    google_maps_uri?: string
    website_uri?: string
    booked: boolean
    host_name?: string
    total_bedrooms?: number
    available_bedrooms?: number
    lat?: number
    lng?: number
}

interface LatLng {
    lat: number
    lng: number
}

interface LodgingMapProps {
    lodging: MapLodging[]
    locationName: string
    apiKey?: string
}

function getSafeExternalUrl(raw?: string | null): string | null {
    if (!raw) return null
    try {
        const parsed = new URL(raw)
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            return parsed.toString()
        }
        return null
    } catch {
        return null
    }
}

function buildMarkerSvgDataUrl(label: string, booked: boolean, selected: boolean): string {
    const fill = booked ? '#16a34a' : '#4f46e5'
    const stroke = selected ? '#111827' : '#ffffff'
    const strokeWidth = selected ? '2.5' : '2'
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="44" viewBox="0 0 36 44">
  <path d="M18 2C9.716 2 3 8.716 3 17c0 10.5 15 24.5 15 24.5S33 27.5 33 17C33 8.716 26.284 2 18 2z" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"/>
  <circle cx="18" cy="16.5" r="10" fill="rgba(255,255,255,0.18)"/>
  <text x="18" y="20.5" text-anchor="middle" font-family="Inter, -apple-system, BlinkMacSystemFont, sans-serif" font-size="12" font-weight="700" fill="#ffffff">${label}</text>
</svg>`
    return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`
}

function buildInfoWindowContent(item: MapLodging): HTMLElement {
    const container = document.createElement('div')
    container.style.cssText = 'max-width: 260px; font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif; color: #111827; padding: 2px 2px 4px;'

    const header = document.createElement('div')
    header.style.cssText = 'display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 4px;'

    const title = document.createElement('div')
    title.textContent = item.name
    title.style.cssText = 'font-weight: 700; font-size: 14px; line-height: 1.3; color: #111827;'
    header.appendChild(title)

    if (item.booked) {
        const badge = document.createElement('span')
        badge.textContent = 'Booked'
        badge.style.cssText = 'font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; background: #dcfce7; color: #15803d; padding: 2px 6px; border-radius: 9999px;'
        header.appendChild(badge)
    }
    container.appendChild(header)

    if (item.address) {
        const addr = document.createElement('div')
        addr.textContent = item.address
        addr.style.cssText = 'font-size: 12px; color: #4b5563; line-height: 1.4; margin-bottom: 6px;'
        container.appendChild(addr)
    }

    const metaParts: string[] = []
    if (item.rating) {
        metaParts.push(`★ ${item.rating}${item.user_rating_count ? ` (${item.user_rating_count})` : ''}`)
    }
    if (item.total_cost) {
        metaParts.push(`$${item.total_cost.toLocaleString()} total`)
    }
    if (item.estimated_cost_per_person) {
        metaParts.push(`$${item.estimated_cost_per_person}/person`)
    }
    if (item.total_bedrooms !== undefined && item.available_bedrooms !== undefined) {
        metaParts.push(`${item.available_bedrooms}/${item.total_bedrooms} rooms left`)
    }

    if (metaParts.length > 0) {
        const meta = document.createElement('div')
        meta.textContent = metaParts.join(' · ')
        meta.style.cssText = 'font-size: 11px; font-weight: 600; color: #374151; margin-bottom: 8px;'
        container.appendChild(meta)
    }

    const linksRow = document.createElement('div')
    linksRow.style.cssText = 'display: flex; align-items: center; gap: 10px; padding-top: 6px; border-top: 1px solid #f3f4f6;'

    const mapsUrl =
        getSafeExternalUrl(item.google_maps_uri) ||
        `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(item.address || item.name)}`

    const mapsLink = document.createElement('a')
    mapsLink.href = mapsUrl
    mapsLink.target = '_blank'
    mapsLink.rel = 'noopener noreferrer'
    mapsLink.textContent = 'Open in Google Maps'
    mapsLink.style.cssText = 'font-size: 12px; font-weight: 600; color: #4f46e5; text-decoration: none;'
    linksRow.appendChild(mapsLink)

    const safeWebsite = getSafeExternalUrl(item.website_uri)
    if (safeWebsite) {
        const siteLink = document.createElement('a')
        siteLink.href = safeWebsite
        siteLink.target = '_blank'
        siteLink.rel = 'noopener noreferrer'
        siteLink.textContent = 'Website'
        siteLink.style.cssText = 'font-size: 12px; font-weight: 600; color: #4b5563; text-decoration: none;'
        linksRow.appendChild(siteLink)
    }

    container.appendChild(linksRow)
    return container
}

function getCacheKey(item: MapLodging, locationName: string): string {
    return `${item.id}|${item.name}|${item.address || ''}|${locationName}`
}

// Module-level geocode cache so switching between Schedule and Lodging tabs doesn't re-geocode
const MAX_CLIENT_GEOCODE_CACHE = 300
const clientGeocodeCache = new Map<string, LatLng | null>()

function setClientGeocodeCache(key: string, value: LatLng | null) {
    if (clientGeocodeCache.size >= MAX_CLIENT_GEOCODE_CACHE) {
        const oldestKey = clientGeocodeCache.keys().next().value
        if (oldestKey !== undefined) clientGeocodeCache.delete(oldestKey)
    }
    clientGeocodeCache.set(key, value)
}

export default function LodgingMap({ lodging, locationName, apiKey }: LodgingMapProps) {
    const mapContainerRef = useRef<HTMLDivElement | null>(null)
    const mapInstanceRef = useRef<any>(null)
    const infoWindowRef = useRef<any>(null)
    const markersRef = useRef<Map<string, any>>(new Map())
    const markerMetaRef = useRef<Map<string, { item: MapLodging; pinNumber: number }>>(new Map())
    const prevSelectedIdRef = useRef<string | null>(null)

    const [coordsById, setCoordsById] = useState<Record<string, LatLng | null>>({})
    const [isGeocoding, setIsGeocoding] = useState(false)
    const [mapsReady, setMapsReady] = useState(false)
    const [mapError, setMapError] = useState<string | null>(null)
    const [selectedId, setSelectedId] = useState<string | null>(null)

    const lodgingSignature = useMemo(
        () =>
            lodging
                .map((l) => `${l.id}:${l.name}:${l.address || ''}:${l.lat ?? ''}:${l.lng ?? ''}:${l.booked ? '1' : '0'}`)
                .join('|'),
        [lodging]
    )

    // Load Google Maps JavaScript API
    useEffect(() => {
        if (!apiKey) {
            setMapError('Google Maps API key is not configured.')
            return
        }

        let cancelled = false
        setMapError(null)

        const unsubscribeAuth = subscribeGoogleMapsAuthFailure(() => {
            if (!cancelled) {
                setMapError('Google Maps failed to authenticate. Make sure the Maps JavaScript API is enabled and billing is active on your Google Cloud project.')
            }
        })

        loadGoogleMapsApi(apiKey)
            .then(() => {
                if (!cancelled) {
                    setMapsReady(true)
                }
            })
            .catch((err) => {
                if (!cancelled) {
                    setMapError(err instanceof Error ? err.message : 'Failed to load Google Maps.')
                }
            })

        return () => {
            cancelled = true
            unsubscribeAuth()
        }
    }, [apiKey])

    // Resolve coordinates for any lodging options that do not yet have lat/lng saved
    useEffect(() => {
        if (!lodging || lodging.length === 0) {
            setCoordsById({})
            return
        }

        let cancelled = false
        const initial: Record<string, LatLng | null> = {}
        const toGeocode: Array<{
            id: string
            name: string
            address?: string
            locationContext?: string
            type?: string
            googleMapsUri?: string
            cacheKey: string
        }> = []

        for (const item of lodging) {
            if (typeof item.lat === 'number' && typeof item.lng === 'number' && Number.isFinite(item.lat) && Number.isFinite(item.lng)) {
                initial[item.id] = { lat: item.lat, lng: item.lng }
                continue
            }

            const cacheKey = getCacheKey(item, locationName)
            if (clientGeocodeCache.has(cacheKey)) {
                initial[item.id] = clientGeocodeCache.get(cacheKey) ?? null
                continue
            }

            if (item.address?.trim() || item.type === 'hotel' || item.google_maps_uri) {
                toGeocode.push({
                    id: item.id,
                    name: item.name,
                    address: item.address,
                    locationContext: locationName,
                    type: item.type,
                    googleMapsUri: item.google_maps_uri,
                    cacheKey,
                })
            } else {
                initial[item.id] = null
            }
        }

        setCoordsById(initial)

        if (toGeocode.length === 0) {
            setIsGeocoding(false)
            return
        }

        const controller = new AbortController()
        setIsGeocoding(true)
        fetch('/api/geocode', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
                items: toGeocode.map(({ cacheKey: _cacheKey, ...rest }) => rest),
            }),
        })
            .then(async (res) => {
                if (!res.ok) {
                    throw new Error('Failed to geocode lodging addresses')
                }
                return res.json()
            })
            .then((data) => {
                if (cancelled) return
                const results: Record<string, LatLng | null> = data?.results || {}
                const merged: Record<string, LatLng | null> = { ...initial }
                for (const item of toGeocode) {
                    const coord = results[item.id] ?? null
                    setClientGeocodeCache(item.cacheKey, coord)
                    merged[item.id] = coord
                }
                setCoordsById(merged)
            })
            .catch((err) => {
                if ((err as Error)?.name !== 'AbortError') {
                    console.error('LodgingMap geocode error:', err)
                }
            })
            .finally(() => {
                if (!cancelled) {
                    setIsGeocoding(false)
                }
            })

        return () => {
            cancelled = true
            controller.abort()
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [lodgingSignature, locationName])

    const mappedLodging = useMemo(
        () =>
            lodging
                .map((item, idx) => ({
                    item,
                    pinNumber: idx + 1,
                    coords: coordsById[item.id] ?? null,
                }))
                .filter((entry): entry is { item: MapLodging; pinNumber: number; coords: LatLng } => entry.coords !== null),
        [lodging, coordsById]
    )

    const unmappedLodging = useMemo(
        () => lodging.filter((item) => !coordsById[item.id]),
        [lodging, coordsById]
    )

    const fitAllMarkers = () => {
        const gmaps = window.google?.maps
        const map = mapInstanceRef.current
        if (!gmaps || !map || mappedLodging.length === 0) return

        if (mappedLodging.length === 1) {
            map.setCenter(mappedLodging[0].coords)
            map.setZoom(15)
            return
        }

        const bounds = new gmaps.LatLngBounds()
        mappedLodging.forEach((entry) => bounds.extend(entry.coords))
        map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 })

        // Cap zoom in case multiple lodging entries share the exact same coordinates
        gmaps.event.addListenerOnce(map, 'idle', () => {
            if (map.getZoom() > 16) {
                map.setZoom(16)
            }
        })
    }

    // Initialize map and render markers whenever Google Maps is ready and mapped lodging changes
    useEffect(() => {
        if (!mapsReady || mapError || !mapContainerRef.current || mappedLodging.length === 0) {
            if (mappedLodging.length === 0) {
                markersRef.current.forEach((marker) => marker.setMap(null))
                markersRef.current.clear()
                infoWindowRef.current?.close()
                mapInstanceRef.current = null
            }
            return
        }

        const gmaps = window.google?.maps
        if (!gmaps) return

        if (!mapInstanceRef.current || mapInstanceRef.current.getDiv?.() !== mapContainerRef.current) {
            mapInstanceRef.current = new gmaps.Map(mapContainerRef.current, {
                center: mappedLodging[0].coords,
                zoom: 14,
                mapTypeControl: false,
                streetViewControl: false,
                fullscreenControl: true,
                gestureHandling: 'cooperative',
            })
        }

        if (!infoWindowRef.current) {
            infoWindowRef.current = new gmaps.InfoWindow()
        }

        const map = mapInstanceRef.current
        const infoWindow = infoWindowRef.current

        // Clear existing markers
        markersRef.current.forEach((marker) => marker.setMap(null))
        markersRef.current.clear()
        markerMetaRef.current.clear()

        mappedLodging.forEach(({ item, pinNumber, coords }) => {
            const isSelected = selectedId === item.id
            const marker = new gmaps.Marker({
                position: coords,
                map,
                title: item.name,
                zIndex: isSelected ? 200 : item.booked ? 100 : 50,
                icon: {
                    url: buildMarkerSvgDataUrl(String(pinNumber), item.booked, isSelected),
                    scaledSize: new gmaps.Size(isSelected ? 40 : 34, isSelected ? 48 : 42),
                    anchor: new gmaps.Point(isSelected ? 20 : 17, isSelected ? 48 : 42),
                },
            })

            marker.addListener('click', () => {
                setSelectedId(item.id)
                infoWindow.setContent(buildInfoWindowContent(item))
                infoWindow.open({ anchor: marker, map })
            })

            markersRef.current.set(item.id, marker)
            markerMetaRef.current.set(item.id, { item, pinNumber })
        })

        prevSelectedIdRef.current = selectedId
        fitAllMarkers()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mapsReady, mapError, mappedLodging])

    // Update only the previously selected and newly selected marker icons when selectedId changes
    useEffect(() => {
        const gmaps = window.google?.maps
        const prevId = prevSelectedIdRef.current
        prevSelectedIdRef.current = selectedId
        if (!gmaps || prevId === selectedId) return

        const updateMarkerIcon = (id: string | null, isSelected: boolean) => {
            if (!id) return
            const marker = markersRef.current.get(id)
            const meta = markerMetaRef.current.get(id)
            if (!marker || !meta) return
            marker.setZIndex(isSelected ? 200 : meta.item.booked ? 100 : 50)
            marker.setIcon({
                url: buildMarkerSvgDataUrl(String(meta.pinNumber), meta.item.booked, isSelected),
                scaledSize: new gmaps.Size(isSelected ? 40 : 34, isSelected ? 48 : 42),
                anchor: new gmaps.Point(isSelected ? 20 : 17, isSelected ? 48 : 42),
            })
        }

        updateMarkerIcon(prevId, false)
        updateMarkerIcon(selectedId, true)
    }, [selectedId])

    // Clean up markers and info window on unmount
    useEffect(() => {
        const markers = markersRef.current
        return () => {
            markers.forEach((marker) => marker.setMap(null))
            markers.clear()
            if (infoWindowRef.current) {
                infoWindowRef.current.close()
                infoWindowRef.current = null
            }
            mapInstanceRef.current = null
        }
    }, [])

    const handleFocusLodging = (entry: { item: MapLodging; coords: LatLng }) => {
        const map = mapInstanceRef.current
        const infoWindow = infoWindowRef.current
        const marker = markersRef.current.get(entry.item.id)
        if (!map || !marker) return

        setSelectedId(entry.item.id)
        map.panTo(entry.coords)
        if (map.getZoom() < 15) {
            map.setZoom(15)
        }
        if (infoWindow) {
            infoWindow.setContent(buildInfoWindowContent(entry.item))
            infoWindow.open({ anchor: marker, map })
        }
    }

    if (!lodging || lodging.length === 0) {
        return null
    }

    return (
        <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-gray-100 bg-gray-50/60">
                <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-indigo-600" />
                    <h4 className="text-sm font-bold text-gray-900">Lodging Map</h4>
                    {!isGeocoding && (
                        <span className="text-[11px] font-medium text-gray-500 bg-white border border-gray-200 px-2 py-0.5 rounded-full">
                            {mappedLodging.length} of {lodging.length} plotted
                        </span>
                    )}
                </div>

                <div className="flex items-center gap-3 text-[11px] font-medium text-gray-600">
                    <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-green-600" />
                        Booked
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-indigo-600" />
                        Option
                    </span>
                    {mappedLodging.length > 1 && mapsReady && !mapError && (
                        <button
                            type="button"
                            onClick={() => {
                                setSelectedId(null)
                                infoWindowRef.current?.close()
                                fitAllMarkers()
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-md transition-colors"
                        >
                            <RotateCcw className="w-3 h-3" />
                            Fit All
                        </button>
                    )}
                </div>
            </div>

            {/* Map Body */}
            {mapError ? (
                <div className="p-6 text-center space-y-3 bg-gray-50/40">
                    <div className="inline-flex p-2.5 rounded-full bg-amber-50 text-amber-600">
                        <AlertCircle className="w-5 h-5" />
                    </div>
                    <p className="text-sm font-semibold text-gray-900">Unable to load Google Map</p>
                    <p className="text-xs text-gray-600 max-w-md mx-auto">{mapError}</p>
                    <div className="flex flex-wrap justify-center gap-2 pt-1">
                        {lodging
                            .filter((item) => item.address || item.google_maps_uri)
                            .map((item) => (
                                <a
                                    key={item.id}
                                    href={
                                        getSafeExternalUrl(item.google_maps_uri) ||
                                        `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(item.address || item.name)}`
                                    }
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 bg-white border border-gray-200 hover:border-indigo-300 px-2.5 py-1.5 rounded-lg transition-colors"
                                >
                                    <MapPin className="w-3 h-3" />
                                    {item.name}
                                    <ExternalLink className="w-3 h-3 opacity-60" />
                                </a>
                            ))}
                    </div>
                </div>
            ) : !isGeocoding && mappedLodging.length === 0 ? (
                <div className="p-8 text-center text-gray-500 bg-gray-50/40 space-y-2">
                    <MapPin className="w-6 h-6 text-gray-300 mx-auto" />
                    <p className="text-sm font-medium text-gray-700">No lodging locations could be plotted yet.</p>
                    <p className="text-xs text-gray-500">
                        Add an address to your lodging options to see them pinned on the map.
                    </p>
                </div>
            ) : (
                <div className="relative">
                    <div
                        ref={mapContainerRef}
                        className="w-full h-[340px] sm:h-[420px] bg-gray-100"
                        role="region"
                        aria-label={`Google Map of lodging options in ${locationName}`}
                    />
                    {(isGeocoding || !mapsReady) && (
                        <div className="absolute inset-0 bg-white/75 backdrop-blur-[1px] flex flex-col items-center justify-center gap-2 text-gray-600">
                            <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
                            <span className="text-xs font-medium">
                                {isGeocoding ? 'Locating lodging options...' : 'Loading Google Map...'}
                            </span>
                        </div>
                    )}
                </div>
            )}

            {/* Quick-jump Lodging Pins & Unmapped Notice */}
            {!mapError && (mappedLodging.length > 0 || (!isGeocoding && unmappedLodging.length > 0)) && (
                <div className="px-4 py-3 border-t border-gray-100 bg-white space-y-2.5">
                    {mappedLodging.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                            {mappedLodging.map((entry) => {
                                const isSelected = selectedId === entry.item.id
                                return (
                                    <button
                                        key={entry.item.id}
                                        type="button"
                                        onClick={() => handleFocusLodging(entry)}
                                        className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border transition-all ${
                                            isSelected
                                                ? entry.item.booked
                                                    ? 'bg-green-50 border-green-400 text-green-900 ring-1 ring-green-400'
                                                    : 'bg-indigo-50 border-indigo-400 text-indigo-900 ring-1 ring-indigo-400'
                                                : 'bg-gray-50 border-gray-200 text-gray-700 hover:bg-gray-100 hover:border-gray-300'
                                        }`}
                                    >
                                        <span
                                            className={`inline-flex items-center justify-center w-4 h-4 rounded-full text-[10px] font-bold text-white ${
                                                entry.item.booked ? 'bg-green-600' : 'bg-indigo-600'
                                            }`}
                                        >
                                            {entry.pinNumber}
                                        </span>
                                        <span className="max-w-[180px] truncate">{entry.item.name}</span>
                                    </button>
                                )
                            })}
                        </div>
                    )}

                    {!isGeocoding && unmappedLodging.length > 0 && (
                        <p className="text-[11px] text-gray-500">
                            Not shown on map (missing or unrecognized address):{' '}
                            <span className="font-medium text-gray-700">
                                {unmappedLodging.map((l) => l.name).join(', ')}
                            </span>
                        </p>
                    )}
                </div>
            )}
        </div>
    )
}
