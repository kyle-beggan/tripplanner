'use client'

import { useState, useEffect, useCallback } from 'react'
import { createClient } from '@/utils/supabase/client'
import { X, Search, Plus, Calendar, Clock, MapPin, DollarSign, Loader2, Navigation, Check, ExternalLink, Globe, Star, Truck } from 'lucide-react'
import { format, eachDayOfInterval, parseISO } from 'date-fns'
import { addActivityToLegSchedule, updateActivityInLegSchedule, createNewActivityCategory } from '@/app/trips/actions'
import { toast } from 'sonner'
import { triggerHaptic } from '@/lib/native'
import { useRouter } from 'next/navigation'

interface Activity {
    name: string
    requires_gps?: boolean
}

interface Place {
    id: string
    displayName: { text: string }
    formattedAddress: string
    rating?: number
    userRatingCount?: number
    googleMapsUri?: string
    websiteUri?: string
    delivery?: boolean
    takeout?: boolean
    distanceMiles?: number
}

const RESTAURANT_CUISINE_CHIPS = [
    'Chinese',
    'Seafood',
    'Mexican',
    'Italian',
    'Pizza',
    'Sushi',
    'BBQ',
    'Burgers',
    'Breakfast',
    'Bars & Grill',
] as const

function isRestaurantCategory(name?: string | null): boolean {
    return Boolean(name && /restaurant|dining|food|eat/i.test(name))
}

interface AddActivityModalProps {
    isOpen: boolean
    onClose: () => void
    tripId?: string
    legIndex?: number
    startDate?: string | null
    endDate?: string | null
    availableActivities?: Activity[]
    onAdd?: (activity: any) => void // For client-side only (TripForm)
    initialDate?: string | null
    initialTab?: 'custom' | 'find'
    initialCategory?: string
    locationName?: string
    originAddress?: string
    originCoords?: { lat: number; lng: number } | null
    initialActivityData?: {
        index?: number
        time: string
        description: string
        estimated_cost?: number
        venmo_link?: string
        location_name?: string
        url?: string
    } | null
}

