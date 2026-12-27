'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Search, Upload, Loader2, Image as ImageIcon, Check, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { createClient } from '@/utils/supabase/client'
import { compressImageFile } from '@/lib/mobile-utils'
import { triggerHaptic } from '@/lib/native'

interface ImageResult {
    id: string
    url: string
    thumbUrl: string
    title: string
    source: string
}

interface TripHeaderImageModalProps {
    isOpen: boolean
    onClose: () => void
    onSelect: (imageUrl: string) => void
    userId: string
    suggestedQuery?: string
    currentUrl?: string
}

const THEME_CHIPS = [
    'Beach Sunset',
    'Mountains',
    'City Skyline',
    'Golf Course',
    'Ski Resort',
    'Lake View',
    'Tropical Island',
    'Road Trip',
    'Vineyard',
]

export default function TripHeaderImageModal({
    isOpen,
    onClose,
    onSelect,
    userId,
    suggestedQuery = '',
    currentUrl = '',
}: TripHeaderImageModalProps) {
    const [activeTab, setActiveTab] = useState<'find' | 'upload'>('find')
    const [query, setQuery] = useState(suggestedQuery)
    const [images, setImages] = useState<ImageResult[]>([])
    const [searching, setSearching] = useState(false)
    const [hasSearched, setHasSearched] = useState(false)
    const [uploading, setUploading] = useState(false)
    const fileInputRef = useRef<HTMLInputElement>(null)

    const runSearch = useCallback(async (searchText: string) => {
        const trimmed = searchText.trim()
        if (!trimmed) return

        setSearching(true)
        setHasSearched(true)
        try {
            const res = await fetch(`/api/images/search?q=${encodeURIComponent(trimmed)}`)
            const data = await res.json()
            if (!res.ok) {
                throw new Error(data.error || 'Failed to search images')
            }
            setImages((data.images || []) as ImageResult[])
        } catch (err: unknown) {
            toast.error(err instanceof Error ? err.message : 'Failed to search images')
            setImages([])
        } finally {
            setSearching(false)
        }
    }, [])

    useEffect(() => {
        if (!isOpen) return
        const initial = suggestedQuery.trim()
        setQuery(initial)
        if (initial) {
            void runSearch(initial)
        } else {
            void runSearch('Scenic travel destination')
        }
    }, [isOpen, suggestedQuery, runSearch])

    const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const rawFile = event.target.files?.[0]
        if (!rawFile) return

        setUploading(true)
        try {
            const file = await compressImageFile(rawFile, { maxDimension: 1920, quality: 0.84 })
            const fileExt = file.name.split('.').pop() || 'jpg'
            const filePath = `trip-headers/${userId}/${crypto.randomUUID()}.${fileExt}`

            const supabase = createClient()
            const { error: uploadError } = await supabase.storage
                .from('activity-photos')
                .upload(filePath, file, { contentType: file.type || 'image/jpeg' })

            if (uploadError) throw uploadError

            const { data } = supabase.storage.from('activity-photos').getPublicUrl(filePath)
            if (!data?.publicUrl) {
                throw new Error('Could not retrieve uploaded image URL')
            }

            void triggerHaptic('success')
            toast.success('Header image uploaded!')
            onSelect(data.publicUrl)
            onClose()
        } catch (err: unknown) {
            console.error('Header image upload error:', err)
            toast.error(err instanceof Error ? err.message : 'Failed to upload image')
        } finally {
            setUploading(false)
            if (fileInputRef.current) fileInputRef.current.value = ''
        }
    }

    if (!isOpen || typeof document === 'undefined') return null

    return createPortal(
        <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-0 sm:p-6">
            {/* Backdrop */}
            <div
                className="absolute inset-0 bg-gray-900/60 backdrop-blur-sm transition-opacity"
                onClick={onClose}
            />

            {/* Bottom Sheet (mobile) / Centered Dialog (desktop) */}
            <div className="relative bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl w-full sm:max-w-2xl h-[88dvh] sm:h-[640px] max-h-[92dvh] flex flex-col overflow-hidden ring-1 ring-black/5 overscroll-contain animate-in fade-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200">
                {/* Mobile Drag Handle */}
                <div className="flex justify-center pt-2.5 pb-1 sm:hidden shrink-0">
                    <div className="h-1 w-10 rounded-full bg-gray-300" />
                </div>

                {/* Header */}
                <div className="px-4 sm:px-6 py-3 sm:py-4 border-b border-gray-100 flex items-center justify-between gap-2 shrink-0">
                    <div>
                        <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                            <Sparkles className="h-5 w-5 text-indigo-600" />
                            Choose Header Image
                        </h2>
                        <p className="text-xs text-gray-500 mt-0.5">
                            Find a scenic destination photo or upload one from your device.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close"
                        className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-colors"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {/* Segmented Tabs */}
                <div className="px-4 sm:px-6 py-3 border-b border-gray-100 bg-gray-50/50 shrink-0">
                    <div role="tablist" className="grid grid-cols-2 p-1 bg-gray-100 rounded-xl">
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'find'}
                            onClick={() => setActiveTab('find')}
                            className={`min-h-[38px] py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all flex items-center justify-center gap-1.5 ${
                                activeTab === 'find'
                                    ? 'bg-white text-indigo-600 shadow-sm'
                                    : 'text-gray-600 hover:text-gray-900'
                            }`}
                        >
                            <Search className="h-4 w-4" />
                            Find Image
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'upload'}
                            onClick={() => setActiveTab('upload')}
                            className={`min-h-[38px] py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all flex items-center justify-center gap-1.5 ${
                                activeTab === 'upload'
                                    ? 'bg-white text-indigo-600 shadow-sm'
                                    : 'text-gray-600 hover:text-gray-900'
                            }`}
                        >
                            <Upload className="h-4 w-4" />
                            Upload Your Own
                        </button>
                    </div>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6">
                    {activeTab === 'find' ? (
                        <div className="space-y-4">
                            <div className="flex gap-2">
                                <div className="relative flex-1 min-w-0">
                                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                                    <input
                                        type="text"
                                        value={query}
                                        onChange={(e) => setQuery(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault()
                                                void runSearch(query)
                                            }
                                        }}
                                        placeholder="Search destination (e.g. Austin TX, Beach, Alps)..."
                                        className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-gray-200 bg-gray-50 text-base sm:text-sm focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 outline-none"
                                    />
                                </div>
                                <button
                                    type="button"
                                    onClick={() => void runSearch(query)}
                                    disabled={searching || !query.trim()}
                                    className="px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-xs sm:text-sm font-bold hover:bg-indigo-700 disabled:opacity-50 shrink-0"
                                >
                                    Search
                                </button>
                            </div>

                            {/* Quick Theme Chips */}
                            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                                {THEME_CHIPS.map((chip) => (
                                    <button
                                        key={chip}
                                        type="button"
                                        onClick={() => {
                                            setQuery(chip)
                                            void runSearch(chip)
                                        }}
                                        className="shrink-0 rounded-full bg-gray-100 hover:bg-indigo-50 hover:text-indigo-700 px-3 py-1.5 text-xs font-semibold text-gray-700 transition-colors"
                                    >
                                        {chip}
                                    </button>
                                ))}
                            </div>

                            {/* Results Grid */}
                            {searching ? (
                                <div className="flex flex-col items-center justify-center py-16 text-gray-400 gap-2">
                                    <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
                                    <p className="text-xs font-medium">Finding scenic photos...</p>
                                </div>
                            ) : images.length > 0 ? (
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                                    {images.map((img) => {
                                        const isSelected = currentUrl === img.url
                                        return (
                                            <button
                                                key={img.id}
                                                type="button"
                                                onClick={() => {
                                                    void triggerHaptic('success')
                                                    onSelect(img.url)
                                                    onClose()
                                                }}
                                                className={`group relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-gray-100 text-left ring-2 transition-all active:scale-[0.98] ${
                                                    isSelected
                                                        ? 'ring-indigo-600 shadow-md'
                                                        : 'ring-transparent hover:ring-indigo-400'
                                                }`}
                                            >
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                <img
                                                    src={img.thumbUrl}
                                                    alt={img.title}
                                                    loading="lazy"
                                                    decoding="async"
                                                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                                                />
                                                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-2.5 py-2">
                                                    <p className="text-[11px] font-semibold text-white truncate">
                                                        {img.title}
                                                    </p>
                                                </div>
                                                {isSelected && (
                                                    <div className="absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-white shadow">
                                                        <Check className="h-3.5 w-3.5" />
                                                    </div>
                                                )}
                                            </button>
                                        )
                                    })}
                                </div>
                            ) : hasSearched ? (
                                <div className="flex flex-col items-center justify-center py-14 text-center bg-gray-50 rounded-2xl border border-dashed border-gray-200 px-4">
                                    <ImageIcon className="h-10 w-10 text-gray-300 mb-2" />
                                    <p className="text-sm font-bold text-gray-800">No photos found for &quot;{query}&quot;</p>
                                    <p className="text-xs text-gray-500 mt-1">
                                        Try a broader city/region name, tap a theme above, or upload your own photo.
                                    </p>
                                </div>
                            ) : null}
                        </div>
                    ) : (
                        <div className="flex flex-col items-center justify-center py-10 px-6 text-center bg-gray-50 rounded-2xl border-2 border-dashed border-gray-200">
                            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 mb-4">
                                {uploading ? (
                                    <Loader2 className="h-7 w-7 animate-spin" />
                                ) : (
                                    <Upload className="h-7 w-7" />
                                )}
                            </div>
                            <h3 className="text-base font-bold text-gray-900">
                                {uploading ? 'Uploading your photo...' : 'Upload a custom header photo'}
                            </h3>
                            <p className="text-xs sm:text-sm text-gray-500 mt-1 max-w-sm">
                                Choose a landscape photo from your camera roll or computer. We&apos;ll optimize it automatically.
                            </p>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept="image/*"
                                onChange={handleFileUpload}
                                className="hidden"
                            />
                            <button
                                type="button"
                                disabled={uploading}
                                onClick={() => fileInputRef.current?.click()}
                                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 transition-all"
                            >
                                {uploading ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                    <Upload className="h-4 w-4" />
                                )}
                                {uploading ? 'Uploading...' : 'Select Photo'}
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>,
        document.body
    )
}
