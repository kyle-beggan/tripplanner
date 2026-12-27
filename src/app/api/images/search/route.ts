import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'

interface ImageResult {
    id: string
    url: string
    thumbUrl: string
    title: string
    source: string
}

const WIKI_HEADERS = {
    'User-Agent': 'LFGPlaces/1.0 (https://lfgplaces.com; contact@lfgplaces.com)',
    Accept: 'application/json',
}

function isLikelyGoodPhoto(title: string, mime?: string, width?: number, height?: number): boolean {
    if (mime && !/^image\/(jpeg|jpg|png|webp)$/i.test(mime)) return false
    const lower = title.toLowerCase()
    const badTerms = [
        'map',
        'flag',
        'logo',
        'seal',
        'coat of arms',
        'diagram',
        'chart',
        'icon',
        'locator',
        'signature',
        'portrait',
        'headshot',
        'badge',
        'emblem',
        'shield',
        'blank',
        'outline',
        'svg',
    ]
    if (badTerms.some((term) => lower.includes(term))) return false

    if (typeof width === 'number' && typeof height === 'number') {
        if (width < 600 || height < 300) return false
        // Prefer landscape / wide banner photos for trip headers
        if (width / height < 1.15) return false
    }

    return true
}

function cleanFileTitle(rawTitle: string): string {
    return rawTitle
        .replace(/^File:/i, '')
        .replace(/\.[a-z0-9]{2,5}$/i, '')
        .replace(/[_-]+/g, ' ')
        .trim()
}

async function searchWikipediaPageImages(query: string): Promise<ImageResult[]> {
    try {
        const url = new URL('https://en.wikipedia.org/w/api.php')
        url.searchParams.set('action', 'query')
        url.searchParams.set('generator', 'search')
        url.searchParams.set('gsrsearch', query)
        url.searchParams.set('gsrlimit', '10')
        url.searchParams.set('prop', 'pageimages')
        url.searchParams.set('piprop', 'thumbnail')
        url.searchParams.set('pithumbsize', '1400')
        url.searchParams.set('format', 'json')

        const res = await fetch(url.toString(), { headers: WIKI_HEADERS, next: { revalidate: 3600 } })
        if (!res.ok) return []
        const data = (await res.json()) as {
            query?: {
                pages?: Record<
                    string,
                    {
                        pageid?: number
                        title?: string
                        thumbnail?: { source?: string; width?: number; height?: number }
                    }
                >
            }
        }

        const pages = Object.values(data.query?.pages || {})
        const results: ImageResult[] = []

        for (const page of pages) {
            const thumb = page.thumbnail
            if (!thumb?.source) continue
            const title = page.title || query
            if (!isLikelyGoodPhoto(title, undefined, thumb.width, thumb.height)) continue
            results.push({
                id: `wp-${page.pageid || results.length}`,
                url: thumb.source,
                thumbUrl: thumb.source,
                title,
                source: 'Wikipedia',
            })
        }

        return results
    } catch {
        return []
    }
}

async function searchWikimediaCommons(query: string): Promise<ImageResult[]> {
    try {
        const url = new URL('https://commons.wikimedia.org/w/api.php')
        url.searchParams.set('action', 'query')
        url.searchParams.set('generator', 'search')
        url.searchParams.set('gsrnamespace', '6')
        url.searchParams.set('gsrsearch', `${query} filetype:bitmap`)
        url.searchParams.set('gsrlimit', '24')
        url.searchParams.set('prop', 'imageinfo')
        url.searchParams.set('iiprop', 'url|size|mime')
        url.searchParams.set('iiurlwidth', '1400')
        url.searchParams.set('format', 'json')

        const res = await fetch(url.toString(), { headers: WIKI_HEADERS, next: { revalidate: 3600 } })
        if (!res.ok) return []
        const data = (await res.json()) as {
            query?: {
                pages?: Record<
                    string,
                    {
                        pageid?: number
                        title?: string
                        imageinfo?: Array<{
                            url?: string
                            thumburl?: string
                            width?: number
                            height?: number
                            mime?: string
                        }>
                    }
                >
            }
        }

        const pages = Object.values(data.query?.pages || {})
        const results: ImageResult[] = []

        for (const page of pages) {
            const info = page.imageinfo?.[0]
            if (!info) continue
            const imageUrl = info.thumburl || info.url
            if (!imageUrl) continue
            const rawTitle = page.title || query
            if (!isLikelyGoodPhoto(rawTitle, info.mime, info.width, info.height)) continue

            results.push({
                id: `wc-${page.pageid || results.length}`,
                url: imageUrl,
                thumbUrl: imageUrl,
                title: cleanFileTitle(rawTitle),
                source: 'Wikimedia Commons',
            })
        }

        return results
    } catch {
        return []
    }
}

export async function GET(request: Request) {
    try {
        const supabase = await createClient()
        const {
            data: { user },
        } = await supabase.auth.getUser()

        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        }

        const { searchParams } = new URL(request.url)
        const query = (searchParams.get('q') || '').trim()

        if (!query) {
            return NextResponse.json({ images: [] })
        }

        const [wikiImages, commonsImages] = await Promise.all([
            searchWikipediaPageImages(query),
            searchWikimediaCommons(query),
        ])

        const seen = new Set<string>()
        const merged: ImageResult[] = []

        for (const item of [...wikiImages, ...commonsImages]) {
            if (seen.has(item.url)) continue
            seen.add(item.url)
            merged.push(item)
            if (merged.length >= 18) break
        }

        return NextResponse.json({ images: merged })
    } catch (err) {
        console.error('[GET /api/images/search] Error:', err)
        return NextResponse.json({ error: 'Failed to search images' }, { status: 500 })
    }
}
