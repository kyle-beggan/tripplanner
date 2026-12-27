'use client'

import { Capacitor } from '@capacitor/core'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'

const PUSH_TOKEN_STORAGE_KEY = 'lfg_native_push_token'
export const UNREAD_CHANGED_EVENT = 'lfg:unread-changed'

export function isNativeApp(): boolean {
    return typeof window !== 'undefined' && Capacitor.isNativePlatform()
}

export function getNativePlatform(): 'ios' | 'android' | 'web' {
    if (typeof window === 'undefined') return 'web'
    const platform = Capacitor.getPlatform()
    if (platform === 'ios' || platform === 'android') return platform
    return 'web'
}

export function notifyUnreadChanged(unreadCount?: number) {
    if (typeof window === 'undefined') return
    window.dispatchEvent(new CustomEvent(UNREAD_CHANGED_EVENT, { detail: { unreadCount } }))
}

export async function syncAppBadge(count: number): Promise<void> {
    if (typeof window === 'undefined') return
    const safeCount = Math.max(0, Math.floor(count))

    if (isNativeApp()) {
        try {
            const { Badge } = await import('@capawesome/capacitor-badge')
            if (safeCount === 0) {
                await Badge.clear()
            } else {
                await Badge.set({ count: safeCount })
            }
        } catch (err) {
            console.warn('[Native] Failed to sync app icon badge:', err)
        }
        return
    }

    try {
        const nav = navigator as Navigator & {
            setAppBadge?: (n?: number) => Promise<void>
            clearAppBadge?: () => Promise<void>
        }
        if (safeCount === 0) {
            await nav.clearAppBadge?.()
        } else {
            await nav.setAppBadge?.(safeCount)
        }
    } catch {
        // Unsupported browser
    }
}

export async function hideNativeSplashScreen(): Promise<void> {
    if (!isNativeApp()) return
    try {
        const { SplashScreen } = await import('@capacitor/splash-screen')
        await SplashScreen.hide()
    } catch {
        // Ignore on unsupported platforms
    }
}

export async function syncNativeStatusBar(): Promise<void> {
    if (!isNativeApp()) return
    try {
        const { StatusBar, Style } = await import('@capacitor/status-bar')
        await StatusBar.setStyle({ style: Style.Light })
        if (getNativePlatform() === 'android') {
            await StatusBar.setBackgroundColor({ color: '#ffffff' })
        }
    } catch {
        // Ignore on unsupported platforms
    }
}

let lastImpactHapticAt = 0
const IMPACT_DEDUPE_MS = 80

export async function triggerHaptic(type: 'light' | 'medium' | 'heavy' | 'success' = 'medium'): Promise<void> {
    if (typeof window === 'undefined') return

    if (type !== 'success') {
        const now = Date.now()
        if (now - lastImpactHapticAt < IMPACT_DEDUPE_MS) return
        lastImpactHapticAt = now
    }

    if (isNativeApp()) {
        try {
            if (type === 'success') {
                await Haptics.notification({ type: NotificationType.Success })
            } else {
                const style =
                    type === 'heavy'
                        ? ImpactStyle.Heavy
                        : type === 'medium'
                            ? ImpactStyle.Medium
                            : ImpactStyle.Light
                await Haptics.impact({ style })
            }
        } catch {
            // Fallback to native vibrate if impact fails
            try {
                await Haptics.vibrate({ duration: type === 'heavy' ? 40 : type === 'medium' ? 25 : 15 })
            } catch {
                // Ignore
            }
        }
        return
    }

    // Best-effort web fallback (supported on Android mobile browsers)
    try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(type === 'heavy' ? 35 : type === 'medium' ? 20 : 10)
        }
    } catch {
        // Ignore
    }
}

export async function attachNotificationTapListener(
    onNotificationTap: (payload: { url: string; tripId?: string; type?: string }) => void
): Promise<() => void> {
    if (!isNativeApp()) return () => {}
    try {
        const { PushNotifications } = await import('@capacitor/push-notifications')
        const listener = await PushNotifications.addListener(
            'pushNotificationActionPerformed',
            (action) => {
                const data = (action.notification.data || {}) as Record<string, string | undefined>
                const tripId = data.tripId || undefined
                const type = data.type || undefined
                const targetUrl = data.url || (tripId ? `/trips/${tripId}#itinerary` : '/trips')
                onNotificationTap({ url: targetUrl, tripId, type })
            }
        )
        return () => {
            void listener.remove()
        }
    } catch {
        return () => {}
    }
}

