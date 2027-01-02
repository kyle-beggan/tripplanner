import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'

export interface MusicSearchResult {
    externalId: string
    title: string
    artist: string
    album?: string | null
    artworkUrl?: string | null
    previewUrl?: string | null
    durationMs?: number | null
    appleMusicUrl?: string | null
    spotifyUrl?: string | null
    source: 'itunes' | 'spotify_link' | 'apple_link'
}

interface ITunesTrack {
    wrapperType?: string
    kind?: string
    trackId?: number
    trackName?: string
    artistName?: string
    collectionName?: string
    artworkUrl100?: string
    artworkUrl60?: string
    previewUrl?: string
    trackTimeMillis?: number
    trackViewUrl?: string
}

function upgradeArtwork(url?: string | null): string | null {
    if (!url) return null
    return url.replace(/\/\d+x\d+bb\./, '/300x300bb.')
}

function mapItunesTrack(
    t: ITunesTrack,
    overrides?: Partial<MusicSearchResult>
): MusicSearchResult | null {
    if (!t.trackName || !t.artistName) return null
    return {
        externalId: String(t.trackId || `${t.trackName}-${t.artistName}`),
        title: t.trackName,
        artist: t.artistName,
        album: t.collectionName || null,
        artworkUrl: upgradeArtwork(t.artworkUrl100 || t.artworkUrl60),
        previewUrl: t.previewUrl || null,
        durationMs: typeof t.trackTimeMillis === 'number' ? t.trackTimeMillis : null,
        appleMusicUrl: t.trackViewUrl || null,
        spotifyUrl: null,
        source: 'itunes',
        ...overrides,
    }
}

async function searchItunes(term: string, limit = 15): Promise<ITunesTrack[]> {
    const url = new URL('https://itunes.apple.com/search')
    url.searchParams.set('term', term)
    url.searchParams.set('media', 'music')
    url.searchParams.set('entity', 'song')
    url.searchParams.set('country', 'US')
    url.searchParams.set('limit', String(limit))

    const res = await fetch(url.toString(), {
        headers: { Accept: 'application/json' },
        next: { revalidate: 300 },
    })
    if (!res.ok) return []
    const json = (await res.json()) as { results?: ITunesTrack[] }
    return Array.isArray(json.results) ? json.results : []
}

async function lookupAppleMusicUrl(rawUrl: string): Promise<MusicSearchResult[]> {
    try {
        const parsed = new URL(rawUrl)
        // Track ID can be in ?i=123456789 (album link with track selected) or /song/name/123456789
        let trackId = parsed.searchParams.get('i')
        if (!trackId) {
            const songMatch = parsed.pathname.match(/\/song\/[^/]+\/(\d+)/)
            if (songMatch) trackId = songMatch[1]
        }
        if (!trackId) {
            const trailingMatch = parsed.pathname.match(/\/(\d{6,})$/)
            if (trailingMatch) trackId = trailingMatch[1]
        }
        if (!trackId) return []

        const res = await fetch(
            `https://itunes.apple.com/lookup?id=${encodeURIComponent(trackId)}&entity=song`,
            { headers: { Accept: 'application/json' } }
        )
        if (!res.ok) return []
        const json = (await res.json()) as { results?: ITunesTrack[] }
        const tracks = (json.results || []).filter(
            (r) => r.wrapperType === 'track' || r.kind === 'song'
        )
        return tracks
            .map((t) =>
                mapItunesTrack(t, {
                    appleMusicUrl: t.trackViewUrl || rawUrl,
                    source: 'apple_link',
                })
            )
            .filter((item): item is MusicSearchResult => item !== null)
    } catch {
        return []
    }
}

function decodeHtmlEntities(input: string): string {
    return input
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&#x27;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
}

