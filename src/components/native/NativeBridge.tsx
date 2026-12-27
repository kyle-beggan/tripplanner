'use client'

import { useCallback, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
    attachNotificationTapListener,
    getNativePlatform,
    hideNativeSplashScreen,
    isNativeApp,
    registerNativePush,
    syncAppBadge,
    syncNativeStatusBar,
    triggerHaptic,
    UNREAD_CHANGED_EVENT,
} from '@/lib/native'

const RESUME_REFRESH_THRESHOLD_MS = 15_000
const INTERACTIVE_HAPTIC_SELECTOR =
    'button, a[href], [role="button"], [role="tab"], input[type="button"], input[type="submit"], input[type="reset"], summary'

export default function NativeBridge({ userId }: { userId?: string | null }) {
    const router = useRouter()
    const backgroundedAtRef = useRef<number | null>(null)

    // Hide native splash screen and configure light status bar once hydrated
    useEffect(() => {
        if (!isNativeApp()) return
        void hideNativeSplashScreen()
        void syncNativeStatusBar()
    }, [])

    // Provide consistent medium haptic feedback on all interactive buttons/links app-wide
    useEffect(() => {
        if (typeof document === 'undefined') return

        const handleGlobalClick = (event: MouseEvent) => {
            const target = event.target as Element | null
            if (!target || typeof target.closest !== 'function') return

            let interactive = target.closest(INTERACTIVE_HAPTIC_SELECTOR)
            if (!interactive) {
                const label = target.closest('label')
                if (label?.querySelector('input[type="radio"], input[type="checkbox"]')) {
                    interactive = label
                }
            }

            if (!interactive) return
            if (
                interactive.hasAttribute('disabled') ||
                interactive.getAttribute('aria-disabled') === 'true' ||
                interactive.closest('[data-no-haptic]')
            ) {
                return
            }

            void triggerHaptic('medium')
        }

        document.addEventListener('click', handleGlobalClick, true)
        return () => document.removeEventListener('click', handleGlobalClick, true)
    }, [])

    const refreshBadge = useCallback(async () => {
        if (!userId) {
            await syncAppBadge(0)
            return
        }
        try {
            const res = await fetch('/api/notifications', { cache: 'no-store' })
            if (res.ok) {
                const data = (await res.json()) as { unreadCount?: number }
                await syncAppBadge(data.unreadCount || 0)
            }
        } catch {
            // Ignore transient offline errors
        }
    }, [userId])

    // Keep native app icon badge synced with unread notifications
    // (NotificationBell performs the initial fetch on mount and dispatches UNREAD_CHANGED_EVENT)
    useEffect(() => {
        if (!userId) {
            void syncAppBadge(0)
        }

        const handleUnreadEvent = (e: Event) => {
            const detail = (e as CustomEvent<{ unreadCount?: number }>).detail
            if (typeof detail?.unreadCount === 'number') {
                void syncAppBadge(detail.unreadCount)
            } else {
                void refreshBadge()
            }
        }

        window.addEventListener(UNREAD_CHANGED_EVENT, handleUnreadEvent)
        return () => window.removeEventListener(UNREAD_CHANGED_EVENT, handleUnreadEvent)
    }, [userId, refreshBadge])

    // Auto-refresh server data when returning to the app after being away >15s
    useEffect(() => {
        if (typeof document === 'undefined') return

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
                backgroundedAtRef.current = Date.now()
            } else if (document.visibilityState === 'visible') {
                const awayMs = backgroundedAtRef.current
                    ? Date.now() - backgroundedAtRef.current
                    : 0
                backgroundedAtRef.current = null
                if (awayMs >= RESUME_REFRESH_THRESHOLD_MS && navigator.onLine) {
                    router.refresh()
                }
            }
        }

        document.addEventListener('visibilitychange', handleVisibilityChange)
        return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
    }, [router])

    // Attach notification tap, Universal Links / App Links, foreground resume,
    // and Android hardware back button listeners immediately on mount
    useEffect(() => {
        if (!isNativeApp()) return

        let cancelled = false
        const cleanups: Array<() => void> = []

        void (async () => {
            const cleanupTap = await attachNotificationTapListener(({ url }) => {
                router.push(url || '/trips')
            })
            if (cancelled) {
                cleanupTap()
            } else {
                cleanups.push(cleanupTap)
            }

            try {
                const { App } = await import('@capacitor/app')

                const urlListener = await App.addListener('appUrlOpen', ({ url }) => {
                    try {
                        const parsed = new URL(url)
                        const dest = `${parsed.pathname}${parsed.search}${parsed.hash}`
                        if (dest) {
                            router.push(dest)
                        }
                    } catch {
                        // Ignore malformed URLs
                    }
                })

                if (cancelled) {
                    void urlListener.remove()
                } else {
                    cleanups.push(() => void urlListener.remove())
                }

                const stateListener = await App.addListener('appStateChange', ({ isActive }) => {
                    if (!isActive) {
                        backgroundedAtRef.current = Date.now()
                    } else {
                        void refreshBadge()
                        const awayMs = backgroundedAtRef.current
                            ? Date.now() - backgroundedAtRef.current
                            : 0
                        backgroundedAtRef.current = null
                        if (awayMs >= RESUME_REFRESH_THRESHOLD_MS && navigator.onLine) {
                            router.refresh()
                        }
                    }
                })

                if (cancelled) {
                    void stateListener.remove()
                } else {
                    cleanups.push(() => void stateListener.remove())
                }

                if (getNativePlatform() === 'android') {
                    const backListener = await App.addListener('backButton', ({ canGoBack }) => {
                        if (canGoBack) {
                            window.history.back()
                        } else {
                            void App.exitApp()
                        }
                    })
                    if (cancelled) {
                        void backListener.remove()
                    } else {
                        cleanups.push(() => void backListener.remove())
                    }
                }
            } catch {
                // Ignore if @capacitor/app is unavailable
            }
        })()

        return () => {
            cancelled = true
            cleanups.forEach((fn) => fn())
        }
    }, [router, refreshBadge])

    // Register native push token when authenticated
    useEffect(() => {
        if (!userId || !isNativeApp()) return

        let cancelled = false
        let cleanupPush: (() => void) | undefined

        void (async () => {
            cleanupPush = await registerNativePush({
                onForegroundNotification: ({ title, subtitle, body, url }) => {
                    const heading = [title, subtitle].filter(Boolean).join(' • ')
                    const message = heading && body ? `${heading}: ${body}` : heading || body || 'New notification'
                    toast.info(message, url ? {
                        action: {
                            label: 'View',
                            onClick: () => router.push(url),
                        },
                    } : undefined)
                },
            })
            if (cancelled) {
                cleanupPush?.()
            }
        })()

        return () => {
            cancelled = true
            cleanupPush?.()
        }
    }, [userId, router])

    return null
}
