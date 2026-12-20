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
