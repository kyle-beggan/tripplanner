'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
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
    Upload,
    Plus,
    Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { createClient } from '@/utils/supabase/client'
import { addTripPhotos, removeTripPhoto } from '@/app/trips/actions'
import { triggerHaptic } from '@/lib/native'
import {
    compressImageFile,
    isVideoFile,
    isVideoUrl,
    MAX_VIDEO_UPLOAD_BYTES,
    savePhotosToDevice,
    shareContent,
} from '@/lib/mobile-utils'
import { useModalViewportLock } from '@/hooks/useModalViewportLock'
import ConfirmationModal from '@/components/ui/ConfirmationModal'

const INITIAL_BATCH_SIZE = 12
const BATCH_INCREMENT = 12

interface Photo {
    url: string
    activityName: string
    isTripPhoto?: boolean
    uploadedBy?: string | null
}

interface TripPhotosSectionProps {
    photos: Photo[]
    tripId?: string
    canUpload?: boolean
    currentUserId?: string
    isAdminOrOwner?: boolean
}

function LazyGalleryMedia({ url, alt, isVid }: { url: string; alt: string; isVid: boolean }) {
    const containerRef = useRef<HTMLDivElement | null>(null)
    const [inView, setInView] = useState(false)
    const [loaded, setLoaded] = useState(false)

    useEffect(() => {
        const node = containerRef.current
        if (!node) return

        if (typeof IntersectionObserver === 'undefined') {
            setInView(true)
            return
        }

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((e) => e.isIntersecting)) {
                    setInView(true)
                    observer.disconnect()
                }
            },
            { rootMargin: '250px' }
        )

        observer.observe(node)
        return () => observer.disconnect()
    }, [])

    return (
        <div ref={containerRef} className="relative h-full w-full">
            {!loaded && (
                <div className="absolute inset-0 bg-gray-200/80 animate-pulse" aria-hidden="true" />
            )}

            {inView &&
                (isVid ? (
                    <>
                        <video
                            src={`${url}#t=0.1`}
                            muted
                            playsInline
                            preload="metadata"
                            onLoadedData={() => setLoaded(true)}
                            onError={() => setLoaded(true)}
                            className={`h-full w-full object-cover transition-opacity duration-300 ${
                                loaded ? 'opacity-100' : 'opacity-0'
                            }`}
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
                        src={url}
                        alt={alt}
                        fill
                        loading="lazy"
                        sizes="(max-width: 640px) 50vw, (max-width: 768px) 33vw, (max-width: 1024px) 25vw, (max-width: 1280px) 20vw, 17vw"
                        onLoad={() => setLoaded(true)}
                        onError={() => setLoaded(true)}
                        className={`object-cover transition-all duration-500 group-hover:scale-105 ${
                            loaded ? 'opacity-100' : 'opacity-0'
                        }`}
                    />
                ))}
        </div>
    )
}

