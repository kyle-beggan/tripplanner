import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'

const MAX_MEDIA_BYTES = 100 * 1024 * 1024

function isAllowedPhotoUrl(rawUrl: string): URL | null {
    const supabaseUrl = process.env['NEXT_PUBLIC_SUPABASE_URL']
    if (!supabaseUrl) return null

    try {
        const parsedTarget = new URL(rawUrl)
        const parsedSupabase = new URL(supabaseUrl)
        if (parsedTarget.protocol !== 'https:' && parsedTarget.protocol !== 'http:') {
            return null
        }
        if (parsedTarget.hostname !== parsedSupabase.hostname) {
            return null
        }
        if (!parsedTarget.pathname.startsWith('/storage/v1/object/public/')) {
            return null
        }
        return parsedTarget
    } catch {
        return null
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
        const rawUrl = searchParams.get('url')
        const rawName = searchParams.get('name') || 'trip-photo.jpg'

        if (!rawUrl) {
            return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 })
        }

        const safeUrl = isAllowedPhotoUrl(rawUrl)
        if (!safeUrl) {
            return NextResponse.json({ error: 'Invalid photo URL' }, { status: 400 })
        }

        const upstream = await fetch(safeUrl.toString(), {
            signal: AbortSignal.timeout(45_000),
        })

        if (!upstream.ok) {
            return NextResponse.json({ error: 'Failed to fetch media' }, { status: upstream.status })
        }

        const contentType = upstream.headers.get('content-type') || 'application/octet-stream'
        if (!contentType.startsWith('image/') && !contentType.startsWith('video/')) {
            return NextResponse.json({ error: 'URL did not return an image or video' }, { status: 400 })
        }

        const contentLength = Number(upstream.headers.get('content-length') || '0')
        if (contentLength > MAX_MEDIA_BYTES) {
            return NextResponse.json({ error: 'File exceeds 100 MB download limit' }, { status: 413 })
        }

        const bytes = await upstream.arrayBuffer()
        if (bytes.byteLength > MAX_MEDIA_BYTES) {
            return NextResponse.json({ error: 'File exceeds 100 MB download limit' }, { status: 413 })
        }

        const safeFilename = rawName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) || 'trip-photo.jpg'

        return new NextResponse(bytes, {
            status: 200,
            headers: {
                'Content-Type': contentType,
                'Content-Disposition': `attachment; filename="${safeFilename}"`,
                'Cache-Control': 'private, max-age=3600',
            },
        })
    } catch (err) {
        console.error('[GET /api/photos/download] Error:', err)
        return NextResponse.json({ error: 'Unable to download photo' }, { status: 500 })
    }
}
