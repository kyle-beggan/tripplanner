'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import {
    getNativePlatform,
    hideNativeSplashScreen,
    isNativeApp,
    syncNativeStatusBar,
} from '@/lib/native'

export default function NativeBridge() {
    const router = useRouter()

    // Hide native splash screen and configure light status bar once hydrated
    useEffect(() => {
        if (!isNativeApp()) return
        void hideNativeSplashScreen()
        void syncNativeStatusBar()
    }, [])

    // Handle Universal Links / Android App Links (e.g. https://lfgplaces.com/trips/<id>)
    // and Android hardware back button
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
