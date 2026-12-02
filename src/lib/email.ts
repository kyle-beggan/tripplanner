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
