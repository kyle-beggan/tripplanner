'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
    X,
    Compass,
    Navigation,
    Footprints,
    EyeOff,
    LocateFixed,
    MapPin,
    Sparkles,
    Loader2,
    Home,
    Clock,
    Layers,
    Crosshair,
    AlertCircle,
    RefreshCw,
} from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import { createClient } from '@/utils/supabase/client'
import { loadGoogleMapsApi, subscribeGoogleMapsAuthFailure } from '@/lib/google-maps'
import { getDirectionsUrl } from '@/lib/mobile-utils'
import { isNativeApp, triggerHaptic } from '@/lib/native'
import { useModalViewportLock } from '@/hooks/useModalViewportLock'

export interface MarauderLandmark {
    id: string
    name: string
    address?: string
    locationContext?: string
    kind: 'lodging' | 'activity'
    time?: string
    lat?: number
    lng?: number
    googleMapsUri?: string
}

interface MemberLocation {
    trip_id: string
    user_id: string
    lat: number
    lng: number
    accuracy: number | null
    source: 'gps' | 'manual' | 'spot'
    status_note: string | null
    spot_name: string | null
    sharing_enabled: boolean
    updated_at: string
    user: {
        full_name: string
        first_name: string
        avatar_url: string | null
        username: string | null
    }
}

interface MaraudersMapModalProps {
    isOpen: boolean
    onClose: () => void
    tripId: string
    tripName: string
    destinationContext?: string
    currentUserId?: string
    landmarks: MarauderLandmark[]
    googleMapsApiKey?: string
}

const QUICK_STATUS_NOTES = [
    '🏖️ At the beach',
    '☕ Coffee run',
    '🍽️ Grabbing food',
    '🚗 On the way',
    '🏠 At the house',
    '🍻 Hanging out',
] as const

