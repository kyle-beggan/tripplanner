'use server'

import { timingSafeEqual } from 'crypto'
import { createClient as createSupabaseAdmin } from '@supabase/supabase-js'
import { createClient } from '@/utils/supabase/server'
import { headers } from 'next/headers'

function safeEqual(a: string, b: string): boolean {
    const aBuf = Buffer.from(a)
    const bBuf = Buffer.from(b)
    if (aBuf.length !== bBuf.length) return false
    return timingSafeEqual(aBuf, bBuf)
}

async function ensureReviewerAccountAndSampleTrip(
    reviewerEmail: string,
    reviewerPassword: string,
    existingUserId?: string
) {
    const env = process.env
    const supabaseUrl = env['NEXT_PUBLIC_SUPABASE_URL']
    const serviceRoleKey = env['SUPABASE_SERVICE_ROLE_KEY']

    if (!supabaseUrl || !serviceRoleKey) {
        console.error('[loginWithEmail] Missing SUPABASE_SERVICE_ROLE_KEY for reviewer auto-provisioning')
        return
    }

    const adminClient = createSupabaseAdmin(supabaseUrl, serviceRoleKey, {
        auth: {
            autoRefreshToken: false,
            persistSession: false,
        },
    })

    // 1. Create the reviewer auth user if missing, or reset password/confirmation if it already exists
    let userId: string | null = existingUserId ?? null

    if (!userId) {
        const { data: created, error: createError } = await adminClient.auth.admin.createUser({
            email: reviewerEmail,
            password: reviewerPassword,
            email_confirm: true,
            user_metadata: {
                full_name: 'App Reviewer',
                first_name: 'App',
                last_name: 'Reviewer',
            },
        })

        if (created?.user?.id) {
            userId = created.user.id
        } else if (createError) {
            // User may already exist — look up via profiles or auth users
            const { data: existingProfile } = await adminClient
                .from('profiles')
                .select('id')
                .ilike('email', reviewerEmail)
                .maybeSingle()

            if (existingProfile?.id) {
                userId = existingProfile.id
            } else {
                const { data: listData } = await adminClient.auth.admin.listUsers({ perPage: 1000 })
                const existingUser = listData?.users?.find(
                    (u) => u.email?.toLowerCase() === reviewerEmail.toLowerCase()
                )
                if (existingUser?.id) {
                    userId = existingUser.id
                }
            }

            if (userId) {
                await adminClient.auth.admin.updateUserById(userId, {
                    password: reviewerPassword,
                    email_confirm: true,
                })
            } else {
                console.error('[loginWithEmail] Failed to provision reviewer user:', createError)
                return
            }
        }
    }

    if (!userId) return

    // 2. Ensure the reviewer profile is always approved and populated
    const reviewerUsername = `reviewer_${userId.slice(0, 6)}`
    await adminClient
        .from('profiles')
        .upsert(
            {
                id: userId,
                email: reviewerEmail,
                first_name: 'App',
                last_name: 'Reviewer',
                full_name: 'App Reviewer',
                username: reviewerUsername,
                status: 'approved',
                role: 'user',
                updated_at: new Date().toISOString(),
            },
            { onConflict: 'id' }
        )

    // 3. Seed a realistic sample trip if the reviewer has none (e.g. fresh or post-deletion)
    const { count } = await adminClient
        .from('trips')
        .select('id', { count: 'exact', head: true })
        .eq('owner_id', userId)

    if ((count ?? 0) === 0) {
        const start = new Date()
        start.setDate(start.getDate() + 30)
        const mid = new Date(start)
        mid.setDate(start.getDate() + 1)
        const end = new Date(start)
        end.setDate(start.getDate() + 2)

        const fmt = (d: Date) => d.toISOString().split('T')[0]
        const startDate = fmt(start)
        const midDate = fmt(mid)
        const endDate = fmt(end)

        const sampleLocations = [
            {
                name: 'Austin, TX',
                start_date: startDate,
                end_date: endDate,
                destination_airport: 'AUS',
                activities: ['Food', 'Outdoor'],
                lodging: [
                    {
                        id: 'sample-lodging-1',
                        name: 'South Congress Hotel',
                        address: '1603 S Congress Ave, Austin, TX 78704',
                        lat: 30.2477,
                        lng: -97.7505,
                        type: 'hotel',
                        rating: 4.7,
                        user_rating_count: 1240,
                        booked: false,
                        estimated_cost_per_person: 240,
                        host_id: userId,
                        host_name: 'App Reviewer',
                        total_bedrooms: 2,
                        available_bedrooms: 1,
                        guest_ids: [],
                    },
                    {
                        id: 'sample-lodging-2',
                        name: 'Hotel Magdalena',
                        address: '1101 Music Ln, Austin, TX 78704',
                        lat: 30.2528,
                        lng: -97.7517,
                        type: 'hotel',
                        rating: 4.6,
                        user_rating_count: 680,
                        booked: false,
                        estimated_cost_per_person: 275,
                        host_id: userId,
                        host_name: 'App Reviewer',
                        total_bedrooms: 2,
                        available_bedrooms: 2,
                        guest_ids: [],
                    },
                ],
                schedule: [
                    {
                        date: startDate,
                        activities: [
                            {
                                time: '18:30',
                                description: 'Welcome BBQ Dinner',
                                location_name: 'Terry Black\'s Barbecue, Austin, TX',
                                estimated_cost: 45,
                                participants: [userId],
                                photos: [],
                                creator_id: userId,
                            },
                        ],
                    },
                    {
                        date: midDate,
                        activities: [
                            {
                                time: '10:00',
                                description: 'Kayaking on Lady Bird Lake',
                                location_name: 'Lady Bird Lake, Austin, TX',
                                estimated_cost: 35,
                                participants: [userId],
                                photos: [],
                                creator_id: userId,
                            },
                            {
                                time: '19:30',
                                description: 'Live Music on South Congress',
                                location_name: 'Continental Club, Austin, TX',
                                estimated_cost: 25,
                                participants: [userId],
                                photos: [],
                                creator_id: userId,
                            },
                        ],
                    },
                ],
            },
        ]

        const { data: newTrip } = await adminClient
            .from('trips')
            .insert({
                owner_id: userId,
                name: 'Austin Group Weekend',
                description: 'Sample group getaway with lodging options on the map, shared itinerary, and activities.',
                start_date: startDate,
                end_date: endDate,
                is_public: false,
                locations: sampleLocations,
            })
            .select('id')
            .single()

        if (newTrip?.id) {
            await adminClient.from('trip_participants').upsert(
                {
                    trip_id: newTrip.id,
                    user_id: userId,
                    status: 'going',
                    role: 'owner',
                },
                { onConflict: 'trip_id,user_id' }
            )
        }
    }
}

