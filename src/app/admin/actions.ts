'use server'

import { createClient as createSupabaseAdmin } from '@supabase/supabase-js'
import { createClient } from '@/utils/supabase/server'
import { sendAccountApprovedEmail } from '@/lib/email'
import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'

export async function getUsers() {
    const supabase = await createClient()

    const { data: profiles, error } = await supabase
        .from('profiles')
        .select('id, email, username, first_name, last_name, full_name, phone_number, home_airport, avatar_url, role, status, created_at')
        .order('created_at', { ascending: false })

    if (error) {
        console.error('Error fetching users:', error)
        return []
    }

    return profiles
}

export async function updateUserStatus(userId: string, status: 'approved' | 'rejected', role: 'user' | 'admin' = 'user') {
    const supabase = await createClient()

    // Verify requesting user is admin
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Unauthorized' }

    const [{ data: adminProfile }, { data: existingProfile, error: existingError }] = await Promise.all([
        supabase
            .from('profiles')
            .select('role')
            .eq('id', user.id)
            .single(),
        supabase
            .from('profiles')
            .select('status, email, first_name, full_name')
            .eq('id', userId)
            .single()
    ])

    if (adminProfile?.role !== 'admin') {
        return { error: 'Unauthorized: Admin access required' }
    }

    if (existingError || !existingProfile) {
        console.warn('User not found:', userId, existingError)
        return { error: 'User not found' }
    }

    const updateData: { status: 'approved' | 'rejected'; role?: 'user' | 'admin' } = { status }
    if (role) updateData.role = role

    const { error, data } = await supabase
        .from('profiles')
        .update(updateData)
        .eq('id', userId)
        .select('id')

    if (error) {
        console.error('Database update error:', error)
        return { error: error.message }
    }

    if (!data || data.length === 0) {
        console.warn('No rows updated for user:', userId)
        return { error: 'User not found or no changes applied' }
    }

    let emailSent: boolean | undefined
    let emailError: string | undefined

    // Send account activation email only when transitioning into approved status
    if (status === 'approved' && existingProfile.status !== 'approved') {
        let baseUrl = process.env.NEXT_PUBLIC_APP_URL?.trim()
        if (!baseUrl) {
            const headerList = await headers()
            const host = headerList.get('x-forwarded-host') || headerList.get('host')
            const forwardedProto = headerList.get('x-forwarded-proto')
            const protocol = forwardedProto || (host?.includes('localhost') ? 'http' : 'https')
            baseUrl = host ? `${protocol}://${host}` : 'https://lfgplaces.com'
        }

        const emailResult = await sendAccountApprovedEmail({
            to: existingProfile.email,
            firstName: existingProfile.first_name,
            fullName: existingProfile.full_name,
            appUrl: baseUrl,
        })

        emailSent = emailResult.sent
        emailError = emailResult.error
    }

    revalidatePath('/admin/users')
    revalidatePath('/admin')
    return { success: true, emailSent, emailError }
}

export interface AdminUpdateUserInput {
    first_name: string
    last_name: string
    username: string
    email: string
    phone_number: string
    home_airport: string
    role: 'user' | 'admin'
    status: 'pending' | 'approved' | 'rejected'
}

