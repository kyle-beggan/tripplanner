'use client'

import { getNativePlatform } from '@/lib/native'

export function isAppleMobileDevice(): boolean {
    if (getNativePlatform() === 'ios') return true
    if (typeof navigator === 'undefined') return false
    const ua = navigator.userAgent || ''
    return /iPhone|iPad|iPod/i.test(ua)
}

export function getDirectionsUrl(params: {
    name?: string | null
    address?: string | null
    lat?: number | null
    lng?: number | null
}): string {
    const { name, address, lat, lng } = params
    const hasCoords = typeof lat === 'number' && typeof lng === 'number' && !Number.isNaN(lat) && !Number.isNaN(lng)
    const queryLabel = [name, address].filter(Boolean).join(', ').trim()

    if (isAppleMobileDevice()) {
        if (hasCoords) {
            const qParam = queryLabel ? `&q=${encodeURIComponent(queryLabel)}` : ''
            return `https://maps.apple.com/?daddr=${lat},${lng}${qParam}`
        }
        return `https://maps.apple.com/?daddr=${encodeURIComponent(queryLabel || address || name || '')}`
    }

    const destination = hasCoords
        ? `${lat},${lng}`
        : queryLabel || address || name || ''
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`
}

export async function shareContent(payload: {
    title: string
    text?: string
    url?: string
}): Promise<'shared' | 'copied' | 'cancelled'> {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
            await navigator.share({
                title: payload.title,
                text: payload.text,
                url: payload.url,
            })
            return 'shared'
        } catch (err) {
            if (err instanceof Error && err.name === 'AbortError') {
                return 'cancelled'
            }
            // Fall through to clipboard copy if share fails for non-abort reasons
        }
    }

    const fallbackText = payload.url || payload.text || payload.title
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fallbackText)
        return 'copied'
    }

    return 'cancelled'
}

export async function compressImageFile(
    file: File,
    options: { maxDimension?: number; quality?: number; minBytesToCompress?: number } = {}
): Promise<File> {
    const { maxDimension = 1600, quality = 0.82, minBytesToCompress = 250 * 1024 } = options

    if (
        typeof window === 'undefined' ||
        !file.type.startsWith('image/') ||
        file.type === 'image/svg+xml' ||
        file.type === 'image/gif' ||
        file.size <= minBytesToCompress
    ) {
        return file
    }

    try {
        const objectUrl = URL.createObjectURL(file)
        try {
            const img = await new Promise<HTMLImageElement>((resolve, reject) => {
                const el = new window.Image()
                el.onload = () => resolve(el)
                el.onerror = () => reject(new Error('Image decode failed'))
                el.src = objectUrl
            })

            const { width, height } = img
            if (!width || !height) return file

            const scale = Math.min(1, maxDimension / Math.max(width, height))
            const targetW = Math.max(1, Math.round(width * scale))
            const targetH = Math.max(1, Math.round(height * scale))

            const canvas = document.createElement('canvas')
            canvas.width = targetW
            canvas.height = targetH

            const ctx = canvas.getContext('2d')
            if (!ctx) return file

            ctx.drawImage(img, 0, 0, targetW, targetH)

            const blob = await new Promise<Blob | null>((resolve) =>
                canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
            )

            if (!blob || blob.size >= file.size) {
                return file
            }

            const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo'
            return new File([blob], `${baseName}.jpg`, {
                type: 'image/jpeg',
                lastModified: file.lastModified,
            })
        } finally {
            URL.revokeObjectURL(objectUrl)
        }
    } catch {
        // Fallback safely to original file if browser cannot decode (e.g. unsupported format)
        return file
    }
}

export interface SaveablePhoto {
    url: string
    label?: string
}

export const MAX_VIDEO_UPLOAD_BYTES = 100 * 1024 * 1024

const VIDEO_EXT_REGEX = /\.(mp4|mov|m4v|webm|ogv|3gp|mkv)$/i

export function isVideoUrl(url?: string | null): boolean {
    if (!url) return false
    const cleanPath = url.split('?')[0].split('#')[0]
    return VIDEO_EXT_REGEX.test(cleanPath)
}

export function isVideoFile(file: File): boolean {
    return file.type.startsWith('video/') || isVideoUrl(file.name)
}

function slugifyPhotoName(label?: string): string {
    const cleaned = (label || 'lfg-media')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48)
    return cleaned || 'lfg-media'
}

function extensionFromMime(mimeType: string, fallbackUrl: string): string {
    const normalized = mimeType.toLowerCase().split(';')[0].trim()
    if (normalized === 'image/png') return 'png'
    if (normalized === 'image/webp') return 'webp'
    if (normalized === 'image/gif') return 'gif'
    if (normalized === 'image/heic' || normalized === 'image/heif') return 'heic'
    if (normalized === 'image/jpeg' || normalized === 'image/jpg') return 'jpg'
    if (normalized === 'video/mp4') return 'mp4'
    if (normalized === 'video/quicktime') return 'mov'
    if (normalized === 'video/webm') return 'webm'
    if (normalized === 'video/x-m4v') return 'm4v'
    if (normalized === 'video/3gpp') return '3gp'
    const urlExt = fallbackUrl.split('?')[0].split('#')[0].split('.').pop()?.toLowerCase()
    if (urlExt && ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'mp4', 'mov', 'm4v', 'webm', '3gp'].includes(urlExt)) {
        return urlExt === 'jpeg' ? 'jpg' : urlExt
    }
    return isVideoUrl(fallbackUrl) ? 'mp4' : 'jpg'
}

async function fetchPhotoAsFile(photo: SaveablePhoto, index: number, total: number): Promise<File> {
    const baseName = slugifyPhotoName(photo.label)
    const suffix = total > 1 ? `-${index + 1}` : ''
    const isVid = isVideoUrl(photo.url)

    let blob: Blob | null = null

    // Try direct fetch first to save server bandwidth; fall back to same-origin proxy if CORS blocks it
    try {
        const directRes = await fetch(photo.url, { mode: 'cors' })
        if (directRes.ok) {
            const candidate = await directRes.blob()
            if (
                candidate.size > 0 &&
                (candidate.type.startsWith('image/') || candidate.type.startsWith('video/'))
            ) {
                blob = candidate
            }
        }
    } catch {
        // Fall through to same-origin proxy
    }

    if (!blob) {
        const fallbackExt = isVid ? 'mp4' : 'jpg'
        const proxyUrl = `/api/photos/download?url=${encodeURIComponent(photo.url)}&name=${encodeURIComponent(`${baseName}${suffix}.${fallbackExt}`)}`
        const proxyRes = await fetch(proxyUrl)
        if (!proxyRes.ok) {
            throw new Error('Could not fetch media for saving')
        }
        blob = await proxyRes.blob()
    }

    const mimeType =
        blob.type && (blob.type.startsWith('image/') || blob.type.startsWith('video/'))
            ? blob.type
            : isVid
              ? 'video/mp4'
              : 'image/jpeg'
    const ext = extensionFromMime(mimeType, photo.url)
    const filename = `${baseName}${suffix}.${ext}`
    return new File([blob], filename, { type: mimeType })
}

/**
 * Saves one or more photos to the user's device:
 * - On iOS & Android (Web Share Level 2 with File[]), invokes the native Share Sheet
 *   so users can tap "Save Image" / "Save N Images" straight to their Photos/Camera Roll.
 * - On Desktop (or browsers without file-share support), triggers direct file downloads.
 */
export async function savePhotosToDevice(
    photos: SaveablePhoto[]
): Promise<{ status: 'shared' | 'downloaded' | 'cancelled' | 'error'; count: number }> {
    if (typeof window === 'undefined' || photos.length === 0) {
        return { status: 'cancelled', count: 0 }
    }

    try {
        const settled = await Promise.allSettled(
            photos.map((photo, idx) => fetchPhotoAsFile(photo, idx, photos.length))
        )
        const files = settled
            .filter((r): r is PromiseFulfilledResult<File> => r.status === 'fulfilled')
            .map((r) => r.value)

        if (files.length === 0) {
            return { status: 'error', count: 0 }
        }

        // Native iOS / Android Share Sheet with actual image files -> "Save Image" / "Save N Images"
        if (
            typeof navigator !== 'undefined' &&
            typeof navigator.share === 'function' &&
            typeof navigator.canShare === 'function'
        ) {
            let canShareFiles = false
            try {
                canShareFiles = navigator.canShare({ files })
            } catch {
                canShareFiles = false
            }

            if (canShareFiles) {
                try {
                    await navigator.share({
                        files,
                        title: files.length === 1 ? files[0].name : `${files.length} Trip Photos`,
                    })
                    return { status: 'shared', count: files.length }
                } catch (err) {
                    if (err instanceof Error && err.name === 'AbortError') {
                        return { status: 'cancelled', count: 0 }
                    }
                    // Fall through to direct download fallback if share fails unexpectedly
                }
            }
        }

        // Desktop / fallback: trigger browser downloads with slight stagger for multi-file reliability
        for (let i = 0; i < files.length; i++) {
            const file = files[i]
            const objectUrl = URL.createObjectURL(file)
            const a = document.createElement('a')
            a.href = objectUrl
            a.download = file.name
            a.rel = 'noopener'
            document.body.appendChild(a)
            a.click()
            document.body.removeChild(a)
            setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000)

            if (i < files.length - 1) {
                await new Promise((resolve) => setTimeout(resolve, 180))
            }
        }

        return { status: 'downloaded', count: files.length }
    } catch (err) {
        console.error('[savePhotosToDevice] Error:', err)
        return { status: 'error', count: 0 }
    }
}
