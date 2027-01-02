
'use server'

import { createClient } from '@/utils/supabase/server'
import { revalidatePath } from 'next/cache'
import { getAdminSupabase, notifyUsersForFeedbackComment } from '@/lib/notifications'

export type FeedbackType = 'bug' | 'feature_request' | 'general'
export type FeedbackStatus = 'open' | 'in_progress' | 'closed'

export interface Feedback {
    id: string
    user_id: string
    title: string
    description: string
    type: FeedbackType
    status: FeedbackStatus
    created_at: string
    user?: {
        full_name: string
        avatar_url: string
    }
}

export interface FeedbackComment {
    id: string
    feedback_id: string
    user_id: string
    content: string
    created_at: string
    user?: {
        full_name: string
        avatar_url: string
    }
}

export async function getFeedbackList() {
    const supabase = await createClient()

    const { data: feedback, error } = await supabase
        .from('feedback')
        .select(`
            id,
            user_id,
            title,
            description,
            type,
            status,
            created_at,
            user:profiles!feedback_user_id_fkey(full_name, avatar_url)
        `)
        .order('created_at', { ascending: false })

    if (error) {
        console.error('Error fetching feedback:', JSON.stringify(error, null, 2))
        return []
    }

    return feedback as unknown as Feedback[]
}

export async function getFeedbackDetail(id: string) {
    const supabase = await createClient()

    const [
        { data: feedback, error },
        { data: comments, error: commentsError }
    ] = await Promise.all([
        supabase
            .from('feedback')
            .select(`
                id,
                user_id,
                title,
                description,
                type,
                status,
                created_at,
                user:profiles!feedback_user_id_fkey(full_name, avatar_url)
            `)
            .eq('id', id)
            .single(),
        supabase
            .from('feedback_comments')
            .select(`
                id,
                feedback_id,
                user_id,
                content,
                created_at,
                user:profiles!feedback_comments_user_id_fkey(full_name, avatar_url)
            `)
            .eq('feedback_id', id)
            .order('created_at', { ascending: true })
    ])

    if (error || !feedback) {
        console.error('Error fetching feedback detail:', error)
        return null
    }

    if (commentsError) {
        console.error('Error fetching comments:', commentsError)
    }

    return {
        feedback: feedback as unknown as Feedback,
        comments: (comments || []) as unknown as FeedbackComment[]
    }
}

export async function createFeedback(title: string, description: string, type: FeedbackType) {
    const supabase = await createClient()

    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
        return { error: 'You must be logged in to submit feedback' }
    }

    const { error } = await supabase
        .from('feedback')
        .insert({
            user_id: user.id,
            title,
            description,
            type
        })

    if (error) {
        console.error('Error creating feedback:', error)
        return { error: 'Failed to submit feedback' }
    }

    revalidatePath('/feedback')
    return { success: true }
}

export async function createComment(feedbackId: string, content: string) {
    const supabase = await createClient()

    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
        return { error: 'You must be logged in to comment' }
    }

    const trimmed = content.trim()
    if (!trimmed) {
        return { error: 'Comment cannot be empty' }
    }

    const { error } = await supabase
        .from('feedback_comments')
        .insert({
            feedback_id: feedbackId,
            user_id: user.id,
            content: trimmed
        })

    if (error) {
        console.error('Error creating comment:', error)
        return { error: 'Failed to post comment' }
    }

    // Notify the original feedback submitter and all admins on their mobile device (excluding the commenter)
    try {
        const lookupClient = getAdminSupabase() || supabase
        const [
            { data: feedback },
            { data: adminProfiles },
            { data: commenterProfile },
        ] = await Promise.all([
            lookupClient
                .from('feedback')
                .select('id, user_id, title')
                .eq('id', feedbackId)
                .single(),
            lookupClient
                .from('profiles')
                .select('id, status')
                .eq('role', 'admin'),
            lookupClient
                .from('profiles')
                .select('full_name, first_name, last_name, username')
                .eq('id', user.id)
                .single(),
        ])

        const recipientIds = new Set<string>()
        if (feedback?.user_id) {
            recipientIds.add(feedback.user_id as string)
        }
        for (const adminProfile of adminProfiles || []) {
            if (adminProfile.id && adminProfile.status !== 'rejected') {
                recipientIds.add(adminProfile.id as string)
            }
        }
        recipientIds.delete(user.id)

        if (recipientIds.size > 0) {
            const senderName =
                commenterProfile?.full_name ||
                [commenterProfile?.first_name, commenterProfile?.last_name].filter(Boolean).join(' ').trim() ||
                commenterProfile?.username ||
                (user.user_metadata?.full_name as string | undefined) ||
                'Someone'

            await notifyUsersForFeedbackComment({
                recipientUserIds: Array.from(recipientIds),
                feedbackId,
                feedbackTitle: (feedback?.title as string) || 'Feedback',
                senderName,
                commentPreview: trimmed,
            })
        }
    } catch (notifyErr) {
        console.error('[createComment] Feedback notification error:', notifyErr)
    }

    revalidatePath(`/feedback/${feedbackId}`)
    return { success: true }
}

export async function updateFeedbackStatus(id: string, status: FeedbackStatus) {
    const supabase = await createClient()

    // Check admin role
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Unauthorized' }

    // RLS will handle the permission check, but good to be explicit/fail fast
    // Ideally we check profile role here or rely on RLS throwing/returning 0 rows updated

    const { error } = await supabase
        .from('feedback')
        .update({ status })
        .eq('id', id)

    if (error) {
        console.error('Error updating status:', error)
        return { error: 'Failed to update status' }
    }

    revalidatePath('/feedback')
    revalidatePath(`/feedback/${id}`)
    return { success: true }
}

export async function deleteFeedback(id: string) {
    const supabase = await createClient()

    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Unauthorized' }

    // Fetch feedback and caller role in parallel
    const [{ data: feedback, error: fetchError }, { data: profile }] = await Promise.all([
        supabase
            .from('feedback')
            .select('user_id')
            .eq('id', id)
            .single(),
        supabase
            .from('profiles')
            .select('role')
            .eq('id', user.id)
            .single()
    ])

    if (fetchError || !feedback) {
        return { error: 'Feedback not found' }
    }

    const isAdmin = profile?.role === 'admin'
    const isOwner = feedback.user_id === user.id

    if (!isOwner && !isAdmin) {
        return { error: 'Unauthorized: You can only delete your own feedback' }
    }

    const { error } = await supabase
        .from('feedback')
        .delete()
        .eq('id', id)

    if (error) {
        console.error('Error deleting feedback:', error)
        return { error: 'Failed to delete feedback' }
    }

    revalidatePath('/feedback')
    return { success: true }
}