export async function login(provider: 'google' | 'facebook' | 'apple'): Promise<{ url?: string; error?: string }> {
    const supabase = await createClient()
    const redirectUrl = await getURL('/auth/callback')

    const { data, error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
            redirectTo: redirectUrl,
        },
    })

    if (error) {
        console.error('Login error:', error)
        return { error: error.message || 'Could not authenticate user.' }
    }

    if (data?.url) {
        return { url: data.url }
    }

    return { error: 'Could not start sign-in flow. Please try again.' }
}

export async function loginWithEmail(email: string, password: string) {
    const supabase = await createClient()
    const normalizedEmail = email.trim().toLowerCase()

    const env = process.env
    const reviewerEmail = env['APPLE_REVIEW_EMAIL']?.trim().toLowerCase()
    const reviewerPassword = env['APPLE_REVIEW_PASSWORD']
    const isConfiguredReviewer =
        Boolean(reviewerEmail && reviewerPassword) &&
        safeEqual(normalizedEmail, reviewerEmail!) &&
        safeEqual(password, reviewerPassword!)

    if (isConfiguredReviewer) {
        // Fast path: if account already exists, sign in directly and ensure it's approved + has a sample trip
        const { data: initialSignIn, error: initialError } = await supabase.auth.signInWithPassword({
            email: normalizedEmail,
            password,
        })

        if (!initialError && initialSignIn.user) {
            await ensureReviewerAccountAndSampleTrip(reviewerEmail!, reviewerPassword!, initialSignIn.user.id)
            return { success: true }
        }

        // Account missing (e.g. first login or after testing Delete Account) — auto-create, approve, and seed
        await ensureReviewerAccountAndSampleTrip(reviewerEmail!, reviewerPassword!)
    }

    const { error } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
    })

    if (error) {
        return { error: error.message || 'Invalid email or password.' }
    }

    return { success: true }
}

const getURL = async (path: string = '') => {
    // 1. Try environment variables first (most reliable if set)
    let url = process.env.NEXT_PUBLIC_SITE_URL && process.env.NEXT_PUBLIC_SITE_URL.trim() !== ''
        ? process.env.NEXT_PUBLIC_SITE_URL
        : process.env.NEXT_PUBLIC_VERCEL_URL && process.env.NEXT_PUBLIC_VERCEL_URL.trim() !== ''
            ? process.env.NEXT_PUBLIC_VERCEL_URL
            : null;

    // 2. Fallback to request headers (dynamic detection)
    if (!url) {
        try {
            const headerList = await headers();
            const host = headerList.get('x-forwarded-host') || headerList.get('host');
            const proto = headerList.get('x-forwarded-proto') || 'http';
            if (host) {
                url = `${proto}://${host}`;
            }
        } catch (e) {
            // headers() might throw if called outside request context (e.g. build time), ignore
        }
    }

    // 3. Last fallback: Localhost
    if (!url) {
        url = 'http://localhost:3000';
    }

    // Trim the URL and remove trailing slash if exists.
    url = url.replace(/\/+$/, '');
    // Make sure to include `https://` when not localhost.
    url = url.includes('http') ? url : `https://${url}`;
    // Ensure path starts with a slash
    path = path.replace(/^\/+/, '');

    return path ? `${url}/${path}` : url;
}