export default function TripPhotosSection({
    photos: initialPhotos,
    tripId,
    canUpload = false,
    currentUserId,
    isAdminOrOwner = false,
}: TripPhotosSectionProps) {
    const router = useRouter()
    const [photos, setPhotos] = useState<Photo[]>(initialPhotos)
    const [filter, setFilter] = useState('all')
    const [visibleCount, setVisibleCount] = useState(INITIAL_BATCH_SIZE)
    const [lightboxIdx, setLightboxIdx] = useState<number | null>(null)
    const [selectMode, setSelectMode] = useState(false)
    const [selectedUrls, setSelectedUrls] = useState<Set<string>>(new Set())
    const [saving, setSaving] = useState(false)
    const [uploading, setUploading] = useState(false)
    const [photoToDelete, setPhotoToDelete] = useState<Photo | null>(null)
    const [deletingPhoto, setDeletingPhoto] = useState(false)

    const fileInputRef = useRef<HTMLInputElement>(null)
    const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null)
    const touchStartX = useRef<number | null>(null)

    useModalViewportLock(lightboxIdx !== null)

    useEffect(() => {
        setPhotos(initialPhotos)
    }, [initialPhotos])

    const activityCounts = useMemo(() => {
        const counts = new Map<string, number>()
        for (const p of photos) {
            counts.set(p.activityName, (counts.get(p.activityName) || 0) + 1)
        }
        return Array.from(counts.entries()).sort(([a], [b]) => {
            if (a === 'Trip Photos') return -1
            if (b === 'Trip Photos') return 1
            return a.localeCompare(b)
        })
    }, [photos])

    const filteredPhotos = useMemo(
        () => (filter === 'all' ? photos : photos.filter((p) => p.activityName === filter)),
        [photos, filter]
    )

    const visiblePhotos = useMemo(
        () => filteredPhotos.slice(0, visibleCount),
        [filteredPhotos, visibleCount]
    )

    const hasMoreToLoad = visibleCount < filteredPhotos.length

    // Auto-load next batch as the user scrolls near the bottom of the gallery
    useEffect(() => {
        if (!hasMoreToLoad) return
        const sentinel = loadMoreSentinelRef.current
        if (!sentinel || typeof IntersectionObserver === 'undefined') return

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((e) => e.isIntersecting)) {
                    setVisibleCount((prev) => Math.min(filteredPhotos.length, prev + BATCH_INCREMENT))
                }
            },
            { rootMargin: '400px' }
        )

        observer.observe(sentinel)
        return () => observer.disconnect()
    }, [hasMoreToLoad, filteredPhotos.length])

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

    const handleUploadMedia = async (event: React.ChangeEvent<HTMLInputElement>) => {
        if (!tripId) return
        try {
            const files = event.target.files
            if (!files || files.length === 0) return

            const fileList = Array.from(files)
            const oversizedVideo = fileList.find(
                (f) => isVideoFile(f) && f.size > MAX_VIDEO_UPLOAD_BYTES
            )
            if (oversizedVideo) {
                toast.error(
                    `"${oversizedVideo.name}" is over 50 MB. Please trim or compress long videos before uploading.`
                )
                return
            }

            setUploading(true)
            const supabase = createClient()
            let photoCount = 0
            let videoCount = 0

            const uploadedUrls = await Promise.all(
                fileList.map(async (rawFile) => {
                    const isVid = isVideoFile(rawFile)
                    if (isVid) videoCount++
                    else photoCount++

                    const file = isVid ? rawFile : await compressImageFile(rawFile)
                    const fallbackExt = isVid ? 'mp4' : 'jpg'
                    const fileExt = (file.name.split('.').pop() || fallbackExt).toLowerCase()
                    const filePath = `${tripId}/trip/${crypto.randomUUID()}.${fileExt}`

                    const contentType =
                        file.type ||
                        (isVid
                            ? fileExt === 'mov'
                                ? 'video/quicktime'
                                : fileExt === 'webm'
                                  ? 'video/webm'
                                  : 'video/mp4'
                            : 'image/jpeg')

                    const { error: uploadError } = await supabase.storage
                        .from('activity-photos')
                        .upload(filePath, file, { contentType })

                    if (uploadError) throw uploadError

                    const { data } = supabase.storage.from('activity-photos').getPublicUrl(filePath)
                    return data?.publicUrl || null
                })
            )

            const validUrls = uploadedUrls.filter((url): url is string => Boolean(url))
            if (validUrls.length > 0) {
                const res = await addTripPhotos(tripId, validUrls)
                if (!res.success) {
                    throw new Error(res.message || 'Failed to save uploaded media')
                }

                const addedEntries: Photo[] = validUrls.map((url) => ({
                    url,
                    activityName: 'Trip Photos',
                    isTripPhoto: true,
                    uploadedBy: currentUserId || null,
                }))
                setPhotos((prev) => [...addedEntries, ...prev])
                router.refresh()
            }

            void triggerHaptic('success')
            const parts: string[] = []
            if (photoCount > 0) parts.push(`${photoCount} photo${photoCount > 1 ? 's' : ''}`)
            if (videoCount > 0) parts.push(`${videoCount} video${videoCount > 1 ? 's' : ''}`)
            toast.success(`Successfully uploaded ${parts.join(' and ') || 'media'}`)
        } catch (error: any) {
            console.error('Trip media upload error:', error)
            const msg = String(error?.message || '')
            if (msg.toLowerCase().includes('mime type') && msg.toLowerCase().includes('not supported')) {
                toast.error(
                    'Video MIME type is blocked by your Supabase storage bucket. Allow video/* in Supabase Storage → activity-photos settings.'
                )
            } else {
                toast.error(msg || 'Failed to upload media')
            }
        } finally {
            setUploading(false)
            if (fileInputRef.current) fileInputRef.current.value = ''
        }
    }

    const handleConfirmDeletePhoto = async () => {
        if (!tripId || !photoToDelete || deletingPhoto) return
        setDeletingPhoto(true)
        try {
            const res = await removeTripPhoto(tripId, photoToDelete.url)
            if (!res.success) {
                toast.error(res.message || 'Failed to remove photo')
                return
            }
            setPhotos((prev) => prev.filter((p) => p.url !== photoToDelete.url))
            setPhotoToDelete(null)
            void triggerHaptic('success')
            toast.success('Media removed')
            router.refresh()
        } catch {
            toast.error('Failed to remove media')
        } finally {
            setDeletingPhoto(false)
        }
    }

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
            {/* Hidden shared file input for direct trip uploads */}
            {canUpload && tripId && (
                <input
                    type="file"
                    ref={fileInputRef}
                    className="hidden"
                    multiple
                    accept="image/*,video/*"
                    onChange={handleUploadMedia}
                />
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-1">
                <div className="flex items-center justify-between sm:justify-start gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                        <Filter className="w-4 h-4 text-indigo-500" />
                        <span>Filter</span>
                    </div>

                    <div className="flex sm:hidden items-center gap-1.5">
                        {filteredPhotos.length > 0 && !selectMode && (
                            <button
                                type="button"
                                onClick={() => {
                                    void triggerHaptic('light')
                                    setSelectMode(true)
                                    setSelectedUrls(new Set())
                                }}
                                className="inline-flex items-center gap-1 rounded-xl bg-indigo-50 px-2.5 py-1.5 text-xs font-bold text-indigo-700 border border-indigo-200 hover:bg-indigo-100 transition-colors"
                            >
                                <CheckSquare className="w-3.5 h-3.5" />
                                Select
                            </button>
                        )}
                        {canUpload && tripId && (
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                disabled={uploading}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 transition-colors"
                            >
                                {uploading ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                    <Upload className="w-3.5 h-3.5" />
                                )}
                                Upload
                            </button>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <select
                        value={filter}
                        onChange={(e) => {
                            setFilter(e.target.value)
                            setVisibleCount(INITIAL_BATCH_SIZE)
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

                    {canUpload && tripId && (
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={uploading}
                            className="hidden sm:inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 transition-colors whitespace-nowrap"
                        >
                            {uploading ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                                <Upload className="w-3.5 h-3.5" />
                            )}
                            Upload Media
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
                <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-4">
                        {visiblePhotos.map((photo, idx) => {
                            const isSelected = selectedUrls.has(photo.url)
                            const isVid = isVideoUrl(photo.url)
                            const canDeleteTile = Boolean(
                                tripId &&
                                    photo.isTripPhoto &&
                                    (isAdminOrOwner || (currentUserId && photo.uploadedBy === currentUserId))
                            )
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
                                        <LazyGalleryMedia
                                            url={photo.url}
                                            alt={photo.activityName}
                                            isVid={isVid}
                                        />
                                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-end p-3.5 pointer-events-none">
                                            <div className="flex items-center gap-1.5 mb-0.5">
                                                {isVid ? (
                                                    <Film className="w-3 h-3 text-indigo-300" />
                                                ) : (
                                                    <Camera className="w-3 h-3 text-indigo-300" />
                                                )}
                                                <span className="text-[10px] font-bold text-indigo-200 uppercase tracking-widest">
                                                    {isVid ? 'Video' : photo.isTripPhoto ? 'Trip' : 'Activity'}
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
                                            aria-label={isSelected ? 'Deselect item' : 'Select item'}
                                            className={`absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full border-2 shadow-sm transition-all ${
                                                isSelected
                                                    ? 'bg-indigo-600 border-white text-white'
                                                    : 'bg-black/45 border-white/90 text-transparent hover:bg-black/60'
                                            }`}
                                        >
                                            <Check className="w-4 h-4 stroke-[3]" />
                                        </button>
                                    ) : (
                                        <>
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation()
                                                    void performSave([photo])
                                                }}
                                                disabled={saving}
                                                aria-label="Save to device"
                                                title="Save to device"
                                                className="absolute top-2 left-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 backdrop-blur-md text-white hover:bg-indigo-600 transition-colors shadow-sm"
                                            >
                                                <Download className="w-4 h-4" />
                                            </button>
                                            {canDeleteTile && (
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation()
                                                        setPhotoToDelete(photo)
                                                    }}
                                                    aria-label="Delete trip media"
                                                    title="Delete"
                                                    className="absolute top-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 backdrop-blur-md text-white hover:bg-red-600 transition-colors shadow-sm sm:opacity-0 sm:group-hover:opacity-100"
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            )}
                                        </>
                                    )}
                                </div>
                            )
                        })}
                    </div>

                    {/* Lazy Load More Sentinel & Fallback Button */}
                    {hasMoreToLoad && (
                        <div ref={loadMoreSentinelRef} className="flex justify-center pt-2">
                            <button
                                type="button"
                                onClick={() =>
                                    setVisibleCount((prev) =>
                                        Math.min(filteredPhotos.length, prev + BATCH_INCREMENT)
                                    )
                                }
                                className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 hover:bg-gray-200 px-4 py-2 text-xs font-bold text-gray-700 transition-colors"
                            >
                                <Plus className="w-3.5 h-3.5" />
                                Load More ({filteredPhotos.length - visibleCount} remaining)
                            </button>
                        </div>
                    )}
                </>
            ) : (
                <div className="flex flex-col items-center justify-center py-16 text-center bg-gray-50/50 rounded-3xl border-2 border-dashed border-gray-200 px-4">
                    <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4">
                        <ImageIcon className="w-8 h-8 text-gray-300" />
                    </div>
                    <h3 className="text-gray-900 font-bold text-lg">No photos or videos yet</h3>
                    <p className="text-sm text-gray-500 mt-2 max-w-xs mx-auto">
                        {filter === 'all'
                            ? canUpload
                                ? 'Upload trip memories right here, or attach photos and videos to individual activities!'
                                : "This trip doesn't have any photos or videos yet."
                            : `No media found for "${filter}".`}
                    </p>
                    {canUpload && tripId && (
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={uploading}
                            className="mt-5 inline-flex items-center gap-2 rounded-full bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 transition-colors"
                        >
                            {uploading ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                                <Upload className="w-4 h-4" />
                            )}
                            Upload Photos &amp; Videos
                        </button>
                    )}
                </div>
            )}

            <ConfirmationModal
                isOpen={!!photoToDelete}
                onClose={() => {
                    if (!deletingPhoto) setPhotoToDelete(null)
                }}
                onConfirm={() => void handleConfirmDeletePhoto()}
                title="Delete Media"
                message="Are you sure you want to remove this photo or video from the trip gallery? This cannot be undone."
                confirmLabel="Delete"
                isDestructive={true}
                isLoading={deletingPhoto}
            />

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
                                    aria-label="Save to device"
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
                                    aria-label="Share link"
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
                                        aria-label="Previous"
                                        className="absolute left-3 p-2.5 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 transition-colors"
                                    >
                                        <ChevronLeft className="w-6 h-6" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={goNext}
                                        aria-label="Next"
                                        className="absolute right-3 p-2.5 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 transition-colors"
                                    >
                                        <ChevronRight className="w-6 h-6" />
                                    </button>
                                </>
                            )}
                        </div>

                        <div className="py-3 text-center text-xs text-white/50">
                            {filteredPhotos.length > 1 ? 'Swipe left or right to browse' : '\u00A0'}
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    )
}