export async function registerNativePush(handlers: {
    onForegroundNotification?: (data: {
        title?: string
        subtitle?: string
        body?: string
        url?: string
        badge?: number
    }) => void
}): Promise<() => void> {
    if (!isNativeApp()) return () => {}

    try {
        const { PushNotifications } = await import('@capacitor/push-notifications')

        if (getNativePlatform() === 'android') {
            await PushNotifications.createChannel({
                id: 'lfg_alerts',
                name: 'Trip & Activity Alerts',
                description: 'New activities, schedule updates, and 30-minute activity reminders',
                importance: 5,
                visibility: 1,
                sound: 'default',
                vibration: true,
            })
        }

        const permStatus = await PushNotifications.checkPermissions()
        let receive = permStatus.receive
        if (receive === 'prompt' || receive === 'prompt-with-rationale') {
            const req = await PushNotifications.requestPermissions()
            receive = req.receive
        }

        if (receive !== 'granted') {
            return () => {}
        }

        const regListener = await PushNotifications.addListener('registration', async (token) => {
            try {
                localStorage.setItem(PUSH_TOKEN_STORAGE_KEY, token.value)
                await fetch('/api/devices', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        token: token.value,
                        platform: getNativePlatform(),
                    }),
                })
            } catch (err) {
                console.error('[Native] Failed to register push token:', err)
            }
        })

        const errListener = await PushNotifications.addListener('registrationError', (err) => {
            console.warn('[Native] Push registration unavailable:', err)
        })

        const recvListener = await PushNotifications.addListener(
            'pushNotificationReceived',
            (notification) => {
                const data = (notification.data || {}) as Record<string, string | undefined>
                const badgeNum = data.badge ? Number(data.badge) : undefined
                if (badgeNum !== undefined && !Number.isNaN(badgeNum)) {
                    void syncAppBadge(badgeNum)
                }
                notifyUnreadChanged(badgeNum)
                void triggerHaptic('light')
                handlers.onForegroundNotification?.({
                    title: data.title || notification.title,
                    subtitle: data.subtitle,
                    body: notification.body,
                    url: data.url,
                    badge: badgeNum,
                })
            }
        )

        await PushNotifications.register()

        return () => {
            void regListener.remove()
            void errListener.remove()
            void recvListener.remove()
        }
    } catch (err) {
        console.warn('[Native] Push notifications unavailable:', err)
        return () => {}
    }
}

export async function unregisterNativePush(): Promise<void> {
    if (typeof window === 'undefined') return
    const savedToken = localStorage.getItem(PUSH_TOKEN_STORAGE_KEY)
    if (savedToken) {
        try {
            await fetch('/api/devices', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: savedToken }),
            })
        } catch {
            // Best effort during logout
        }
        localStorage.removeItem(PUSH_TOKEN_STORAGE_KEY)
    }
    await syncAppBadge(0)
}

export async function nativeSocialLogin(
    provider: 'google' | 'apple'
): Promise<{ idToken: string; nonce?: string; fullName?: string }> {
    const { SocialLogin } = await import('@capgo/capacitor-social-login')

    let googleWebClientId = ''
    let googleIosClientId =
        '922313092318-76cloh7mk7u14q6o2of2ng01052ovvvg.apps.googleusercontent.com'
    let appleClientId = 'com.lfgplaces.app'

    try {
        const cfgRes = await fetch('/api/auth/mobile-config', { cache: 'no-store' })
        if (cfgRes.ok) {
            const cfg = (await cfgRes.json()) as {
                googleWebClientId?: string
                googleIosClientId?: string
                appleClientId?: string
            }
            if (cfg.googleWebClientId) googleWebClientId = cfg.googleWebClientId
            if (cfg.googleIosClientId) googleIosClientId = cfg.googleIosClientId
            if (cfg.appleClientId) appleClientId = cfg.appleClientId
        }
    } catch {
        // Fall back to defaults if config fetch fails
    }

    const platform = getNativePlatform()

    if (provider === 'google') {
        if (platform === 'ios' && !googleIosClientId) {
            throw new Error('Google Sign-In is not configured for iOS yet (missing GOOGLE_IOS_CLIENT_ID).')
        }
        if (platform === 'android' && !googleWebClientId) {
            throw new Error('Google Sign-In is not configured for Android yet (missing GOOGLE_CLIENT_ID).')
        }
    }

    await SocialLogin.initialize({
        google: {
            webClientId: googleWebClientId || undefined,
            iOSClientId: googleIosClientId || undefined,
            iOSServerClientId: googleWebClientId || undefined,
        },
        ...(platform === 'ios'
            ? {
                apple: {
                    clientId: appleClientId,
                },
            }
            : {}),
    })

    if (provider === 'google') {
        const res = await SocialLogin.login({
            provider: 'google',
            options: platform === 'ios' ? { scopes: ['email', 'profile'] } : {},
        })
        const result = res.result as {
            idToken?: string | null
            profile?: { name?: string | null }
        }
        if (!result?.idToken) {
            throw new Error('Google Sign-In did not return an ID token.')
        }
        return {
            idToken: result.idToken,
            fullName: result.profile?.name || undefined,
        }
    }

    // Apple Sign-In (native iOS)
    const res = await SocialLogin.login({
        provider: 'apple',
        options: {
            scopes: ['email', 'name'],
        },
    })
    const result = res.result as {
        idToken?: string | null
        profile?: { givenName?: string | null; familyName?: string | null }
    }
    if (!result?.idToken) {
        throw new Error('Apple Sign-In did not return an identity token.')
    }
    const fullName = [result.profile?.givenName, result.profile?.familyName]
        .filter(Boolean)
        .join(' ')
        .trim()
    return {
        idToken: result.idToken,
        fullName: fullName || undefined,
    }
}
