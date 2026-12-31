'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Image from 'next/image'
import {
    Filter,
    ImageIcon,
    Camera,
    X,
    ChevronLeft,
    ChevronRight,
    Share2,
    Download,
    CheckSquare,
    Check,
    Loader2,
    Play,
    Film,
} from 'lucide-react'
import { toast } from 'sonner'
import { triggerHaptic } from '@/lib/native'
import { isVideoUrl, savePhotosToDevice, shareContent } from '@/lib/mobile-utils'
import { useModalViewportLock } from '@/hooks/useModalViewportLock'

interface Photo {
    url: string
    activityName: string
}

interface TripPhotosSectionProps {
    photos: Photo[]
}

export default function TripPhotosSection({ photos }: TripPhotosSectionProps) {
    const [filter, setFilter] = useState('all')
    const [lightboxIdx, setLightboxIdx] = useState<number | null>(null)
    const [selectMode, setSelectMode] = useState(false)
    const [selectedUrls, setSelectedUrls] = useState<Set<string>>(new Set())
    const [saving, setSaving] = useState(false)
    const touchStartX = useRef<number | null>(null)

    useModalViewportLock(lightboxIdx !== null)

    const activityCounts = useMemo(() => {
        const counts = new Map<string, number>()
        for (const p of photos) {
            counts.set(p.activityName, (counts.get(p.activityName) || 0) + 1)
        }
        return Array.from(counts.entries()).sort(([a], [b]) => a.localeCompare(b))
    }, [photos])

    const filteredPhotos = useMemo(
        () => (filter === 'all' ? photos : photos.filter((p) => p.activityName === filter)),
        [photos, filter]
    )

    const activePhoto = lightboxIdx !== null ? filteredPhotos[lightboxIdx] : null

    const goPrev = () => {
        if (lightboxIdx === null || filteredPhotos.length <= 1) return
        void triggerHaptic('light')
        setLightboxIdx((lightboxIdx - 1 + filteredPhotos.length) % filteredPhotos.length)
    }

    const goNext = () => {
        if (lightboxIdx === null || filteredPhotos.length <= 1) return
        void triggerHaptic('light')
        setLightboxIdx((lightboxIdx + 1) % filteredPhotos.length)
    }

    useEffect(() => {
        if (lightboxIdx === null) return
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setLightboxIdx(null)
            if (e.key === 'ArrowLeft') {
                setLightboxIdx((prev) =>
                    prev === null ? null : (prev - 1 + filteredPhotos.length) % filteredPhotos.length
                )
            }
            if (e.key === 'ArrowRight') {
                setLightboxIdx((prev) =>
                    prev === null ? null : (prev + 1) % filteredPhotos.length
                )
            }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [lightboxIdx, filteredPhotos.length])

    const toggleSelectPhoto = (url: string) => {
        void triggerHaptic('light')
        setSelectedUrls((prev) => {
            const next = new Set(prev)
            if (next.has(url)) {
                next.delete(url)
            } else {
                next.add(url)
            }
            return next
        })
    }

    const exitSelectMode = () => {
        setSelectMode(false)
        setSelectedUrls(new Set())
    }

    const handleToggleSelectAll = () => {
        void triggerHaptic('light')
        const allFilteredSelected =
            filteredPhotos.length > 0 && filteredPhotos.every((p) => selectedUrls.has(p.url))
        if (allFilteredSelected) {
            setSelectedUrls(new Set())
        } else {
            setSelectedUrls(new Set(filteredPhotos.map((p) => p.url)))
        }
    }

    const performSave = async (targetPhotos: Photo[]) => {
        if (saving || targetPhotos.length === 0) return
        void triggerHaptic('light')
        setSaving(true)
        try {
            const result = await savePhotosToDevice(
                targetPhotos.map((p) => ({ url: p.url, label: p.activityName }))
            )
            if (result.status === 'downloaded') {
                void triggerHaptic('success')
                toast.success(
                    result.count === 1
                        ? 'Saved to your device!'
                        : `${result.count} items saved to your device!`
                )
                if (selectMode) exitSelectMode()
            } else if (result.status === 'shared') {
                void triggerHaptic('success')
                if (selectMode) exitSelectMode()
            } else if (result.status === 'error') {
                toast.error('Unable to save right now. Please try again.')
            }
        } finally {
            setSaving(false)
        }
    }

    const handleSaveSelected = async () => {
        const chosen = filteredPhotos.filter((p) => selectedUrls.has(p.url))
        await performSave(chosen)
    }

    const handleSharePhoto = async () => {
        if (!activePhoto) return
        void triggerHaptic('light')
        const res = await shareContent({
            title: activePhoto.activityName,
            text: `Trip photo from ${activePhoto.activityName}`,
            url: activePhoto.url,
        })
        if (res === 'copied') {
            void triggerHaptic('success')
            toast.success('Photo link copied!')
        }
    }

    const selectedCount = filteredPhotos.filter((p) => selectedUrls.has(p.url)).length
    const allFilteredSelected = filteredPhotos.length > 0 && selectedCount === filteredPhotos.length

    return (
        <div className="space-y-4 sm:space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-1">
                <div className="flex items-center justify-between sm:justify-start gap-3">
                    <div className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                        <Filter className="w-4 h-4 text-indigo-500" />
                        <span>Filter by Activity</span>
                    </div>

                    {filteredPhotos.length > 0 && !selectMode && (
                        <button
                            type="button"
                            onClick={() => {
                                void triggerHaptic('light')
                                setSelectMode(true)
                                setSelectedUrls(new Set())
                            }}
                            className="sm:hidden inline-flex items-center gap-1.5 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 border border-indigo-200 hover:bg-indigo-100 transition-colors"
                        >
                            <CheckSquare className="w-3.5 h-3.5" />
                            Select to Save
                        </button>
                    )}
                </div>

                <div className="flex items-center gap-2">
                    <select
                        value={filter}
                        onChange={(e) => {
                            setFilter(e.target.value)
                            setLightboxIdx(null)
                            setSelectedUrls(new Set())
                        }}
                        className="block w-full sm:w-72 rounded-xl border-gray-200 text-sm font-medium focus:border-indigo-500 focus:ring-indigo-500 bg-gray-50/50 transition-all cursor-pointer"
                    >
                        <option value="all">All Photos &amp; Videos ({photos.length})</option>
                        {activityCounts.map(([act, count]) => (
                            <option key={act} value={act}>
                                {act} ({count})
                            </option>
                        ))}
                    </select>

                    {filteredPhotos.length > 0 && !selectMode && (
                        <button
                            type="button"
                            onClick={() => {
                                void triggerHaptic('light')
                                setSelectMode(true)
                                setSelectedUrls(new Set())
                            }}
                            className="hidden sm:inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-700 border border-indigo-200 hover:bg-indigo-100 transition-colors whitespace-nowrap"
                        >
                            <CheckSquare className="w-3.5 h-3.5" />
                            Select to Save
                        </button>
                    )}
                </div>
            </div>

            {/* Multi-Select Action Bar */}
            {selectMode && filteredPhotos.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-indigo-50/90 border border-indigo-200 px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handleToggleSelectAll}
                            className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-indigo-700 border border-indigo-200 hover:bg-indigo-100/50 transition-colors"
                        >
                            {allFilteredSelected ? 'Deselect All' : `Select All (${filteredPhotos.length})`}
                        </button>
                        <span className="text-xs font-semibold text-indigo-900">
                            {selectedCount} selected
                        </span>
                    </div>

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => void handleSaveSelected()}
                            disabled={selectedCount === 0 || saving}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                        >
                            {saving ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                                <Download className="w-3.5 h-3.5" />
                            )}
                            <span>
                                {saving
                                    ? 'Preparing...'
                                    : selectedCount > 0
                                      ? `Save (${selectedCount})`
                                      : 'Save'}
                            </span>
                        </button>
                        <button
                            type="button"
                            onClick={exitSelectMode}
                            disabled={saving}
                            className="rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 border border-gray-200 hover:bg-gray-50 transition-colors"
                        >
                            Cancel
                        </button>
                    </div>
                </div>
            )}

            {filteredPhotos.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-4">
                    {filteredPhotos.map((photo, idx) => {
                        const isSelected = selectedUrls.has(photo.url)
                        const isVid = isVideoUrl(photo.url)
                        return (
                            <div
                                key={`${photo.url}-${idx}`}
                                className={`group relative aspect-square rounded-2xl overflow-hidden bg-gray-900 shadow-sm transition-all duration-300 ${
                                    selectMode && isSelected
                                        ? 'ring-3 ring-indigo-600 ring-offset-2 scale-[0.98]'
                                        : 'ring-1 ring-black/5 hover:shadow-xl'
                                }`}
                            >
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (selectMode) {
                                            toggleSelectPhoto(photo.url)
                                        } else {
                                            void triggerHaptic('light')
                                            setLightboxIdx(idx)
                                        }
                                    }}
                                    className="relative w-full h-full text-left cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                >
                                    {isVid ? (
                                        <>
                                            <video
                                                src={`${photo.url}#t=0.1`}
                                                muted
                                                playsInline
                                                preload="metadata"
                                                className="h-full w-full object-cover"
                                            />
                                            <div className="absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/30 transition-colors">
                                                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/65 backdrop-blur-sm text-white shadow-lg ring-2 ring-white/80">
                                                    <Play className="w-5 h-5 fill-white ml-0.5" />
                                                </span>
                                            </div>
                                            <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/65 backdrop-blur-sm px-2 py-0.5 text-[10px] font-bold text-white">
                                                <Film className="w-3 h-3" />
                                                Video
                                            </span>
                                        </>
                                    ) : (
                                        <Image
                                            src={photo.url}
                                            alt={photo.activityName}
                                            fill
                                            sizes="(max-width: 640px) 50vw, (max-width: 768px) 33vw, (max-width: 1024px) 25vw, (max-width: 1280px) 20vw, 17vw"
                                            className="object-cover transition-transform group-hover:scale-105 duration-500"
                                        />
                                    )}
                                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-end p-3.5 pointer-events-none">
                                        <div className="flex items-center gap-1.5 mb-0.5">
                                            {isVid ? (
                                                <Film className="w-3 h-3 text-indigo-300" />
                                            ) : (
                                                <Camera className="w-3 h-3 text-indigo-300" />
                                            )}
                                            <span className="text-[10px] font-bold text-indigo-200 uppercase tracking-widest">
                                                {isVid ? 'Video' : 'Activity'}
                                            </span>
                                        </div>
                                        <p className="text-xs sm:text-sm font-bold text-white tracking-tight line-clamp-2 leading-tight">
                                            {photo.activityName}
                                        </p>
                                    </div>
                                </button>

                                {selectMode ? (
                                    <button
                                        type="button"
                                        onClick={() => toggleSelectPhoto(photo.url)}
                                        aria-label={isSelected ? 'Deselect photo' : 'Select photo'}
                                        className={`absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full border-2 shadow-sm transition-all ${
                                            isSelected
                                                ? 'bg-indigo-600 border-white text-white'
                                                : 'bg-black/45 border-white/90 text-transparent hover:bg-black/60'
                                        }`}
                                    >
                                        <Check className="w-4 h-4 stroke-[3]" />
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation()
                                            void performSave([photo])
                                        }}
                                        disabled={saving}
                                        aria-label="Save photo to device"
                                        title="Save photo"
                                        className="absolute top-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 backdrop-blur-md text-white hover:bg-indigo-600 transition-colors shadow-sm"
                                    >
                                        <Download className="w-4 h-4" />
                                    </button>
                                )}
                            </div>
                        )
                    })}
                </div>
            ) : (
                <div className="flex flex-col items-center justify-center py-20 text-center bg-gray-50/50 rounded-3xl border-2 border-dashed border-gray-200">
                    <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4">
                        <ImageIcon className="w-8 h-8 text-gray-300" />
                    </div>
                    <h3 className="text-gray-900 font-bold text-lg">No photos found</h3>
                    <p className="text-sm text-gray-500 mt-2 max-w-xs mx-auto">
                        {filter === 'all'
                            ? "This trip doesn't have any photos yet. Start adding some to your activities!"
                            : `No photos found for "${filter}".`}
                    </p>
                </div>
            )}

            {/* Portaled Swipeable Full-Screen Lightbox */}
            {activePhoto && lightboxIdx !== null && typeof document !== 'undefined' &&
                createPortal(
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label={activePhoto.activityName}
                        style={{
                            paddingTop: 'env(safe-area-inset-top)',
                            paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
                        }}
                        className="fixed inset-0 z-[140] bg-black/95 flex flex-col justify-between"
                        onTouchStart={(e) => {
                            touchStartX.current = e.touches[0]?.clientX ?? null
                        }}
                        onTouchEnd={(e) => {
                            if (touchStartX.current === null) return
                            const endX = e.changedTouches[0]?.clientX ?? touchStartX.current
                            const delta = endX - touchStartX.current
                            touchStartX.current = null
                            if (Math.abs(delta) > 50) {
                                if (delta > 0) goPrev()
                                else goNext()
                            }
                        }}
                    >
                        <div className="flex items-center justify-between px-4 py-3 text-white gap-2">
                            <div className="min-w-0 pr-2">
                                <p className="text-sm font-semibold truncate">{activePhoto.activityName}</p>
                                <p className="text-xs text-white/60">
                                    {lightboxIdx + 1} of {filteredPhotos.length}
                                </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => void performSave([activePhoto])}
                                    disabled={saving}
                                    aria-label="Save photo to device"
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold transition-colors"
                                >
                                    {saving ? (
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                    ) : (
                                        <Download className="w-4 h-4" />
                                    )}
                                    <span>Save</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSharePhoto}
                                    aria-label="Share photo link"
                                    className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
                                >
                                    <Share2 className="w-5 h-5" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setLightboxIdx(null)}
                                    aria-label="Close gallery"
                                    className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
                                >
                                    <X className="w-5 h-5" />
                                </button>
                            </div>
                        </div>

                        <div className="relative flex-1 flex items-center justify-center px-4 overflow-hidden">
                            {isVideoUrl(activePhoto.url) ? (
                                <video
                                    key={activePhoto.url}
                                    src={activePhoto.url}
                                    controls
                                    playsInline
                                    autoPlay
                                    className="max-h-[76dvh] max-w-full rounded-lg bg-black shadow-2xl"
                                />
                            ) : (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                    src={activePhoto.url}
                                    alt={activePhoto.activityName}
                                    className="max-h-full max-w-full object-contain rounded-lg select-none"
                                />
                            )}

                            {filteredPhotos.length > 1 && (
                                <>
                                    <button
                                        type="button"
                                        onClick={goPrev}
                                        aria-label="Previous photo"
                                        className="absolute left-3 p-2.5 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 transition-colors"
                                    >
                                        <ChevronLeft className="w-6 h-6" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={goNext}
                                        aria-label="Next photo"
                                        className="absolute right-3 p-2.5 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 transition-colors"
                                    >
                                        <ChevronRight className="w-6 h-6" />
                                    </button>
                                </>
                            )}
                        </div>

                        <div className="py-3 text-center text-xs text-white/50">
                            {filteredPhotos.length > 1 ? 'Swipe left or right to browse photos' : '\u00A0'}
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    )
}
