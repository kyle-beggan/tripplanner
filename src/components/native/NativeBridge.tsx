'use client'

import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import {
    getNativePlatform,
    hideNativeSplashScreen,
    isNativeApp,
    syncNativeStatusBar,
} from '@/lib/native'

const RESUME_REFRESH_THRESHOLD_MS = 15_000

export default function NativeBridge() {
    const router = useRouter()
    const backgroundedAtRef = useRef<number | null>(null)

    // Hide native splash screen and configure light status bar once hydrated
    useEffect(() => {
        if (!isNativeApp()) return
        void hideNativeSplashScreen()
        void syncNativeStatusBar()
    }, [])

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

    // Handle Universal Links / Android App Links (e.g. https://lfgplaces.com/trips/<id>),
    // native foreground resume refresh, and Android hardware back button
    useEffect(() => {
        if (!isNativeApp()) return

        let cancelled = false
        const cleanups: Array<() => void> = []

        void (async () => {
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
    }, [router])

    return null
}