async function lookupSpotifyUrl(rawUrl: string): Promise<MusicSearchResult[]> {
    try {
        let title = ''
        let artist = ''
        let artworkUrl: string | null = null
        const canonicalSpotifyUrl = rawUrl.split('?')[0]

        // 1. Try Spotify's public oEmbed endpoint (no API key needed)
        const oembedRes = await fetch(
            `https://open.spotify.com/oembed?url=${encodeURIComponent(canonicalSpotifyUrl)}`,
            { headers: { Accept: 'application/json' } }
        ).catch(() => null)

        if (oembedRes?.ok) {
            const oembed = (await oembedRes.json()) as {
                title?: string
                thumbnail_url?: string
            }
            if (oembed.title) title = oembed.title.trim()
            if (oembed.thumbnail_url) artworkUrl = oembed.thumbnail_url
        }

        // 2. Try fetching OpenGraph metadata for artist name ("Artist · Song · Year")
        const pageRes = await fetch(canonicalSpotifyUrl, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (compatible; LFGPlacesBot/1.0)',
                Accept: 'text/html',
            },
            redirect: 'follow',
        }).catch(() => null)

        if (pageRes?.ok) {
            const html = await pageRes.text()
            const ogTitleMatch = html.match(
                /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
            )
            const ogDescMatch = html.match(
                /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i
            )
            const ogImageMatch = html.match(
                /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i
            )

            if (ogTitleMatch?.[1]) {
                title = decodeHtmlEntities(ogTitleMatch[1]).trim()
            }
            if (ogDescMatch?.[1]) {
                const desc = decodeHtmlEntities(ogDescMatch[1])
                // Typical format: "Artist Name · Song · 2020" or "Listen to X on Spotify. Artist · Song · 2020."
                const dotParts = desc.split(/[·•]/).map((s) => s.trim())
                if (dotParts.length >= 2) {
                    const candidate = dotParts[0]
                        .replace(/^Listen to .+ on Spotify\.\s*/i, '')
                        .trim()
                    if (candidate && candidate.toLowerCase() !== title.toLowerCase()) {
                        artist = candidate
                    }
                }
            }
            if (!artworkUrl && ogImageMatch?.[1]) {
                artworkUrl = decodeHtmlEntities(ogImageMatch[1])
            }
        }

        if (!title) return []

        // 3. Enrich with iTunes Search for preview clip, album, duration, and Apple Music link
        const searchTerm = artist ? `${title} ${artist}` : title
        const itunesMatches = await searchItunes(searchTerm, 3)
        if (itunesMatches.length > 0) {
            const best = mapItunesTrack(itunesMatches[0], {
                spotifyUrl: canonicalSpotifyUrl,
                artworkUrl: upgradeArtwork(itunesMatches[0].artworkUrl100) || artworkUrl,
                source: 'spotify_link',
            })
            if (best) return [best]
        }

        return [
            {
                externalId: canonicalSpotifyUrl,
                title,
                artist: artist || 'Unknown Artist',
                album: null,
                artworkUrl,
                previewUrl: null,
                durationMs: null,
                appleMusicUrl: null,
                spotifyUrl: canonicalSpotifyUrl,
                source: 'spotify_link',
            },
        ]
    } catch {
        return []
    }
}

export async function GET(request: NextRequest) {
    const supabase = await createClient()
    const {
        data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const q = request.nextUrl.searchParams.get('q')?.trim() || ''
    if (q.length < 2) {
        return NextResponse.json({ results: [] })
    }

    try {
        // Check if user pasted a Spotify or Apple Music URL
        const isUrl = /^https?:\/\//i.test(q)
        if (isUrl) {
            const lower = q.toLowerCase()
            if (lower.includes('spotify.com') || lower.includes('spotify.link')) {
                const results = await lookupSpotifyUrl(q)
                return NextResponse.json({ results, detectedLink: 'spotify' })
            }
            if (lower.includes('music.apple.com') || lower.includes('itunes.apple.com')) {
                const results = await lookupAppleMusicUrl(q)
                return NextResponse.json({ results, detectedLink: 'apple_music' })
            }
        }

        // Regular song / artist search via iTunes Search API
        const rawTracks = await searchItunes(q, 18)
        const seen = new Set<string>()
        const results: MusicSearchResult[] = []

        for (const track of rawTracks) {
            const mapped = mapItunesTrack(track)
            if (!mapped) continue
            const dedupeKey = `${mapped.title.toLowerCase().trim()}::${mapped.artist.toLowerCase().trim()}`
            if (seen.has(dedupeKey)) continue
            seen.add(dedupeKey)
            results.push(mapped)
            if (results.length >= 10) break
        }

        return NextResponse.json({ results })
    } catch (err) {
        console.error('[GET /api/music/search] Error:', err)
        return NextResponse.json({ error: 'Failed to search songs', results: [] }, { status: 500 })
    }
}
