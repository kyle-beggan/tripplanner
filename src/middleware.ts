import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function middleware(request: NextRequest) {
    let response = NextResponse.next({
        request: {
            headers: request.headers,
        },
    })

    const url = request.nextUrl.clone()
    const path = url.pathname

    // Skip auth overhead on OAuth callback route (it exchanges the code directly)
    if (path.startsWith('/auth')) {
        return response
    }

    // Public paths that don't need auth (includes legal pages for App Store / Play Store review, native OAuth config, and bearer-authed cron)
    const isPublicPath =
        path === '/login' ||
        path === '/pending' ||
        path === '/privacy' ||
        path === '/terms' ||
        path === '/api/auth/mobile-config' ||
        path === '/api/cron/activity-reminders'

    // Skip Supabase round-trips completely when no Supabase session cookies are present
    const hasAuthCookie = request.cookies.getAll().some((c) => c.name.startsWith('sb-'))
    if (!hasAuthCookie) {
        if (!isPublicPath) {
            url.pathname = '/login'
            return NextResponse.redirect(url)
        }
        return response
    }

    const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            cookies: {
                getAll() {
                    return request.cookies.getAll()
                },
                setAll(cookiesToSet) {
                    cookiesToSet.forEach(({ name, value, options }) =>
                        request.cookies.set({ name, value, ...options })
                    )
                    response = NextResponse.next({
                        request,
                    })
                    cookiesToSet.forEach(({ name, value, options }) =>
                        response.cookies.set(name, value, options)
                    )
                },
            },
        }
    )

    let user = null;
    try {
        const { data } = await supabase.auth.getUser()
        user = data.user
    } catch (err) {
        console.error('Middleware Supabase getUser error:', err)
    }

    // If no user and trying to access protected route, redirect to login
    if (!user && !isPublicPath) {
        url.pathname = '/login'
        return NextResponse.redirect(url)
    }

    // If user is logged in
    if (user) {
        // 1. Check Profile Status
        // We need to fetch the profile to check status. 
        // Note: In middleware, performant DB calls are important. 
        // Ideally, basic auth user metadata could likely store status to avoid DB hit, 
        // but for now we query DB or rely on default behavior.

        // We can't easily query DB in middleware without potentially blocking.
        // However, Supabase Auth `getUser` is cached/optimized. 
        // Custom claims could optimize this, but let's query profile for safety.

        // *Optimization*: Skip redundant profile DB lookup on /pending, /login, and /api/ routes
        // (API routes perform their own auth checks directly)
        if (path !== '/pending' && !path.startsWith('/api/')) {
            let profile = null;
            try {
                const response = await supabase
                    .from('profiles')
                    .select('status')
                    .eq('id', user.id)
                    .single()
                profile = response.data
            } catch (err) {
                console.error('Middleware Supabase profile fetch error:', err)
            }

            // If profile doesn't exist yet (race condition on creation), let them proceed (or wait)
            // Usually handle_new_user trigger makes it instantly.

            if (profile) {
                if (profile.status === 'pending') {
                    url.pathname = '/pending'
                    return NextResponse.redirect(url)
                }
                if (profile.status === 'rejected') {
                    // Sign them out or show rejected page? 
                    // For now, pending page can handle rejection message too or dedicated error
                    url.pathname = '/pending'
                    return NextResponse.redirect(url)
                }
            }
        }

        // 2. If user is on /login but authenticated, redirect to trips
        if (path === '/login') {
            url.pathname = '/trips'
            return NextResponse.redirect(url)
        }
    }

    return response
}

export const config = {
    matcher: [
        /*
         * Match all request paths except for the ones starting with:
         * - _next/static (static files)
         * - _next/image (image optimization files)
         * - favicon.ico (favicon file)
         * Feel free to modify this pattern to include more paths.
         */
        '/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|manifest.json|version.txt|api/version|downloads/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|woff|woff2|apk)$).*)',
    ],
}
