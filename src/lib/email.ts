import { Resend } from 'resend'

const DEFAULT_FROM_EMAIL = 'LFG Places <notifications@lfgplaces.com>'

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
}

export interface AccountApprovedEmailParams {
    firstName?: string | null
    fullName?: string | null
    appUrl: string
}

export function buildAccountApprovedEmail({
    firstName,
    fullName,
    appUrl,
}: AccountApprovedEmailParams): { subject: string; html: string; text: string } {
    const cleanAppUrl = appUrl.replace(/\/+$/, '')
    const rawName = (firstName?.trim() || fullName?.trim() || '').trim()
    const greetingText = rawName ? `Hi ${rawName},` : 'Hi there,'
    const greetingHtml = escapeHtml(greetingText)
    const safeAppUrl = escapeHtml(cleanAppUrl)

    const subject = 'Your LFG Places account is now active!'

    const text = [
        greetingText,
        '',
        'Great news! Your LFG Places account has been approved and is now active.',
        'You can log in now to view trips, RSVP, and start planning your next outing.',
        '',
        `Log in here: ${cleanAppUrl}`,
        '',
        '— LFG Places',
    ].join('\n')

    const html = `
        <div style="font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 40px 20px; background-color: #ffffff; color: #1f2937;">
            <div style="text-align: center; margin-bottom: 32px;">
                <h1 style="color: #4f46e5; font-size: 28px; font-weight: 800; margin: 0;">LFG Places</h1>
            </div>

            <div style="background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%); padding: 32px; border-radius: 16px; color: #ffffff; margin-bottom: 24px;">
                <h2 style="margin: 0; font-size: 22px; font-weight: 700;">Your account is now active!</h2>
                <p style="margin: 12px 0 0 0; font-size: 16px; line-height: 1.5; opacity: 0.96;">
                    ${greetingHtml} Great news — your LFG Places account has been approved and is now active. You can log in anytime to view trips, RSVP, and start planning your next outing.
                </p>
            </div>

            <div style="text-align: center; margin-top: 32px;">
                <a href="${safeAppUrl}"
                   style="display: inline-block; background-color: #4f46e5; color: #ffffff; padding: 16px 32px; text-decoration: none; border-radius: 12px; font-weight: 700; font-size: 16px;">
                    Log In to LFG Places
                </a>
            </div>

            <div style="text-align: center; margin-top: 48px; border-top: 1px solid #f3f4f6; padding-top: 24px;">
                <p style="color: #9ca3af; font-size: 13px; margin: 0;">
                    Sent from LFG Places
                </p>
            </div>
        </div>
    `

    return { subject, html, text }
}

export interface SendAccountApprovedEmailResult {
    sent: boolean
    error?: string
}

export async function sendAccountApprovedEmail({
    to,
    firstName,
    fullName,
    appUrl,
}: AccountApprovedEmailParams & { to?: string | null }): Promise<SendAccountApprovedEmailResult> {
    const recipient = to?.trim()
    if (!recipient) {
        console.warn('Cannot send approval email: user has no email address.')
        return { sent: false, error: 'User does not have an email address on file.' }
    }

    const resendApiKey = process.env.RESEND_API_KEY
    if (!resendApiKey) {
        console.error('RESEND_API_KEY is not set; skipping account approval email.')
        return { sent: false, error: 'Email service is not configured.' }
    }

    try {
        const resend = new Resend(resendApiKey)
        const { subject, html, text } = buildAccountApprovedEmail({
            firstName,
            fullName,
            appUrl,
        })

        const { error } = await resend.emails.send({
            from: process.env.RESEND_FROM_EMAIL || DEFAULT_FROM_EMAIL,
            to: recipient,
            subject,
            html,
            text,
        })

        if (error) {
            console.error('Resend error sending approval email:', error)
            return { sent: false, error: error.message || 'Failed to send approval email.' }
        }

        return { sent: true }
    } catch (err) {
        console.error('Error sending approval email:', err)
        return {
            sent: false,
            error: err instanceof Error ? err.message : 'Failed to send approval email.',
        }
    }
}

export type ActivityEmailKind = 'activity_added' | 'activity_updated' | 'activity_reminder'

export interface ActivityNotificationEmailParams {
    to: string
    recipientName?: string | null
    kind: ActivityEmailKind
    tripName: string
    activityTitle: string
    dateLabel: string
    timeLabel: string
    locationName?: string | null
    estimatedCost?: number | null
    changeSummary?: string[]
    tripUrl: string
}