export default function AddActivityModal({
    isOpen,
    onClose,
    tripId,
    legIndex,
    startDate,
    endDate,
    availableActivities: propActivities,
    onAdd,
    initialDate,
    initialTab = 'custom',
    initialCategory,
    locationName,
    originAddress,
    originCoords,
    initialActivityData
}: AddActivityModalProps) {
    const [internalActivities, setInternalActivities] = useState<Activity[]>([])
    const availableActivities = propActivities || internalActivities
    const router = useRouter()
    const [activeTab, setActiveTab] = useState<'custom' | 'find'>(initialTab)
    const [subView, setSubView] = useState<'categories' | 'search' | 'schedule' | 'create_category'>('categories')

    // Custom Form State
    const [customTitle, setCustomTitle] = useState('')
    const [customLocation, setCustomLocation] = useState('')
    const [customDate, setCustomDate] = useState('')
    const [customTime, setCustomTime] = useState('12:00')
    const [customCost, setCustomCost] = useState('')
    const [customVenmoLink, setCustomVenmoLink] = useState('')
    const [customUrl, setCustomUrl] = useState('')

    // Find Activities State
    const [selectedCategory, setSelectedCategory] = useState<Activity | null>(null)
    const [searchRefinement, setSearchRefinement] = useState('')
    const [activeRefinement, setActiveRefinement] = useState('')
    const [deliveryOnly, setDeliveryOnly] = useState(false)
    const [originLabel, setOriginLabel] = useState<string | null>(null)
    const [places, setPlaces] = useState<Place[]>([])
    const [nextPageToken, setNextPageToken] = useState<string | null>(null)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [selectedPlace, setSelectedPlace] = useState<Place | null>(null)
    const [isSubmitting, setIsSubmitting] = useState(false)

    // New Category Form State
    const [newCategoryName, setNewCategoryName] = useState('')
    const [newCategoryRequiresGps, setNewCategoryRequiresGps] = useState(true)
    const [isCreatingCategory, setIsCreatingCategory] = useState(false)

    const handleSearch = useCallback(async (category: string, refinement?: string, pageToken?: string | null, deliveryFlag?: boolean) => {
        const trimmedRefinement = (refinement ?? '').trim()
        const useDelivery = deliveryFlag !== undefined ? deliveryFlag : deliveryOnly
        const combinedQuery = trimmedRefinement
            ? `${trimmedRefinement} ${category}`
            : category

        setLoading(true)
        setError(null)
        setSubView('search')
        if (!pageToken) {
            setActiveRefinement(trimmedRefinement)
            setNextPageToken(null)
        }
        try {
            const response = await fetch('/api/places', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    query: combinedQuery,
                    location: locationName || 'nearby',
                    originAddress: originAddress || undefined,
                    originCoords: originCoords || undefined,
                    deliveryOnly: useDelivery,
                    pageToken: pageToken || undefined,
                }),
            })
            const data = await response.json()
            if (!response.ok) {
                throw new Error(data.error || 'Failed to search for places')
            }
            if (pageToken) {
                setPlaces((prev) => [...prev, ...(data.places || [])])
            } else {
                setPlaces(data.places || [])
            }
            setNextPageToken(data.nextPageToken || null)
            setOriginLabel(data.originLabel || null)
        } catch (err: any) {
            console.error('Search error in AddActivityModal:', err)
            setError(err.message || 'Failed to search for places')
        } finally {
            setLoading(false)
        }
    }, [locationName, originAddress, originCoords, deliveryOnly])

    // Fetch activities lazily only when modal is open and propActivities was not supplied
    useEffect(() => {
        if (!isOpen || propActivities || internalActivities.length > 0) return
        let cancelled = false
        const fetchActivities = async () => {
            const supabase = createClient()
            const { data, error } = await supabase
                .from('activities')
                .select('name, requires_gps')
                .order('name', { ascending: true })

            if (!cancelled && !error && data) {
                setInternalActivities(data)
            }
        }
        fetchActivities()
        return () => {
            cancelled = true
        }
    }, [isOpen, propActivities, internalActivities.length])

    // Sync dates when modal opens or initialDate changes
    useEffect(() => {
        if (isOpen) {
            if (initialDate) {
                setCustomDate(initialDate.split('T')[0])
            } else if (startDate) {
                setCustomDate(startDate.split('T')[0])
            }
            // Reset state
            setActiveTab(initialTab)

            if (initialTab === 'find' && initialCategory) {
                const category = availableActivities.find(a => a.name === initialCategory)
                if (category) {
                    setSelectedCategory(category)
                    handleSearch(category.name)
                } else {
                    setSubView('categories')
                }
            } else {
                setSubView('categories')
            }

            if (initialActivityData) {
                setCustomTitle(initialActivityData.description)
                setCustomLocation(initialActivityData.location_name || '')
                setCustomDate(initialDate ? initialDate.split('T')[0] : '')
                setCustomTime(initialActivityData.time)
                setCustomCost(initialActivityData.estimated_cost?.toString() || '')
                setCustomVenmoLink(initialActivityData.venmo_link || '')
                setCustomUrl(initialActivityData.url || '')
                setActiveTab('custom')
            } else {
                setCustomTitle('')
                setCustomLocation('')
                setCustomTime('12:00')
                setCustomCost('')
                setCustomVenmoLink('')
                setCustomUrl('')
                setSelectedCategory(null)
                setSearchRefinement('')
                setActiveRefinement('')
                setDeliveryOnly(false)
                setOriginLabel(null)
                setPlaces([])
                setNextPageToken(null)
                setError(null)
                setSelectedPlace(null)
                setNewCategoryName('')
                setNewCategoryRequiresGps(true)
            }
        }
    }, [isOpen, startDate, initialDate, availableActivities, initialCategory, initialTab, handleSearch, initialActivityData])

    const handleCreateCategory = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!newCategoryName.trim()) return

        setIsCreatingCategory(true)
        try {
            const result = await createNewActivityCategory(newCategoryName, newCategoryRequiresGps)
            if (result.success) {
                toast.success('Category created!')
                setNewCategoryName('')
                setSubView('categories')
                router.refresh()
            } else {
                toast.error(result.message || 'Failed to create category')
            }
        } catch (err) {
            toast.error('Something went wrong')
        } finally {
            setIsCreatingCategory(false)
        }
    }

    // Generate date options
    const dateOptions = []
    if (startDate && endDate) {
        try {
            const start = parseISO(startDate)
            const end = parseISO(endDate)
            const days = eachDayOfInterval({ start, end })
            dateOptions.push(...days)
        } catch (e) {
            console.error('Date parsing error:', e)
        }
    }
    const handleSubmit = async (e?: React.FormEvent) => {
        if (e) e.preventDefault()

        const title = activeTab === 'custom' ? customTitle : selectedPlace?.displayName.text
        const location = activeTab === 'custom' ? customLocation : selectedPlace?.formattedAddress
        const date = customDate
        const time = customTime
        const cost = customCost ? Number(customCost) : undefined
        const venmoLink = customVenmoLink
        const url = customUrl.trim() || undefined

        if (!title || !date) {
            toast.error('Please specify title and date')
            return
        }

        if (onAdd) {
            // Client-side only (TripForm)
            onAdd({
                description: title,
                location_name: location,
                date,
                time,
                estimated_cost: cost,
                venmo_link: venmoLink,
                url
            })
            onClose()
            return
        }

        if (!tripId || typeof legIndex !== 'number') return

        setIsSubmitting(true)
        try {
            if (initialActivityData && typeof initialActivityData.index === 'number') {
                const originalDate = initialDate ? initialDate.split('T')[0] : date
                const result = await updateActivityInLegSchedule(
                    tripId,
                    legIndex,
                    originalDate,
                    initialActivityData.index,
                    {
                        date,
                        time,
                        description: title,
                        estimatedCost: cost,
                        locationName: location,
                        venmoLink,
                        url
                    }
                )
                if (result.success) {
                    void triggerHaptic('success')
                    toast.success('Activity updated!')
                    onClose()
                    router.refresh()
                } else {
                    toast.error(result.message || 'Failed to update activity')
                }
            } else {
                const result = await addActivityToLegSchedule(
                    tripId,
                    legIndex,
                    date,
                    time,
                    title || '',
                    activeTab === 'find' ? selectedPlace : undefined,
                    cost,
                    location,
                    venmoLink,
                    url
                )

                if (result.success) {
                    void triggerHaptic('success')
                    toast.success(initialActivityData ? 'Activity duplicated!' : 'Activity added to agenda!')
                    onClose()
                    router.refresh()
                } else {
                    toast.error(result.message || 'Failed to add activity')
                }
            }
        } catch (err) {
            toast.error('Something went wrong')
        } finally {
            setIsSubmitting(false)
        }
    }

    if (!isOpen) return null

    // For "Find Activities", we only show things that require GPS
    const gpsActivities = availableActivities.filter(a => a.requires_gps)

    return (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-gray-900/60 backdrop-blur-sm">
            <div className="relative w-full sm:max-w-2xl bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[92dvh] sm:max-h-[90vh] overflow-hidden overscroll-contain animate-in fade-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200">
                {/* Mobile Drag Handle */}
                <div className="flex justify-center pt-2.5 pb-1 sm:hidden shrink-0">
                    <div className="h-1 w-10 rounded-full bg-gray-300" />
                </div>

                {/* Header */}
                <div className="px-4 sm:px-6 py-3.5 sm:py-5 border-b border-gray-100 flex items-center justify-between shrink-0">
                    <div>
                        <h2 className="text-lg sm:text-xl font-bold text-gray-900">
                            {initialActivityData ? (typeof initialActivityData.index === 'number' ? 'Edit Activity' : 'Duplicate Activity') : 'Add to Agenda'}
                        </h2>
                        <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                            {initialActivityData ? (typeof initialActivityData.index === 'number' ? 'Update activity details' : 'Create a copy of this activity') : 'Build your daily schedule'}
                        </p>
                    </div>
                    <button onClick={onClose} aria-label="Close" className="p-2 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100">
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {/* Tab Switcher - Hide if editing */}
                {!initialActivityData && (
                    <div className="px-4 sm:px-6 py-3 flex gap-1 border-b border-gray-100 bg-gray-50/50 shrink-0">
                        <button
                            onClick={() => setActiveTab('custom')}
                            className={`flex-1 min-h-[38px] py-2 px-4 text-xs sm:text-sm font-semibold rounded-xl transition-all ${activeTab === 'custom' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                        >
                            Custom
                        </button>
                        <button
                            onClick={() => setActiveTab('find')}
                            className={`flex-1 min-h-[38px] py-2 px-4 text-xs sm:text-sm font-semibold rounded-xl transition-all ${activeTab === 'find' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                        >
                            Find Activities
                        </button>
                    </div>
                )}

                {/* Content */}
                <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 sm:py-6 scrollbar-thin scrollbar-thumb-gray-200">
                    {activeTab === 'custom' ? (
                        <form onSubmit={handleSubmit} className="space-y-6">
                            <div className="grid grid-cols-1 gap-6">
                                <div>
                                    <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">Activity Title</label>
                                    <input
                                        type="text"
                                        required
                                        value={customTitle}
                                        onChange={(e) => setCustomTitle(e.target.value)}
                                        placeholder="e.g. Lunch at the Pier"
                                        className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">Location</label>
                                    <div className="relative">
                                        <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                                        <input
                                            type="text"
                                            value={customLocation}
                                            onChange={(e) => setCustomLocation(e.target.value)}
                                            placeholder="Address or name"
                                            className="w-full pl-11 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                                        />
                                    </div>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">Date</label>
                                        <div className="relative">
                                            <Calendar className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                                            {dateOptions.length > 0 ? (
                                                <select
                                                    value={customDate}
                                                    onChange={(e) => setCustomDate(e.target.value)}
                                                    className="w-full pl-11 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none appearance-none cursor-pointer"
                                                >
                                                    {dateOptions.map((d) => (
                                                        <option key={d.toISOString()} value={format(d, 'yyyy-MM-dd')}>
                                                            {format(d, 'ccc, MMM d')}
                                                        </option>
                                                    ))}
                                                </select>
                                            ) : (
                                                <input
                                                    type="date"
                                                    value={customDate}
                                                    onChange={(e) => setCustomDate(e.target.value)}
                                                    className="w-full pl-11 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none"
                                                />
                                            )}
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">Start Time</label>
                                        <div className="relative">
                                            <Clock className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                                            <input
                                                type="time"
                                                value={customTime}
                                                onChange={(e) => setCustomTime(e.target.value)}
                                                className="w-full pl-11 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none"
                                            />
                                        </div>
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">Est. Cost / Person</label>
                                    <div className="relative">
                                        <DollarSign className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                                        <input
                                            type="number"
                                            value={customCost}
                                            onChange={(e) => setCustomCost(e.target.value)}
                                            placeholder="0.00"
                                            className="w-full pl-11 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                                        />
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">Website / Ticket URL (optional)</label>
                                    <div className="relative">
                                        <Globe className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                                        <input
                                            type="url"
                                            value={customUrl}
                                            onChange={(e) => setCustomUrl(e.target.value)}
                                            placeholder="https://example.com"
                                            className="w-full pl-11 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-sm"
                                        />
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">Venmo Link / Username (optional)</label>
                                    <div className="relative">
                                        <DollarSign className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 opacity-50" />
                                        <input
                                            type="text"
                                            value={customVenmoLink}
                                            onChange={(e) => setCustomVenmoLink(e.target.value)}
                                            placeholder="e.g. Kyle-Beggan"
                                            className="w-full pl-11 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-sm"
                                        />
                                    </div>
                                </div>
                            </div>
                        </form>
                    ) : (
                        <div className="space-y-6">
                            {subView === 'categories' && (
                                <div className="space-y-6">
                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                                        {gpsActivities.map((act, idx) => (
                                            <button
                                                key={idx}
                                                onClick={() => {
                                                    setSelectedCategory(act)
                                                    setSearchRefinement('')
                                                    setActiveRefinement('')
                                                    setDeliveryOnly(false)
                                                    void handleSearch(act.name, '', null, false)
                                                }}
                                                className="p-4 rounded-xl border border-gray-200 bg-white hover:border-indigo-500 hover:bg-indigo-50 text-center transition-all group"
                                            >
                                                <div className="h-10 w-10 bg-indigo-100 rounded-full flex items-center justify-center mx-auto mb-2 text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
                                                    <Search className="h-5 w-5" />
                                                </div>
                                                <span className="text-xs font-bold text-gray-900 line-clamp-1">{act.name}</span>
                                            </button>
                                        ))}
                                        <button
                                            onClick={() => setSubView('create_category')}
                                            className="p-4 rounded-xl border-2 border-dashed border-gray-200 bg-gray-50/50 hover:border-indigo-500 hover:bg-indigo-50 text-center transition-all group"
                                        >
                                            <div className="h-10 w-10 bg-white rounded-full flex items-center justify-center mx-auto mb-2 text-indigo-400 group-hover:bg-indigo-600 group-hover:text-white transition-colors border border-gray-200 shadow-sm">
                                                <Plus className="h-5 w-5" />
                                            </div>
                                            <span className="text-xs font-bold text-indigo-600">New Category</span>
                                        </button>
                                    </div>
                                </div>
                            )}

                            {subView === 'create_category' && (
                                <form onSubmit={handleCreateCategory} className="space-y-6 animate-in slide-in-from-right-4 duration-200">
                                    <button
                                        type="button"
                                        onClick={() => setSubView('categories')}
                                        className="text-xs font-bold text-gray-500 hover:text-indigo-600 flex items-center gap-1"
                                    >
                                        ← Back to categories
                                    </button>
                                    <div className="space-y-4">
                                        <div>
                                            <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">Category Name</label>
                                            <input
                                                type="text"
                                                required
                                                value={newCategoryName}
                                                onChange={(e) => setNewCategoryName(e.target.value)}
                                                placeholder="e.g. Rooftop Bar"
                                                className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                                            />
                                        </div>
                                        <div className="flex items-center gap-3 p-4 bg-indigo-50 rounded-xl border border-indigo-100">
                                            <div className="flex-1">
                                                <label className="text-sm font-bold text-gray-900">Requires GPS Search?</label>
                                                <p className="text-xs text-gray-500">Enables searching for places by name.</p>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setNewCategoryRequiresGps(!newCategoryRequiresGps)}
                                                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none ${newCategoryRequiresGps ? 'bg-indigo-600' : 'bg-gray-200'}`}
                                            >
                                                <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${newCategoryRequiresGps ? 'translate-x-6' : 'translate-x-1'}`} />
                                            </button>
                                        </div>
                                        <button
                                            type="submit"
                                            disabled={isCreatingCategory || !newCategoryName.trim()}
                                            className="w-full py-3 bg-indigo-600 text-white font-bold rounded-xl shadow-lg hover:bg-indigo-700 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
                                        >
                                            {isCreatingCategory ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                                            Add Category
                                        </button>
                                    </div>
                                </form>
                            )}

                            {subView === 'search' && (
                                <div className="space-y-4">
                                    <button
                                        onClick={() => {
                                            setSubView('categories')
                                            setSearchRefinement('')
                                            setActiveRefinement('')
                                        }}
                                        className="text-xs font-bold text-indigo-600 hover:underline flex items-center gap-1"
                                    >
                                        ← Back to categories
                                    </button>

                                    {/* Refine Search Bar */}
                                    <div className="space-y-2.5 bg-gray-50/80 border border-gray-200/80 rounded-2xl p-3">
                                        <form
                                            onSubmit={(e) => {
                                                e.preventDefault()
                                                if (!selectedCategory) return
                                                void triggerHaptic('light')
                                                void handleSearch(selectedCategory.name, searchRefinement)
                                            }}
                                            className="flex items-center gap-2"
                                        >
                                            <div className="relative flex-1 min-w-0">
                                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" />
                                                <input
                                                    type="text"
                                                    value={searchRefinement}
                                                    onChange={(e) => setSearchRefinement(e.target.value)}
                                                    placeholder={
                                                        isRestaurantCategory(selectedCategory?.name)
                                                            ? 'Refine (e.g. Chinese, seafood, outdoor seating)...'
                                                            : `Refine ${selectedCategory?.name || 'search'} (optional)...`
                                                    }
                                                    className="w-full pl-9 pr-8 py-2 bg-white border border-gray-200 rounded-xl text-base sm:text-sm text-gray-900 placeholder:text-gray-400 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
                                                />
                                                {searchRefinement && (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setSearchRefinement('')
                                                            if (selectedCategory && activeRefinement) {
                                                                void handleSearch(selectedCategory.name, '')
                                                            }
                                                        }}
                                                        aria-label="Clear search filter"
                                                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600 rounded-full"
                                                    >
                                                        <X className="h-3.5 w-3.5" />
                                                    </button>
                                                )}
                                            </div>
                                            <button
                                                type="submit"
                                                disabled={loading || !selectedCategory}
                                                className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 transition-colors"
                                            >
                                                Search
                                            </button>
                                        </form>

                                        {isRestaurantCategory(selectedCategory?.name) && (
                                            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                                                <button
                                                    type="button"
                                                    disabled={loading || !selectedCategory}
                                                    onClick={() => {
                                                        if (!selectedCategory) return
                                                        void triggerHaptic('light')
                                                        const nextDelivery = !deliveryOnly
                                                        setDeliveryOnly(nextDelivery)
                                                        void handleSearch(selectedCategory.name, searchRefinement, null, nextDelivery)
                                                    }}
                                                    className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold border transition-colors ${
                                                        deliveryOnly
                                                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                                            : 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                                                    }`}
                                                >
                                                    <Truck className="h-3.5 w-3.5 shrink-0" />
                                                    <span>Delivery</span>
                                                </button>
                                                <span className="h-4 w-px bg-gray-200 shrink-0" aria-hidden="true" />
                                                {RESTAURANT_CUISINE_CHIPS.map((cuisine) => {
                                                    const isActive =
                                                        activeRefinement.toLowerCase() === cuisine.toLowerCase()
                                                    return (
                                                        <button
                                                            key={cuisine}
                                                            type="button"
                                                            disabled={loading || !selectedCategory}
                                                            onClick={() => {
                                                                if (!selectedCategory) return
                                                                void triggerHaptic('light')
                                                                const next = isActive ? '' : cuisine
                                                                setSearchRefinement(next)
                                                                void handleSearch(selectedCategory.name, next, null, deliveryOnly)
                                                            }}
                                                            className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold border transition-colors ${
                                                                isActive
                                                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                                                    : 'bg-white text-gray-700 border-gray-200 hover:border-indigo-300 hover:text-indigo-700'
                                                            }`}
                                                        >
                                                            {cuisine}
                                                        </button>
                                                    )
                                                })}
                                            </div>
                                        )}
                                    </div>

                                    <h3 className="text-sm font-bold text-gray-900 flex items-center gap-1.5 flex-wrap">
                                        <span>Results for</span>
                                        <span className="text-indigo-600">
                                            {activeRefinement
                                                ? `${activeRefinement} ${selectedCategory?.name || ''}`
                                                : selectedCategory?.name}
                                            {deliveryOnly ? ' (Delivery)' : ''}
                                        </span>
                                        {locationName && (
                                            <span className="text-xs font-medium text-gray-400">
                                                near {locationName}
                                            </span>
                                        )}
                                    </h3>

                                    {loading && places.length === 0 ? (
                                        <div className="flex flex-col items-center justify-center py-12 text-gray-400">
                                            <Loader2 className="h-8 w-8 animate-spin text-indigo-600 mb-2" />
                                            <p className="text-sm">Finding best spots...</p>
                                        </div>
                                    ) : error ? (
                                        <div className="flex flex-col items-center justify-center py-8 text-center max-w-sm mx-auto space-y-4">
                                            <div className="p-3 bg-red-50 text-red-500 rounded-full animate-pulse">
                                                <MapPin className="h-6 w-6" />
                                            </div>
                                            <h4 className="text-sm font-bold text-gray-900">Google Places API Error</h4>
                                            <p className="text-xs text-gray-600 leading-relaxed bg-red-50/50 p-3 rounded-lg border border-red-100">{error}</p>
                                            {error.toLowerCase().includes('billing') && (
                                                <a 
                                                    href="https://console.cloud.google.com/project/_/billing/enable" 
                                                    target="_blank" 
                                                    rel="noopener noreferrer"
                                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-all shadow-sm"
                                                >
                                                    Enable Billing <ExternalLink className="h-3.5 w-3.5" />
                                                </a>
                                            )}
                                            <button
                                                onClick={() => void handleSearch(selectedCategory?.name || '', searchRefinement)}
                                                className="text-xs font-bold text-indigo-600 hover:text-indigo-700 bg-indigo-50 px-4 py-2 rounded-full border border-indigo-100 hover:shadow-sm transition-all"
                                            >
                                                Try again
                                            </button>
                                        </div>
                                    ) : (
                                        <div className="space-y-3">
                                            {places.map((place) => (
                                                <button
                                                    key={place.id}
                                                    onClick={() => {
                                                        setSelectedPlace(place)
                                                        setCustomUrl(place.websiteUri || '')
                                                        setSubView('schedule')
                                                    }}
                                                    className="w-full flex items-start gap-3.5 p-4 rounded-xl border border-gray-100 bg-gray-50 hover:bg-white hover:border-indigo-200 hover:shadow-md transition-all text-left group"
                                                >
                                                    <div className="h-10 w-10 bg-white rounded-lg flex items-center justify-center text-indigo-600 shadow-sm flex-shrink-0 group-hover:scale-110 transition-transform">
                                                        <Navigation className="h-5 w-5" />
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex items-center justify-between gap-2">
                                                            <h4 className="text-sm font-bold text-gray-900 truncate">{place.displayName.text}</h4>
                                                            {place.rating && (
                                                                <span className="shrink-0 inline-flex items-center gap-0.5 rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-bold text-amber-700">
                                                                    <Star className="h-3 w-3 text-amber-500 fill-amber-500" />
                                                                    {place.rating}
                                                                    {place.userRatingCount ? ` (${place.userRatingCount})` : ''}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <p className="text-xs text-gray-500 truncate mt-0.5">{place.formattedAddress}</p>
                                                        {(typeof place.distanceMiles === 'number' || place.delivery) && (
                                                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                                                {typeof place.distanceMiles === 'number' && (
                                                                    <span
                                                                        title={originLabel ? `Distance from ${originLabel}` : undefined}
                                                                        className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700 tabular-nums"
                                                                    >
                                                                        <MapPin className="h-3 w-3 shrink-0" />
                                                                        {place.distanceMiles.toFixed(1)} mi
                                                                    </span>
                                                                )}
                                                                {place.delivery && (
                                                                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 border border-emerald-200/80">
                                                                        <Truck className="h-3 w-3 shrink-0" />
                                                                        Delivery
                                                                    </span>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                    <div className="self-center">
                                                        <Plus className="h-5 w-5 text-indigo-200 group-hover:text-indigo-600 transition-colors" />
                                                    </div>
                                                </button>
                                            ))}
                                            {places.length === 0 && !loading && (
                                                <div className="text-center py-10 text-gray-500 text-sm">
                                                    No spots found nearby. Try a different search term or clear your filter.
                                                </div>
                                            )}
                                            {loading && places.length > 0 && (
                                                <div className="flex items-center justify-center py-4 text-gray-400 gap-2 text-xs">
                                                    <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                                                    Loading more spots...
                                                </div>
                                            )}
                                            {!loading && nextPageToken && selectedCategory && (
                                                <div className="pt-2 flex justify-center">
                                                    <button
                                                        type="button"
                                                        onClick={() => void handleSearch(selectedCategory.name, activeRefinement, nextPageToken)}
                                                        className="inline-flex items-center gap-1.5 rounded-full bg-white border border-indigo-200 px-4 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-50 transition-colors"
                                                    >
                                                        <Plus className="h-3.5 w-3.5" />
                                                        Find More Results
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            {subView === 'schedule' && selectedPlace && (
                                <div className="space-y-6">
                                    <div className="flex items-center gap-3 p-4 bg-indigo-50 rounded-2xl border border-indigo-100">
                                        <div className="h-12 w-12 bg-indigo-600 text-white rounded-xl flex items-center justify-center shadow-md">
                                            <Navigation className="h-6 w-6" />
                                        </div>
                                        <div>
                                            <h3 className="font-bold text-gray-900">{selectedPlace.displayName.text}</h3>
                                            <p className="text-xs text-indigo-600">{selectedPlace.formattedAddress}</p>
                                        </div>
                                        <button onClick={() => setSubView('search')} className="ml-auto text-xs font-bold text-indigo-600 hover:underline">Change</button>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-left">
                                        <div>
                                            <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">Date</label>
                                            <div className="relative">
                                                <Calendar className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                                                <select
                                                    value={customDate}
                                                    onChange={(e) => setCustomDate(e.target.value)}
                                                    className="w-full pl-11 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none appearance-none cursor-pointer text-sm"
                                                >
                                                    {dateOptions.map((d) => (
                                                        <option key={d.toISOString()} value={format(d, 'yyyy-MM-dd')}>
                                                            {format(d, 'ccc, MMM d')}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                        </div>
                                        <div>
                                            <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">Time</label>
                                            <div className="relative">
                                                <Clock className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                                                <input
                                                    type="time"
                                                    value={customTime}
                                                    onChange={(e) => setCustomTime(e.target.value)}
                                                    className="w-full pl-11 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                                                />
                                            </div>
                                        </div>
                                    </div>

                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">Est. Cost / Person</label>
                                        <div className="relative">
                                            <DollarSign className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                                            <input
                                                type="number"
                                                value={customCost}
                                                onChange={(e) => setCustomCost(e.target.value)}
                                                placeholder="0.00"
                                                className="w-full pl-11 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">Website / Ticket URL (optional)</label>
                                        <div className="relative">
                                            <Globe className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                                            <input
                                                type="url"
                                                value={customUrl}
                                                onChange={(e) => setCustomUrl(e.target.value)}
                                                placeholder="https://example.com"
                                                className="w-full pl-11 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                                            />
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">Venmo Link / Username (optional)</label>
                                        <div className="relative">
                                            <DollarSign className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 opacity-50" />
                                            <input
                                                type="text"
                                                value={customVenmoLink}
                                                onChange={(e) => setCustomVenmoLink(e.target.value)}
                                                placeholder="e.g. Kyle-Beggan"
                                                className="w-full pl-11 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                                            />
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="px-4 sm:px-6 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:py-5 border-t border-gray-100 bg-gray-50/50 flex gap-3 shrink-0">
                    <button
                        onClick={onClose}
                        className="flex-1 py-3 text-sm font-bold text-gray-600 hover:text-gray-900 rounded-xl bg-white border border-gray-200 transition-colors"
                    >
                        Cancel
                    </button>
                    <button
                        onClick={() => handleSubmit()}
                        disabled={isSubmitting || (activeTab === 'custom' && !customTitle) || (activeTab === 'find' && (subView !== 'schedule' && subView !== 'create_category')) || (subView === 'create_category')}
                        className="flex-[2] py-3 bg-indigo-600 text-white text-sm font-bold rounded-xl shadow-lg hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2"
                    >
                        {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                        {initialActivityData ? (typeof initialActivityData.index === 'number' ? 'Save Changes' : 'Add to Agenda') : 'Add to Agenda'}
                    </button>
                </div>
            </div>
        </div>
    )
}
