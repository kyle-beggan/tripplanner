'use client'

import { Capacitor } from '@capacitor/core'

export function isNativeApp(): boolean {
    return typeof window !== 'undefined' && Capacitor.isNativePlatform()
}

export function getNativePlatform(): 'ios' | 'android' | 'web' {
    if (typeof window === 'undefined') return 'web'
    const platform = Capacitor.getPlatform()
    if (platform === 'ios' || platform === 'android') return platform
    return 'web'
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

export async function triggerHaptic(type: 'light' | 'medium' | 'success' = 'light'): Promise<void> {
    if (!isNativeApp()) return
    try {
        const { Haptics, ImpactStyle, NotificationType } = await import('@capacitor/haptics')
        if (type === 'success') {
            await Haptics.notification({ type: NotificationType.Success })
        } else {
            await Haptics.impact({
                style: type === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light,
            })
        }
    } catch {
        // Ignore
    }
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
