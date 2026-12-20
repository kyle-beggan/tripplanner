'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import { Filter, ImageIcon, Camera, X, ChevronLeft, ChevronRight, Share2 } from 'lucide-react'
import { toast } from 'sonner'
import { triggerHaptic } from '@/lib/native'
import { shareContent } from '@/lib/mobile-utils'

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
    const touchStartX = useRef<number | null>(null)

    const activityCounts = useMemo(() => {
        const counts = new Map<string, number>()
        for (const p of photos) {
            counts.set(p.activityName, (counts.get(p.activityName) || 0) + 1)
        }
        return Array.from(counts.entries()).sort(([a], [b]) => a.localeCompare(b))
    }, [photos])

    const filteredPhotos = useMemo(
        () => (filter === 'all' ? photos : photos.filter(p => p.activityName === filter)),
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

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                    <Filter className="w-4 h-4 text-indigo-500" />
                    Filter by Activity:
                </div>
                <select
                    value={filter}
                    onChange={(e) => {
                        setFilter(e.target.value)
                        setLightboxIdx(null)
                    }}
                    className="block w-full sm:w-72 rounded-xl border-gray-200 text-sm font-medium focus:border-indigo-500 focus:ring-indigo-500 bg-gray-50/50 transition-all cursor-pointer"
                >
                    <option value="all">All Trip Photos ({photos.length})</option>
                    {activityCounts.map(([act, count]) => (
                        <option key={act} value={act}>
                            {act} ({count})
                        </option>
                    ))}
                </select>
            </div>

            {filteredPhotos.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                    {filteredPhotos.map((photo, idx) => (
                        <button
                            type="button"
                            key={`${photo.url}-${idx}`}
                            onClick={() => {
                                void triggerHaptic('light')
                                setLightboxIdx(idx)
                            }}
                            className="group relative aspect-square rounded-2xl overflow-hidden bg-gray-100 shadow-sm ring-1 ring-black/5 hover:shadow-xl transition-all duration-300 text-left cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                            <Image
                                src={photo.url}
                                alt={photo.activityName}
                                fill
                                sizes="(max-width: 640px) 50vw, (max-width: 768px) 33vw, (max-width: 1024px) 25vw, (max-width: 1280px) 20vw, 17vw"
                                className="object-cover transition-transform group-hover:scale-110 duration-500"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-end p-4">
                                <div className="flex items-center gap-1.5 mb-1">
                                    <Camera className="w-3 h-3 text-indigo-300" />
                                    <span className="text-[10px] font-bold text-indigo-200 uppercase tracking-widest">Activity</span>
                                </div>
                                <p className="text-sm font-bold text-white tracking-tight line-clamp-2 leading-tight">
                                    {photo.activityName}
                                </p>
                            </div>
                        </button>
                    ))}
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

            {/* Swipeable Full-Screen Lightbox */}
            {activePhoto && lightboxIdx !== null && (
                <div
                    className="fixed inset-0 z-[120] bg-black/95 flex flex-col justify-between pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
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
                    <div className="flex items-center justify-between px-4 py-3 text-white">
                        <div className="min-w-0 pr-3">
                            <p className="text-sm font-semibold truncate">{activePhoto.activityName}</p>
                            <p className="text-xs text-white/60">
                                {lightboxIdx + 1} of {filteredPhotos.length}
                            </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            <button
                                type="button"
                                onClick={handleSharePhoto}
                                aria-label="Share photo"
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
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            src={activePhoto.url}
                            alt={activePhoto.activityName}
                            className="max-h-full max-w-full object-contain rounded-lg select-none"
                        />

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
                </div>
            )}
        </div>
    )
}