export async function sendActivityNotificationEmail(
    params: ActivityNotificationEmailParams
): Promise<{ sent: boolean; error?: string }> {
    const recipient = params.to?.trim()
    if (!recipient) return { sent: false, error: 'Missing recipient email' }

    const resendApiKey = process.env['RESEND_API_KEY']
    if (!resendApiKey) {
        return { sent: false, error: 'RESEND_API_KEY is not configured' }
    }

    const firstName = params.recipientName?.trim().split(/\s+/)[0] || ''
    const greeting = firstName ? `Hi ${firstName},` : 'Hi there,'

    const headingByKind: Record<ActivityEmailKind, { subject: string; badge: string; headline: string; intro: string }> = {
        activity_added: {
            subject: `New activity added to ${params.tripName}: ${params.activityTitle}`,
            badge: 'New Activity',
            headline: params.activityTitle,
            intro: `A new activity was added to ${params.tripName}. Check it out and join if you're in!`,
        },
        activity_updated: {
            subject: `Activity updated on ${params.tripName}: ${params.activityTitle}`,
            badge: 'Activity Updated',
            headline: params.activityTitle,
            intro: `Details were updated for an activity you're registered for on ${params.tripName}.`,
        },
        activity_reminder: {
            subject: `Starting in 30 min: ${params.activityTitle} (${params.tripName})`,
            badge: 'Starts in 30 Minutes',
            headline: params.activityTitle,
            intro: `Heads up! Your activity on ${params.tripName} starts in about 30 minutes.`,
        },
    }

    const meta = headingByKind[params.kind]
    const safeTripUrl = escapeHtml(params.tripUrl)
    const safeHeadline = escapeHtml(meta.headline)
    const safeIntro = escapeHtml(meta.intro)
    const safeGreeting = escapeHtml(greeting)
    const safeDate = escapeHtml(params.dateLabel)
    const safeTime = escapeHtml(params.timeLabel)
    const safeLocation = params.locationName ? escapeHtml(params.locationName) : null
    const costText =
        typeof params.estimatedCost === 'number' && params.estimatedCost > 0
            ? `$${params.estimatedCost.toFixed(2)}`
            : null

    const changesHtml =
        params.changeSummary && params.changeSummary.length > 0
            ? `<div style="margin-top: 16px; padding: 14px 16px; background-color: #fffbeb; border: 1px solid #fde68a; border-radius: 10px;">
                    <p style="margin: 0 0 6px 0; font-size: 12px; font-weight: 700; text-transform: uppercase; color: #92400e;">What Changed</p>
                    <ul style="margin: 0; padding-left: 18px; color: #78350f; font-size: 14px; line-height: 1.5;">
                        ${params.changeSummary.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
                    </ul>
               </div>`
            : ''

    const html = `
        <div style="font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 36px 20px; background-color: #ffffff; color: #1f2937;">
            <div style="text-align: center; margin-bottom: 24px;">
                <h1 style="color: #4f46e5; font-size: 24px; font-weight: 800; margin: 0;">LFG Places</h1>
            </div>

            <div style="background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%); padding: 28px; border-radius: 16px; color: #ffffff; margin-bottom: 20px;">
                <div style="display: inline-block; background: rgba(255,255,255,0.2); padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 10px;">
                    ${escapeHtml(meta.badge)}
                </div>
                <h2 style="margin: 0; font-size: 22px; font-weight: 700;">${safeHeadline}</h2>
                <p style="margin: 10px 0 0 0; font-size: 15px; line-height: 1.5; opacity: 0.95;">
                    ${safeGreeting} ${safeIntro}
                </p>
            </div>

            <div style="background-color: #f9fafb; border: 1px solid #e5e7eb; border-radius: 12px; padding: 20px; font-size: 14px; line-height: 1.6;">
                <div><strong>Trip:</strong> ${escapeHtml(params.tripName)}</div>
                <div><strong>When:</strong> ${safeDate} at ${safeTime} ET</div>
                ${safeLocation ? `<div><strong>Location:</strong> ${safeLocation}</div>` : ''}
                ${costText ? `<div><strong>Estimated Cost:</strong> ${escapeHtml(costText)}</div>` : ''}
                ${changesHtml}
            </div>

            <div style="text-align: center; margin-top: 28px;">
                <a href="${safeTripUrl}"
                   style="display: inline-block; background-color: #4f46e5; color: #ffffff; padding: 14px 28px; text-decoration: none; border-radius: 10px; font-weight: 700; font-size: 15px;">
                    View Trip Details
                </a>
            </div>

            <div style="text-align: center; margin-top: 36px; border-top: 1px solid #f3f4f6; padding-top: 20px;">
                <p style="color: #9ca3af; font-size: 12px; margin: 0;">Sent from LFG Places</p>
            </div>
        </div>
    `

    const text = [
        greeting,
        '',
        meta.intro,
        '',
        `Activity: ${params.activityTitle}`,
        `Trip: ${params.tripName}`,
        `When: ${params.dateLabel} at ${params.timeLabel} ET`,
        ...(params.locationName ? [`Location: ${params.locationName}`] : []),
        ...(costText ? [`Estimated Cost: ${costText}`] : []),
        ...(params.changeSummary && params.changeSummary.length > 0
            ? ['', 'What changed:', ...params.changeSummary.map((c) => `- ${c}`)]
            : []),
        '',
        `View trip: ${params.tripUrl}`,
        '',
        '— LFG Places',
    ].join('\n')

    try {
        const resend = new Resend(resendApiKey)
        const { error } = await resend.emails.send({
            from: process.env['RESEND_FROM_EMAIL'] || DEFAULT_FROM_EMAIL,
            to: recipient,
            subject: meta.subject,
            html,
            text,
        })
        if (error) {
            console.error('[Email] Resend error:', error)
            return { sent: false, error: error.message }
        }
        return { sent: true }
    } catch (err) {
        console.error('[Email] Unexpected error:', err)
        return { sent: false, error: err instanceof Error ? err.message : 'Email send failed' }
    }
}