export async function updateUserProfile(userId: string, updates: AdminUpdateUserInput) {
    const supabase = await createClient()

    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Unauthorized' }

    const [{ data: adminProfile }, { data: existingProfile, error: existingError }] = await Promise.all([
        supabase.from('profiles').select('role').eq('id', user.id).single(),
        supabase
            .from('profiles')
            .select('id, email, status, role, first_name, full_name')
            .eq('id', userId)
            .single(),
    ])

    if (adminProfile?.role !== 'admin') {
        return { error: 'Unauthorized: Admin access required' }
    }

    if (existingError || !existingProfile) {
        return { error: 'User not found' }
    }

    if (userId === user.id && (updates.role !== 'admin' || updates.status !== 'approved')) {
        return { error: 'You cannot remove your own admin role or deactivate your own account.' }
    }

    const firstName = updates.first_name.trim()
    const lastName = updates.last_name.trim()
    const fullName = `${firstName} ${lastName}`.trim() || existingProfile.full_name || ''
    const username = updates.username.trim()
    const email = updates.email.trim().toLowerCase()
    const phoneNumber = updates.phone_number.trim()
    const homeAirport = updates.home_airport.trim().toUpperCase().slice(0, 3)

    if (!email || !email.includes('@')) {
        return { error: 'Please enter a valid email address.' }
    }

    const env = process.env
    const supabaseUrl = env['NEXT_PUBLIC_SUPABASE_URL']
    const serviceRoleKey = env['SUPABASE_SERVICE_ROLE_KEY']
    const adminClient =
        supabaseUrl && serviceRoleKey
            ? createSupabaseAdmin(supabaseUrl, serviceRoleKey, {
                  auth: { autoRefreshToken: false, persistSession: false },
              })
            : null

    // Sync email to auth.users if changed and service role is available
    if (adminClient && existingProfile.email && email !== existingProfile.email.toLowerCase()) {
        const { error: authUpdateErr } = await adminClient.auth.admin.updateUserById(userId, {
            email,
            email_confirm: true,
        })
        if (authUpdateErr) {
            console.error('[admin/updateUserProfile] Failed to update auth email:', authUpdateErr)
            return { error: `Failed to update login email: ${authUpdateErr.message}` }
        }
    }

    const writeClient = adminClient || supabase
    const profileUpdates = {
        first_name: firstName || null,
        last_name: lastName || null,
        full_name: fullName || null,
        username: username || null,
        email,
        phone_number: phoneNumber || null,
        home_airport: homeAirport || null,
        role: updates.role,
        status: updates.status,
        updated_at: new Date().toISOString(),
    }

    const { data: updatedRow, error: updateError } = await writeClient
        .from('profiles')
        .update(profileUpdates)
        .eq('id', userId)
        .select('id, email, username, first_name, last_name, full_name, phone_number, home_airport, avatar_url, role, status, created_at')
        .single()

    if (updateError || !updatedRow) {
        console.error('[admin/updateUserProfile] Profile update error:', updateError)
        return { error: updateError?.message || 'Failed to update user profile' }
    }

    let emailSent: boolean | undefined
    let emailError: string | undefined

    if (updates.status === 'approved' && existingProfile.status !== 'approved') {
        let baseUrl = process.env.NEXT_PUBLIC_APP_URL?.trim()
        if (!baseUrl) {
            const headerList = await headers()
            const host = headerList.get('x-forwarded-host') || headerList.get('host')
            const forwardedProto = headerList.get('x-forwarded-proto')
            const protocol = forwardedProto || (host?.includes('localhost') ? 'http' : 'https')
            baseUrl = host ? `${protocol}://${host}` : 'https://lfgplaces.com'
        }

        const emailResult = await sendAccountApprovedEmail({
            to: email,
            firstName: firstName || existingProfile.first_name,
            fullName: fullName || existingProfile.full_name,
            appUrl: baseUrl,
        })
        emailSent = emailResult.sent
        emailError = emailResult.error
    }

    revalidatePath('/admin/users')
    revalidatePath('/admin')
    revalidatePath('/trips')
    return { success: true, user: updatedRow, emailSent, emailError }
}

export async function deleteUser(userId: string) {
    const supabase = await createClient()

    // Verify requesting user is admin
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Unauthorized' }

    const { data: adminProfile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .single()

    if (adminProfile?.role !== 'admin') {
        return { error: 'Unauthorized: Admin access required' }
    }

    if (userId === user.id) {
        return { error: 'You cannot delete your own admin account from this screen.' }
    }

    const env = process.env
    const supabaseUrl = env['NEXT_PUBLIC_SUPABASE_URL']
    const serviceRoleKey = env['SUPABASE_SERVICE_ROLE_KEY']

    if (!supabaseUrl || !serviceRoleKey) {
        console.error('[admin/deleteUser] Missing SUPABASE_SERVICE_ROLE_KEY')
        return { error: 'Server is missing SUPABASE_SERVICE_ROLE_KEY; unable to delete user.' }
    }

    const adminClient = createSupabaseAdmin(supabaseUrl, serviceRoleKey, {
        auth: {
            autoRefreshToken: false,
            persistSession: false,
        },
    })

    // Delete from auth.users (cascades to public.profiles, trips, trip_participants, feedback, etc.)
    const { error: authDeleteError } = await adminClient.auth.admin.deleteUser(userId)

    if (authDeleteError && !authDeleteError.message.toLowerCase().includes('user not found')) {
        console.error('[admin/deleteUser] Failed to delete auth user:', authDeleteError)
        return { error: authDeleteError.message }
    }

    // Ensure any orphaned profile row is also removed (bypassing RLS via service role)
    const { error: profileDeleteError } = await adminClient
        .from('profiles')
        .delete()
        .eq('id', userId)

    if (profileDeleteError) {
        console.error('[admin/deleteUser] Failed to delete profile row:', profileDeleteError)
        return { error: profileDeleteError.message }
    }

    revalidatePath('/admin/users')
    revalidatePath('/admin')
    return { success: true }
}