// Vintage parchment map styling inspired by the Marauder's Map
const PARCHMENT_MAP_STYLES = [
    { elementType: 'geometry', stylers: [{ color: '#f3e7c9' }] },
    { elementType: 'labels.text.fill', stylers: [{ color: '#4b3621' }] },
    { elementType: 'labels.text.stroke', stylers: [{ color: '#f9f1dc' }, { weight: 3 }] },
    { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#b79b6c' }] },
    { featureType: 'administrative.land_parcel', elementType: 'labels.text.fill', stylers: [{ color: '#7c6244' }] },
    { featureType: 'landscape.natural', elementType: 'geometry', stylers: [{ color: '#ebdcba' }] },
    { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#e5d4ae' }] },
    { featureType: 'poi', elementType: 'labels.text.fill', stylers: [{ color: '#6b4f33' }] },
    { featureType: 'poi.park', elementType: 'geometry.fill', stylers: [{ color: '#d6dec0' }] },
    { featureType: 'poi.park', elementType: 'labels.text.fill', stylers: [{ color: '#4c5e3a' }] },
    { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#fbf4e2' }] },
    { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#cfb88c' }] },
    { featureType: 'road.arterial', elementType: 'geometry', stylers: [{ color: '#f7ecd1' }] },
    { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#e5c68a' }] },
    { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#b99352' }] },
    { featureType: 'transit.line', elementType: 'geometry', stylers: [{ color: '#cbb389' }] },
    { featureType: 'water', elementType: 'geometry.fill', stylers: [{ color: '#b7cdd0' }] },
    { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#4e6c70' }] },
]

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

function formatDistanceLabel(miles: number): string {
    if (miles < 0.15) {
        const feet = Math.max(10, Math.round((miles * 5280) / 10) * 10)
        return `${feet} ft away`
    }
    return `${miles.toFixed(1)} mi away`
}

function getFreshnessColor(updatedAt: string): { ring: string; dot: string; label: string } {
    const ageMs = Date.now() - new Date(updatedAt).getTime()
    if (ageMs < 15 * 60 * 1000) {
        return { ring: '#16a34a', dot: '#22c55e', label: 'Active' }
    }
    if (ageMs < 2 * 60 * 60 * 1000) {
        return { ring: '#d97706', dot: '#f59e0b', label: 'Recent' }
    }
    return { ring: '#6b7280', dot: '#9ca3af', label: 'Earlier' }
}

function escapeXml(str: string): string {
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;')
}

function buildAttendeeMarkerUrl(
    name: string,
    updatedAt: string,
    isMe: boolean,
    selected: boolean
): string {
    const parts = name.trim().split(/\s+/)
    const initials =
        parts.length >= 2
            ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
            : name.slice(0, 2).toUpperCase()
    const firstName = escapeXml((parts[0] || name).slice(0, 12))
    const freshness = getFreshnessColor(updatedAt)
    const fill = isMe ? '#4f46e5' : '#4b3621'
    const stroke = selected ? '#d97706' : '#f9f1dc'
    const strokeWidth = selected ? '3' : '2.2'

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="68" viewBox="0 0 96 68">
  <defs>
    <filter id="s" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#1f160c" flood-opacity="0.32"/>
    </filter>
  </defs>
  <g filter="url(#s)">
    <path d="M48 64 L40 46 L56 46 Z" fill="${fill}"/>
    <circle cx="48" cy="27" r="19" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"/>
    <circle cx="62" cy="14" r="5.5" fill="${freshness.dot}" stroke="#ffffff" stroke-width="1.8"/>
    <text x="48" y="32" text-anchor="middle" font-family="Georgia, serif" font-size="14" font-weight="700" fill="#fef9ec">${escapeXml(initials)}</text>
    <rect x="10" y="45" width="76" height="17" rx="8.5" fill="#fef9ec" stroke="${isMe ? '#4f46e5' : '#8b6b43'}" stroke-width="1.3"/>
    <text x="48" y="57" text-anchor="middle" font-family="Georgia, serif" font-size="10.5" font-weight="700" fill="#3a2714">${firstName}</text>
  </g>
</svg>`
    return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`
}

function buildLandmarkMarkerUrl(kind: 'lodging' | 'activity'): string {
    const fill = kind === 'lodging' ? '#047857' : '#4338ca'
    const glyph = kind === 'lodging' ? '⌂' : '★'
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="40" viewBox="0 0 32 40">
  <path d="M16 2C8.8 2 3 7.8 3 15c0 9.4 13 22 13 22s13-12.6 13-22C29 7.8 23.2 2 16 2z" fill="${fill}" stroke="#fef9ec" stroke-width="2"/>
  <text x="16" y="19.5" text-anchor="middle" font-family="-apple-system, sans-serif" font-size="13" font-weight="700" fill="#ffffff">${glyph}</text>
</svg>`
    return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`
}

export default function MaraudersMapModal({
    isOpen,
    onClose,
    tripId,
    tripName,
    destinationContext,
    currentUserId,
    landmarks,
    googleMapsApiKey,
}: MaraudersMapModalProps) {
    const viewport = useModalViewportLock(isOpen)
    const [locations, setLocations] = useState<MemberLocation[]>([])
    const [hasSwornOath, setHasSwornOath] = useState(false)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [mapStyle, setMapStyle] = useState<'parchment' | 'standard' | 'satellite'>('parchment')
    const [showLandmarks, setShowLandmarks] = useState(true)
    const [showLayersMenu, setShowLayersMenu] = useState(false)
    const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null)
    const [dropPinMode, setDropPinMode] = useState(false)
    const [gpsUpdating, setGpsUpdating] = useState(false)
    const [savingPin, setSavingPin] = useState(false)
    const [hidingPin, setHidingPin] = useState(false)
    const [gpsFallbackHint, setGpsFallbackHint] = useState<string | null>(null)
    const [statusNote, setStatusNote] = useState('')
    const [showCheckInDrawer, setShowCheckInDrawer] = useState(false)
    const [resolvedLandmarks, setResolvedLandmarks] = useState<Array<MarauderLandmark & { lat: number; lng: number }>>([])
    const [destinationCenter, setDestinationCenter] = useState<{ lat: number; lng: number } | null>(null)
    const [mapReady, setMapReady] = useState(false)
    const [mapError, setMapError] = useState<string | null>(null)

    const mapContainerRef = useRef<HTMLDivElement | null>(null)
    const mapInstanceRef = useRef<any>(null)
    const memberMarkersRef = useRef<any[]>([])
    const landmarkMarkersRef = useRef<any[]>([])
    const clickListenerRef = useRef<any>(null)
    const hasAutoCenteredRef = useRef(false)
    const dropPinModeRef = useRef(false)
    const statusNoteRef = useRef('')

    useEffect(() => {
        dropPinModeRef.current = dropPinMode
    }, [dropPinMode])

    useEffect(() => {
        statusNoteRef.current = statusNote
    }, [statusNote])

    const myLocation = useMemo(
        () => locations.find((l) => l.user_id === currentUserId) || null,
        [locations, currentUserId]
    )

    const selectedMember = useMemo(
        () => locations.find((l) => l.user_id === selectedMemberId) || null,
        [locations, selectedMemberId]
    )

    // Sync initial status note from saved location
    useEffect(() => {
        if (myLocation?.status_note && !statusNote) {
            setStatusNote(myLocation.status_note)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [myLocation?.status_note])

    // Reset oath dialog whenever the map modal is reopened
    useEffect(() => {
        if (isOpen) {
            setHasSwornOath(false)
        }
    }, [isOpen])

    // Escape key closes modal
    useEffect(() => {
        if (!isOpen || typeof document === 'undefined') return
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose()
        }
        document.addEventListener('keydown', handleKeyDown)
        return () => document.removeEventListener('keydown', handleKeyDown)
    }, [isOpen, onClose])

    // Fetch current locations
    const fetchLocations = useCallback(
        async (opts?: { silent?: boolean }) => {
            if (!opts?.silent) setLoading(true)
            try {
                const res = await fetch(`/api/trips/${tripId}/locations`, { cache: 'no-store' })
                const data = await res.json()
                if (!res.ok) {
                    throw new Error(data.error || "Unable to load Marauder's Map")
                }
                setLocations((data.locations || []) as MemberLocation[])
                setError(null)
            } catch (err: unknown) {
                setError(err instanceof Error ? err.message : "Unable to load Marauder's Map")
            } finally {
                if (!opts?.silent) setLoading(false)
            }
        },
        [tripId]
    )

    useEffect(() => {
        if (!isOpen) return
        void fetchLocations()

        const supabase = createClient()
        const channel = supabase
            .channel(`marauders-map-${tripId}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'trip_member_locations',
                    filter: `trip_id=eq.${tripId}`,
                },
                () => {
                    void fetchLocations({ silent: true })
                }
            )
            .subscribe()

        return () => {
            void supabase.removeChannel(channel)
        }
    }, [isOpen, tripId, fetchLocations])

    // Resolve coordinates for landmarks + trip destination center
    useEffect(() => {
        if (!isOpen) return
        let cancelled = false

        const resolveCoords = async () => {
            const alreadyResolved: Array<MarauderLandmark & { lat: number; lng: number }> = []
            const toGeocode: Array<{
                id: string
                name: string
                address?: string
                locationContext?: string
                type?: string
                googleMapsUri?: string
            }> = []

            for (const lm of landmarks) {
                if (typeof lm.lat === 'number' && typeof lm.lng === 'number') {
                    alreadyResolved.push(lm as MarauderLandmark & { lat: number; lng: number })
                } else if (lm.address || lm.name) {
                    toGeocode.push({
                        id: lm.id,
                        name: lm.name,
                        address: lm.address || lm.name,
                        locationContext: lm.locationContext || destinationContext,
                        type: lm.kind === 'lodging' ? 'hotel' : 'activity',
                        googleMapsUri: lm.googleMapsUri,
                    })
                }
            }

            if (destinationContext) {
                toGeocode.push({
                    id: '__destination__',
                    name: destinationContext,
                    address: destinationContext,
                    type: 'hotel',
                })
            }

            if (toGeocode.length === 0) {
                if (!cancelled) setResolvedLandmarks(alreadyResolved)
                return
            }

            try {
                const res = await fetch('/api/geocode', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ items: toGeocode }),
                })
                if (!res.ok) {
                    if (!cancelled) setResolvedLandmarks(alreadyResolved)
                    return
                }
                const data = (await res.json()) as {
                    results?: Record<string, { lat: number; lng: number } | null>
                }
                const results = data.results || {}
                const merged = [...alreadyResolved]
                for (const lm of landmarks) {
                    if (typeof lm.lat === 'number' && typeof lm.lng === 'number') continue
                    const coords = results[lm.id]
                    if (coords) {
                        merged.push({ ...lm, lat: coords.lat, lng: coords.lng })
                    }
                }
                if (!cancelled) {
                    setResolvedLandmarks(merged)
                    if (results['__destination__']) {
                        setDestinationCenter(results['__destination__'])
                    }
                }
            } catch {
                if (!cancelled) setResolvedLandmarks(alreadyResolved)
            }
        }

        void resolveCoords()
        return () => {
            cancelled = true
        }
    }, [isOpen, landmarks, destinationContext])

    // Persist a location update to backend
    const saveLocation = useCallback(
        async (payload: {
            lat: number
            lng: number
            accuracy?: number | null
            source: 'gps' | 'manual' | 'spot'
            statusNote?: string | null
            spotName?: string | null
        }) => {
            setSavingPin(true)
            try {
                const res = await fetch(`/api/trips/${tripId}/locations`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                })
                const data = await res.json()
                if (!res.ok) {
                    throw new Error(data.error || 'Failed to update location')
                }
                const saved = data.location as MemberLocation
                setLocations((prev) => {
                    const others = prev.filter((l) => l.user_id !== saved.user_id)
                    return [saved, ...others]
                })
                setSelectedMemberId(saved.user_id)
                setDropPinMode(false)
                setGpsFallbackHint(null)
                void triggerHaptic('success')

                if (mapInstanceRef.current) {
                    mapInstanceRef.current.panTo({ lat: saved.lat, lng: saved.lng })
                    if ((mapInstanceRef.current.getZoom?.() || 10) < 13) {
                        mapInstanceRef.current.setZoom(14)
                    }
                }
                return true
            } catch (err: unknown) {
                toast.error(err instanceof Error ? err.message : 'Failed to update location')
                return false
            } finally {
                setSavingPin(false)
            }
        },
        [tripId]
    )

    // Initialize Google Map
    useEffect(() => {
        if (!isOpen) return
        let cancelled = false
        hasAutoCenteredRef.current = false
        setMapReady(false)
        setMapError(null)

        const unsubAuth = subscribeGoogleMapsAuthFailure(() => {
            if (!cancelled) setMapError('Google Maps failed to authorize.')
        })

        const initMap = async () => {
            const key = googleMapsApiKey || process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || ''
            if (!key) {
                setMapError('Google Maps API key is not configured.')
                return
            }

            try {
                await loadGoogleMapsApi(key)
                if (cancelled || !mapContainerRef.current) return

                const gmaps = (window as any).google?.maps
                if (!gmaps) {
                    setMapError('Google Maps failed to initialize.')
                    return
                }

                const initialCenter =
                    destinationCenter ||
                    (resolvedLandmarks[0]
                        ? { lat: resolvedLandmarks[0].lat, lng: resolvedLandmarks[0].lng }
                        : { lat: 34.677, lng: -76.951 })

                const map = new gmaps.Map(mapContainerRef.current, {
                    center: initialCenter,
                    zoom: 13,
                    styles: PARCHMENT_MAP_STYLES,
                    disableDefaultUI: true,
                    zoomControl: true,
                    gestureHandling: 'greedy',
                    clickableIcons: false,
                })

                mapInstanceRef.current = map

                clickListenerRef.current = map.addListener('click', (e: any) => {
                    setShowLayersMenu(false)
                    if (!dropPinModeRef.current) {
                        setSelectedMemberId(null)
                        return
                    }
                    const lat = e.latLng?.lat?.()
                    const lng = e.latLng?.lng?.()
                    if (typeof lat === 'number' && typeof lng === 'number') {
                        void saveLocation({
                            lat,
                            lng,
                            source: 'manual',
                            statusNote: statusNoteRef.current || null,
                            spotName: 'Pinned on Map',
                        }).then((ok) => {
                            if (ok) toast.success('Pin dropped on the map!')
                        })
                    }
                })

                if (!cancelled) setMapReady(true)
            } catch (err) {
                console.error('[MaraudersMap] Map init error:', err)
                if (!cancelled) setMapError('Unable to load Google Maps right now.')
            }
        }

        void initMap()

        return () => {
            cancelled = true
            unsubAuth()
            if (clickListenerRef.current) {
                ;(window as any).google?.maps?.event?.removeListener?.(clickListenerRef.current)
                clickListenerRef.current = null
            }
            for (const m of memberMarkersRef.current) m.setMap(null)
            memberMarkersRef.current = []
            for (const m of landmarkMarkersRef.current) m.setMap(null)
            landmarkMarkersRef.current = []
            mapInstanceRef.current = null
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, googleMapsApiKey])

    // Toggle parchment vs standard vs satellite map style
    useEffect(() => {
        if (!mapInstanceRef.current) return
        if (mapStyle === 'satellite') {
            mapInstanceRef.current.setOptions({
                mapTypeId: 'hybrid',
                styles: [],
            })
        } else if (mapStyle === 'parchment') {
            mapInstanceRef.current.setOptions({
                mapTypeId: 'roadmap',
                styles: PARCHMENT_MAP_STYLES,
            })
        } else {
            mapInstanceRef.current.setOptions({
                mapTypeId: 'roadmap',
                styles: [],
            })
        }
    }, [mapStyle, mapReady])

    // Update cursor when in drop-pin mode
    useEffect(() => {
        if (!mapInstanceRef.current) return
        mapInstanceRef.current.setOptions({
            draggableCursor: dropPinMode ? 'crosshair' : undefined,
        })
    }, [dropPinMode, mapReady])

    // Render landmark markers (lodging + today's activities)
    useEffect(() => {
        const map = mapInstanceRef.current
        const gmaps = (window as any).google?.maps
        if (!map || !gmaps || !mapReady) return

        for (const m of landmarkMarkersRef.current) m.setMap(null)
        landmarkMarkersRef.current = []

        if (!showLandmarks) return

        for (const lm of resolvedLandmarks) {
            const marker = new gmaps.Marker({
                position: { lat: lm.lat, lng: lm.lng },
                map,
                title: lm.name,
                zIndex: 10,
                icon: {
                    url: buildLandmarkMarkerUrl(lm.kind),
                    scaledSize: new gmaps.Size(28, 35),
                    anchor: new gmaps.Point(14, 35),
                },
            })
            marker.addListener('click', () => {
                if (dropPinModeRef.current) {
                    void saveLocation({
                        lat: lm.lat,
                        lng: lm.lng,
                        source: 'spot',
                        spotName: lm.name,
                        statusNote: statusNoteRef.current || null,
                    }).then((ok) => {
                        if (ok) toast.success(`Checked in at ${lm.name}!`)
                    })
                } else {
                    toast.info(`${lm.kind === 'lodging' ? '🏠' : '📍'} ${lm.name}${lm.address ? ` — ${lm.address}` : ''}`)
                }
            })
            landmarkMarkersRef.current.push(marker)
        }
    }, [resolvedLandmarks, showLandmarks, mapReady, saveLocation])

    // Render attendee markers + auto-fit bounds once
    useEffect(() => {
        const map = mapInstanceRef.current
        const gmaps = (window as any).google?.maps
        if (!map || !gmaps || !mapReady) return

        for (const m of memberMarkersRef.current) m.setMap(null)
        memberMarkersRef.current = []

        for (const loc of locations) {
            const isMe = loc.user_id === currentUserId
            const isSelected = loc.user_id === selectedMemberId
            const marker = new gmaps.Marker({
                position: { lat: loc.lat, lng: loc.lng },
                map,
                title: loc.user.full_name,
                zIndex: isSelected ? 100 : isMe ? 60 : 40,
                icon: {
                    url: buildAttendeeMarkerUrl(loc.user.full_name, loc.updated_at, isMe, isSelected),
                    scaledSize: new gmaps.Size(88, 62),
                    anchor: new gmaps.Point(44, 58),
                },
            })
            marker.addListener('click', () => {
                void triggerHaptic('light')
                setSelectedMemberId(loc.user_id)
                map.panTo({ lat: loc.lat, lng: loc.lng })
            })
            memberMarkersRef.current.push(marker)
        }

        if (!hasAutoCenteredRef.current) {
            const points: Array<{ lat: number; lng: number }> = [
                ...locations.map((l) => ({ lat: l.lat, lng: l.lng })),
                ...resolvedLandmarks.map((lm) => ({ lat: lm.lat, lng: lm.lng })),
            ]
            if (points.length === 1) {
                map.setCenter(points[0])
                map.setZoom(14)
                hasAutoCenteredRef.current = true
            } else if (points.length > 1) {
                const bounds = new gmaps.LatLngBounds()
                for (const pt of points) bounds.extend(pt)
                map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 })
                hasAutoCenteredRef.current = true
            } else if (destinationCenter) {
                map.setCenter(destinationCenter)
                map.setZoom(13)
                hasAutoCenteredRef.current = true
            }
        }
    }, [locations, resolvedLandmarks, destinationCenter, currentUserId, selectedMemberId, mapReady])

    // Request live GPS position
    const handleUpdateGps = () => {
        if (gpsUpdating) return
        void triggerHaptic('light')

        if (typeof navigator === 'undefined' || !navigator.geolocation) {
            setGpsFallbackHint(
                'GPS is unavailable here — tap anywhere on the map or pick a trip spot below to place your pin.'
            )
            setDropPinMode(true)
            setShowCheckInDrawer(true)
            return
        }

        setGpsUpdating(true)
        setGpsFallbackHint(null)

        navigator.geolocation.getCurrentPosition(
            async (pos) => {
                setGpsUpdating(false)
                const ok = await saveLocation({
                    lat: pos.coords.latitude,
                    lng: pos.coords.longitude,
                    accuracy: pos.coords.accuracy,
                    source: 'gps',
                    statusNote: statusNote || null,
                    spotName: null,
                })
                if (ok) {
                    toast.success('I solemnly swear... your location is on the map!')
                }
            },
            (err) => {
                setGpsUpdating(false)
                const nativeHint = isNativeApp()
                    ? 'Auto-GPS inside the phone app requires the next app update. Tap anywhere on the map or pick a trip spot below to check in right now — or open lfgplaces.com in Safari for live GPS!'
                    : err.code === 1
                      ? 'Location permission was denied. Allow location access in your browser, or tap anywhere on the map / pick a spot below to check in.'
                      : 'Could not get a GPS fix right now. Tap anywhere on the map or pick a spot below to place your pin.'
                setGpsFallbackHint(nativeHint)
                setDropPinMode(true)
                setShowCheckInDrawer(true)
            },
            {
                enableHighAccuracy: true,
                timeout: 10_000,
                maximumAge: 30_000,
            }
        )
    }

    // Oath confirmation gate before interacting with the map
    const handleSwearOath = () => {
        void triggerHaptic('medium')
        setHasSwornOath(true)
        if (!myLocation) {
            handleUpdateGps()
        }
    }

    // "Mischief Managed" — remove own pin immediately
    const handleMischiefManaged = async () => {
        if (hidingPin) return
        void triggerHaptic('medium')
        setHidingPin(true)
        try {
            const res = await fetch(`/api/trips/${tripId}/locations`, { method: 'DELETE' })
            if (!res.ok) {
                const data = await res.json().catch(() => ({}))
                throw new Error(data.error || 'Could not clear your location')
            }
            setLocations((prev) => prev.filter((l) => l.user_id !== currentUserId))
            if (selectedMemberId === currentUserId) setSelectedMemberId(null)
            setDropPinMode(false)
            void triggerHaptic('success')
            toast.success('Mischief Managed — your pin has vanished.')
        } catch (err: unknown) {
            toast.error(err instanceof Error ? err.message : 'Failed to hide location')
        } finally {
            setHidingPin(false)
        }
    }

    const handleSpotCheckIn = async (lm: MarauderLandmark & { lat: number; lng: number }) => {
        const ok = await saveLocation({
            lat: lm.lat,
            lng: lm.lng,
            source: 'spot',
            spotName: lm.name,
            statusNote: statusNote || null,
        })
        if (ok) {
            setShowCheckInDrawer(false)
            toast.success(`Checked in at ${lm.name}!`)
        }
    }

    const handleUpdateStatusOnly = async (nextNote: string) => {
        setStatusNote(nextNote)
        if (!myLocation) return
        await saveLocation({
            lat: myLocation.lat,
            lng: myLocation.lng,
            accuracy: myLocation.accuracy,
            source: myLocation.source,
            spotName: myLocation.spot_name,
            statusNote: nextNote || null,
        })
    }

    const handleFitAll = () => {
        void triggerHaptic('light')
        setShowLayersMenu(false)
        setSelectedMemberId(null)

        const map = mapInstanceRef.current
        const gmaps = (window as any).google?.maps
        if (!map || !gmaps) return

        const points: Array<{ lat: number; lng: number }> = [
            ...locations.map((l) => ({ lat: l.lat, lng: l.lng })),
            ...(showLandmarks ? resolvedLandmarks.map((lm) => ({ lat: lm.lat, lng: lm.lng })) : []),
        ]

        if (points.length === 0) {
            const fallback = destinationCenter || (resolvedLandmarks[0]
                ? { lat: resolvedLandmarks[0].lat, lng: resolvedLandmarks[0].lng }
                : null)
            if (fallback) {
                map.panTo(fallback)
                map.setZoom(13)
                toast.info(destinationContext ? `Centered on ${destinationContext}` : 'Map centered')
            } else {
                toast.info('No pins on the map yet — check in or drop a pin first!')
            }
            return
        }

        if (points.length === 1) {
            map.panTo(points[0])
            map.setZoom(15)
            return
        }

        const bounds = new gmaps.LatLngBounds()
        for (const pt of points) bounds.extend(pt)
        map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 })
        gmaps.event.addListenerOnce(map, 'idle', () => {
            if ((map.getZoom?.() || 0) > 16) {
                map.setZoom(16)
            }
        })
    }

    if (!isOpen || typeof document === 'undefined') return null

    const selectedDistance =
        selectedMember && myLocation && selectedMember.user_id !== myLocation.user_id
            ? formatDistanceLabel(
                  haversineMiles(myLocation.lat, myLocation.lng, selectedMember.lat, selectedMember.lng)
              )
            : null

    return createPortal(
        <div
            role="dialog"
            aria-modal="true"
            aria-label={`Marauder's Map for ${tripName}`}
            style={
                viewport.isKeyboardOpen && viewport.height
                    ? { top: `${viewport.top}px`, height: `${viewport.height}px`, bottom: 'auto' }
                    : undefined
            }
            className="fixed inset-0 z-[120] flex flex-col justify-end sm:flex-row sm:items-center sm:justify-center p-0 sm:p-4 touch-none overscroll-none"
        >
            {/* Mobile Top-Only Scrim */}
            <div
                className="sm:hidden flex-1 w-full bg-gray-900/60 pb-6 -mb-6 touch-none"
                onClick={onClose}
                onTouchMove={(e) => e.preventDefault()}
            />

            {/* Desktop Backdrop */}
            <div
                className="hidden sm:block absolute inset-0 z-0 bg-gray-900/65 backdrop-blur-sm"
                onClick={onClose}
            />

            {/* Parchment Sheet */}
            <div
                className={`relative z-10 w-full sm:max-w-4xl ${
                    viewport.isKeyboardOpen ? 'h-[95%] max-h-[95%]' : 'h-[92%] max-h-[94%]'
                } sm:h-[86vh] sm:max-h-[820px] rounded-t-3xl sm:rounded-2xl bg-[#fbf5e6] border border-[#d8c39b] shadow-2xl flex flex-col overflow-hidden shrink-0`}
            >
                {/* Mobile Drag Handle */}
                <div className="flex justify-center pt-2 pb-0.5 sm:hidden shrink-0 bg-[#f6ebd0]">
                    <div className="h-1 w-10 rounded-full bg-[#c4ab7e]" />
                </div>

                {/* Parchment Header */}
                <div className="px-4 sm:px-5 py-3 bg-[#f6ebd0] border-b border-[#dec99f] flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#4b3621] text-[#f9f1dc] shadow-xs">
                            <Footprints className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-base sm:text-lg font-bold text-[#3a2714] tracking-tight truncate font-serif">
                                Marauder&apos;s Map
                            </h2>
                            <p className="text-[11px] text-[#7c6244] truncate">
                                {tripName} • {locations.length} {locations.length === 1 ? 'traveler' : 'travelers'} visible
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                        <button
                            type="button"
                            onClick={() => void fetchLocations({ silent: true })}
                            title="Refresh map"
                            aria-label="Refresh map"
                            className="p-2 rounded-full text-[#6b4f33] hover:bg-[#ead8b2] transition-colors"
                        >
                            <RefreshCw className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close Marauder's Map"
                            className="p-2 rounded-full text-[#6b4f33] hover:bg-[#ead8b2] transition-colors"
                        >
                            <X className="h-5 w-5" />
                        </button>
                    </div>
                </div>

                {/* Opt-In Controls & Action Bar */}
                <div className="relative z-30 px-3.5 sm:px-5 py-2.5 bg-[#fbf5e6] border-b border-[#e6d5b2] flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                        {!myLocation ? (
                            <button
                                type="button"
                                onClick={handleUpdateGps}
                                disabled={gpsUpdating || savingPin}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-[#4b3621] px-3 py-1.5 text-xs font-bold text-[#fef9ec] shadow-sm hover:bg-[#3a2714] disabled:opacity-50 transition-colors whitespace-nowrap"
                            >
                                {gpsUpdating || savingPin ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                    <LocateFixed className="h-3.5 w-3.5 text-amber-300" />
                                )}
                                <span>Share GPS</span>
                            </button>
                        ) : (
                            <>
                                <button
                                    type="button"
                                    onClick={handleUpdateGps}
                                    disabled={gpsUpdating || savingPin}
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50 transition-colors"
                                >
                                    {gpsUpdating ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                        <LocateFixed className="h-3.5 w-3.5" />
                                    )}
                                    <span>Update GPS</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => void handleMischiefManaged()}
                                    disabled={hidingPin}
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-[#6b4f33] border border-[#d8c39b] hover:bg-red-50 hover:text-red-700 hover:border-red-200 disabled:opacity-50 transition-colors"
                                >
                                    {hidingPin ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                        <EyeOff className="h-3.5 w-3.5" />
                                    )}
                                    <span>Mischief Managed</span>
                                </button>
                            </>
                        )}

                        <button
                            type="button"
                            onClick={() => {
                                void triggerHaptic('light')
                                setShowCheckInDrawer((v) => !v)
                            }}
                            className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold border transition-colors ${
                                showCheckInDrawer || dropPinMode
                                    ? 'bg-indigo-600 text-white border-indigo-600'
                                    : 'bg-white text-[#4b3621] border-[#d8c39b] hover:bg-[#f6ebd0]'
                            }`}
                        >
                            <MapPin className="h-3.5 w-3.5" />
                            <span>Check In / Pin</span>
                        </button>
                    </div>

                    <div className="relative flex items-center gap-1.5">
                        <button
                            type="button"
                            onClick={() => {
                                void triggerHaptic('light')
                                setShowLayersMenu((v) => !v)
                            }}
                            title="Map layers & spots"
                            aria-label="Map layers & spots"
                            aria-expanded={showLayersMenu}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold border transition-colors ${
                                showLayersMenu
                                    ? 'bg-[#4b3621] text-[#fef9ec] border-[#4b3621]'
                                    : 'bg-white text-[#6b4f33] border-[#d8c39b] hover:bg-[#f6ebd0]'
                            }`}
                        >
                            <Layers className="h-3.5 w-3.5 shrink-0" />
                            <span>Layers</span>
                        </button>
                        <button
                            type="button"
                            onClick={handleFitAll}
                            title="Center map on squad & spots"
                            aria-label="Center map"
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold bg-white text-[#6b4f33] border border-[#d8c39b] hover:bg-[#f6ebd0] active:scale-95 transition-all"
                        >
                            <Crosshair className="h-3.5 w-3.5 shrink-0" />
                            <span>Center</span>
                        </button>

                        {showLayersMenu && (
                            <div className="absolute right-0 top-full mt-2 z-30 w-56 rounded-2xl bg-[#fef9ec] border border-[#d8c39b] shadow-xl p-3 space-y-3">
                                <div>
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#8b6b43] mb-1.5">
                                        Map Style
                                    </p>
                                    <div className="grid grid-cols-3 gap-1">
                                        {(['parchment', 'standard', 'satellite'] as const).map((styleOption) => (
                                            <button
                                                key={styleOption}
                                                type="button"
                                                onClick={() => {
                                                    void triggerHaptic('light')
                                                    setMapStyle(styleOption)
                                                    setShowLayersMenu(false)
                                                }}
                                                className={`rounded-lg px-2 py-1.5 text-[11px] font-bold capitalize border transition-colors ${
                                                    mapStyle === styleOption
                                                        ? 'bg-[#4b3621] text-[#fef9ec] border-[#4b3621]'
                                                        : 'bg-white text-[#6b4f33] border-[#d8c39b] hover:bg-[#f6ebd0]'
                                                }`}
                                            >
                                                {styleOption}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div className="pt-2 border-t border-[#e6d5b2]">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            void triggerHaptic('light')
                                            setShowLandmarks((v) => !v)
                                        }}
                                        className="w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-[#3a2714] bg-white border border-[#d8c39b] hover:bg-[#f6ebd0] transition-colors"
                                    >
                                        <span className="flex items-center gap-1.5">
                                            <Compass className="h-3.5 w-3.5 text-[#7c6244]" />
                                            Trip Spots ({resolvedLandmarks.length})
                                        </span>
                                        <span
                                            className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                                                showLandmarks ? 'bg-emerald-600' : 'bg-gray-300'
                                            }`}
                                        >
                                            <span
                                                className={`h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                                                    showLandmarks ? 'translate-x-4' : 'translate-x-0'
                                                }`}
                                            />
                                        </span>
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* Collapsible Manual Check-In & Status Note Drawer (works with ZERO app update!) */}
                {showCheckInDrawer && (
                    <div className="px-3.5 sm:px-5 py-2.5 bg-[#f7eed7] border-b border-[#dec99f] space-y-2.5 shrink-0">
                        {gpsFallbackHint && (
                            <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
                                <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                                <p className="leading-snug">{gpsFallbackHint}</p>
                            </div>
                        )}

                        <div className="flex flex-wrap items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => setDropPinMode((v) => !v)}
                                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold border transition-colors ${
                                    dropPinMode
                                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                        : 'bg-white text-[#4b3621] border-[#d8c39b] hover:bg-[#f2e4c2]'
                                }`}
                            >
                                <MapPin className="h-3.5 w-3.5" />
                                {dropPinMode ? 'Tap Anywhere on Map Now...' : 'Drop Pin on Map'}
                            </button>

                            {resolvedLandmarks.slice(0, 6).map((lm) => (
                                <button
                                    key={lm.id}
                                    type="button"
                                    disabled={savingPin}
                                    onClick={() => void handleSpotCheckIn(lm)}
                                    className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-[#4b3621] border border-[#d8c39b] hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-800 transition-colors max-w-[180px]"
                                >
                                    {lm.kind === 'lodging' ? (
                                        <Home className="h-3 w-3 text-emerald-600 shrink-0" />
                                    ) : (
                                        <Clock className="h-3 w-3 text-indigo-600 shrink-0" />
                                    )}
                                    <span className="truncate">{lm.name}</span>
                                </button>
                            ))}
                        </div>

                        {/* Quick Status Note Chips */}
                        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#7c6244] shrink-0">
                                Status:
                            </span>
                            {QUICK_STATUS_NOTES.map((chip) => {
                                const active = statusNote === chip
                                return (
                                    <button
                                        key={chip}
                                        type="button"
                                        onClick={() => void handleUpdateStatusOnly(active ? '' : chip)}
                                        className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold border transition-colors ${
                                            active
                                                ? 'bg-[#4b3621] text-[#fef9ec] border-[#4b3621]'
                                                : 'bg-white text-[#4b3621] border-[#d8c39b] hover:bg-[#f2e4c2]'
                                        }`}
                                    >
                                        {chip}
                                    </button>
                                )
                            })}
                        </div>
                    </div>
                )}

                {/* Map Canvas */}
                <div className="relative flex-1 min-h-[260px] bg-[#f3e7c9] overflow-hidden">
                    <div ref={mapContainerRef} className="w-full h-full" />

                    {/* Drop Pin Banner */}
                    {dropPinMode && (
                        <div className="pointer-events-none absolute top-3 inset-x-3 flex justify-center z-20">
                            <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white shadow-lg">
                                <MapPin className="h-3.5 w-3.5 animate-bounce" />
                                <span>Tap anywhere on the map to place your pin</span>
                                <button
                                    type="button"
                                    onClick={() => setDropPinMode(false)}
                                    className="ml-1 rounded-full bg-white/20 p-0.5 hover:bg-white/30"
                                    aria-label="Cancel pin drop"
                                >
                                    <X className="h-3 w-3" />
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Loading / Error Overlays */}
                    {(loading || !mapReady) && !error && !mapError && (
                        <div className="absolute inset-0 bg-[#f3e7c9]/80 flex flex-col items-center justify-center gap-2 z-20">
                            <Loader2 className="h-7 w-7 animate-spin text-[#4b3621]" />
                            <p className="text-xs font-serif font-semibold text-[#4b3621]">
                                Unfolding the Marauder&apos;s Map...
                            </p>
                        </div>
                    )}

                    {(error || mapError) && (
                        <div className="absolute inset-0 bg-[#fbf5e6]/95 flex flex-col items-center justify-center text-center px-6 gap-2.5 z-20">
                            <AlertCircle className="h-8 w-8 text-amber-600" />
                            <p className="text-sm font-bold text-[#3a2714]">Unable to load Marauder&apos;s Map</p>
                            <p className="text-xs text-[#6b4f33] max-w-sm">{error || mapError}</p>
                            <button
                                type="button"
                                onClick={() => void fetchLocations()}
                                className="mt-1 rounded-xl bg-[#4b3621] px-4 py-2 text-xs font-bold text-[#fef9ec] hover:bg-[#3a2714]"
                            >
                                Try Again
                            </button>
                        </div>
                    )}

                    {/* Selected Member Floating Card */}
                    {selectedMember && (
                        <div className="absolute bottom-3 left-3 right-3 sm:left-auto sm:right-3 sm:w-80 z-20 rounded-2xl bg-[#fef9ec]/98 backdrop-blur-md border border-[#d8c39b] shadow-xl p-3.5">
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2.5 min-w-0">
                                    {selectedMember.user.avatar_url ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                            src={selectedMember.user.avatar_url}
                                            alt={selectedMember.user.full_name}
                                            width={38}
                                            height={38}
                                            className="h-9 w-9 rounded-full object-cover ring-2 ring-[#d8c39b] shrink-0"
                                        />
                                    ) : (
                                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#4b3621] text-[#fef9ec] font-serif font-bold text-sm ring-2 ring-[#d8c39b]">
                                            {selectedMember.user.full_name.charAt(0).toUpperCase()}
                                        </div>
                                    )}
                                    <div className="min-w-0">
                                        <p className="text-sm font-bold text-[#3a2714] truncate">
                                            {selectedMember.user.full_name}
                                            {selectedMember.user_id === currentUserId ? ' (You)' : ''}
                                        </p>
                                        <p className="text-[11px] text-[#7c6244]">
                                            Last seen {formatDistanceToNow(new Date(selectedMember.updated_at), { addSuffix: true })}
                                            {selectedDistance ? ` • ${selectedDistance}` : ''}
                                        </p>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setSelectedMemberId(null)}
                                    aria-label="Close card"
                                    className="p-1 rounded-full text-[#7c6244] hover:bg-[#efe1be]"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            </div>

                            {(selectedMember.spot_name || selectedMember.status_note) && (
                                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                    {selectedMember.spot_name && (
                                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100/90 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-900">
                                            <MapPin className="h-3 w-3" />
                                            {selectedMember.spot_name}
                                        </span>
                                    )}
                                    {selectedMember.status_note && (
                                        <span className="inline-flex items-center rounded-full bg-[#efe1be] px-2.5 py-0.5 text-[11px] font-semibold text-[#4b3621]">
                                            {selectedMember.status_note}
                                        </span>
                                    )}
                                </div>
                            )}

                            {selectedMember.user_id !== currentUserId && (
                                <div className="mt-2.5 pt-2.5 border-t border-[#ead8b2] flex items-center justify-end">
                                    <a
                                        href={getDirectionsUrl({ lat: selectedMember.lat, lng: selectedMember.lng })}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={() => void triggerHaptic('light')}
                                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#4b3621] px-3 py-1.5 text-xs font-bold text-[#fef9ec] hover:bg-[#3a2714] transition-colors"
                                    >
                                        <Navigation className="h-3.5 w-3.5" />
                                        Directions to {selectedMember.user.first_name}
                                    </a>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* Bottom Squad Roster Strip */}
                <div
                    style={{
                        paddingBottom: viewport.isKeyboardOpen
                            ? '0.5rem'
                            : 'max(0.75rem, calc(0.5rem + env(safe-area-inset-bottom)))',
                    }}
                    className="px-3.5 sm:px-5 pt-2.5 bg-[#f6ebd0] border-t border-[#dec99f] shrink-0"
                >
                    {locations.length === 0 ? (
                        <div className="flex items-center justify-between gap-3 py-1">
                            <p className="text-xs font-serif text-[#6b4f33]">
                                No footprints on the map yet — tap <strong>Share GPS</strong> or <strong>Check In / Pin</strong> to reveal yourself.
                            </p>
                        </div>
                    ) : (
                        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                            {locations.map((loc) => {
                                const isSelected = loc.user_id === selectedMemberId
                                const isMe = loc.user_id === currentUserId
                                const freshness = getFreshnessColor(loc.updated_at)
                                const dist =
                                    myLocation && !isMe
                                        ? formatDistanceLabel(
                                              haversineMiles(myLocation.lat, myLocation.lng, loc.lat, loc.lng)
                                          )
                                        : null

                                return (
                                    <button
                                        key={loc.user_id}
                                        type="button"
                                        onClick={() => {
                                            void triggerHaptic('light')
                                            setSelectedMemberId(loc.user_id)
                                            if (mapInstanceRef.current) {
                                                mapInstanceRef.current.panTo({ lat: loc.lat, lng: loc.lng })
                                                if ((mapInstanceRef.current.getZoom?.() || 10) < 14) {
                                                    mapInstanceRef.current.setZoom(15)
                                                }
                                            }
                                        }}
                                        className={`shrink-0 flex items-center gap-2 rounded-2xl px-2.5 py-1.5 border text-left transition-all ${
                                            isSelected
                                                ? 'bg-[#4b3621] text-[#fef9ec] border-[#4b3621] shadow-sm'
                                                : 'bg-[#fef9ec] text-[#3a2714] border-[#d8c39b] hover:bg-[#efe1be]'
                                        }`}
                                    >
                                        <div className="relative shrink-0">
                                            {loc.user.avatar_url ? (
                                                // eslint-disable-next-line @next/next/no-img-element
                                                <img
                                                    src={loc.user.avatar_url}
                                                    alt={loc.user.full_name}
                                                    width={28}
                                                    height={28}
                                                    className="h-7 w-7 rounded-full object-cover ring-1 ring-white"
                                                />
                                            ) : (
                                                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-100 text-indigo-800 text-xs font-bold">
                                                    {loc.user.first_name.charAt(0).toUpperCase()}
                                                </div>
                                            )}
                                            <span
                                                style={{ backgroundColor: freshness.dot }}
                                                className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white"
                                            />
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-xs font-bold leading-tight truncate max-w-[110px]">
                                                {isMe ? 'You' : loc.user.first_name}
                                            </p>
                                            <p
                                                className={`text-[10px] leading-tight truncate max-w-[120px] ${
                                                    isSelected ? 'text-amber-200' : 'text-[#7c6244]'
                                                }`}
                                            >
                                                {loc.status_note || loc.spot_name || dist || formatDistanceToNow(new Date(loc.updated_at), { addSuffix: true })}
                                            </p>
                                        </div>
                                    </button>
                                )
                            })}
                        </div>
                    )}
                </div>

                {/* Custom Parchment Oath Dialog — must be accepted before interacting with the map */}
                {!hasSwornOath && (
                    <div
                        role="alertdialog"
                        aria-modal="true"
                        aria-labelledby="marauders-oath-title"
                        className="absolute inset-0 z-40 flex items-center justify-center p-5 bg-[#2a1d10]/70 backdrop-blur-xs"
                    >
                        <div className="w-full max-w-sm rounded-3xl bg-[#fbf5e6] border-2 border-[#c6a76f] shadow-2xl p-6 text-center space-y-4">
                            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#4b3621] text-amber-200 shadow-md ring-4 ring-[#efe1be]">
                                <Footprints className="h-7 w-7" />
                            </div>

                            <div className="space-y-1.5">
                                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#8b6b43]">
                                    Messrs. LFG Places Present
                                </p>
                                <h3
                                    id="marauders-oath-title"
                                    className="text-xl font-bold font-serif text-[#3a2714]"
                                >
                                    The Marauder&apos;s Map
                                </h3>
                                <p className="text-xs sm:text-sm text-[#6b4f33] leading-relaxed">
                                    Reveal your squad&apos;s last known locations for{' '}
                                    <span className="font-semibold text-[#3a2714]">{tripName}</span>.
                                    You can vanish anytime by tapping <strong>Mischief Managed</strong>.
                                </p>
                            </div>

                            <div className="space-y-2.5 pt-1">
                                <button
                                    type="button"
                                    onClick={handleSwearOath}
                                    className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#4b3621] px-4 py-3.5 text-sm font-bold font-serif text-[#fef9ec] shadow-md hover:bg-[#3a2714] active:scale-[0.98] transition-all leading-snug text-center"
                                >
                                    <Sparkles className="h-4 w-4 text-amber-300 shrink-0" />
                                    <span>I Solemnly Swear That I Am Up to No Good</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={onClose}
                                    className="w-full rounded-xl py-2 text-xs font-semibold text-[#7c6244] hover:text-[#3a2714] hover:bg-[#efe1be]/70 transition-colors"
                                >
                                    Not right now
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>,
        document.body
    )
}
