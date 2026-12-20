'use client'

import { useEffect, useState } from 'react'
import { isNativeApp } from '@/lib/native'

export const APP_STORE_ID = '6849704538'
export const APP_STORE_URL = `https://apps.apple.com/app/id${APP_STORE_ID}`
export const ANDROID_APK_URL = '/downloads/lfg-places.apk'

interface BadgeProps {
    className?: string
}

export function AppleLogoIcon({ className = 'w-5 h-5' }: { className?: string }) {
    return (
        <svg className={className} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
        </svg>
    )
}

export function AndroidLogoIcon({ className = 'w-5 h-5' }: { className?: string }) {
    return (
        <svg className={className} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M17.6 9.48l1.84-3.18c.16-.31.04-.69-.26-.85a.637.637 0 0 0-.83.22l-1.88 3.24a11.463 11.463 0 0 0-8.94 0L5.65 5.67a.643.643 0 0 0-.87-.2c-.28.18-.37.54-.22.83L6.4 9.48A10.78 10.78 0 0 0 1 18h22a10.78 10.78 0 0 0-5.4-8.52zM7 15.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5zm10 0a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5z" />
        </svg>
    )
}

export function AppStoreBadge({ className = '' }: BadgeProps) {
    return (
        <a
            href={APP_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Download LFG Places on the App Store"
            className={`inline-flex w-full items-center gap-2.5 px-3.5 py-2 rounded-xl bg-black text-white border border-gray-800 hover:bg-neutral-900 transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${className}`}
        >
            <AppleLogoIcon className="w-5 h-5 shrink-0" />
            <span className="flex flex-col text-left">
                <span className="text-[10px] leading-none font-medium tracking-tight text-white/80">
                    Download on the
                </span>
                <span className="text-sm leading-tight font-semibold tracking-tight text-white">
                    App Store
                </span>
            </span>
        </a>
    )
}

export function AndroidDownloadBadge({ className = '' }: BadgeProps) {
    return (
        <a
            href={ANDROID_APK_URL}
            download="LFGPlaces.apk"
            aria-label="Download LFG Places for Android (APK)"
            className={`inline-flex w-full items-center gap-2.5 px-3.5 py-2 rounded-xl bg-black text-white border border-gray-800 hover:bg-neutral-900 transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${className}`}
        >
            <AndroidLogoIcon className="w-5 h-5 shrink-0 text-[#3DDC84]" />
            <span className="flex flex-col text-left">
                <span className="text-[10px] leading-none font-medium tracking-tight text-white/80">
                    Direct download
                </span>
                <span className="text-sm leading-tight font-semibold tracking-tight text-white">
                    Android APK
                </span>
            </span>
        </a>
    )
}

export default function AppDownloadButtons({ className = '' }: BadgeProps) {
    const [visible, setVisible] = useState(false)

    useEffect(() => {
        // Hide store download buttons when already running inside the native iOS/Android app
        if (!isNativeApp()) {
            setVisible(true)
        }
    }, [])

    if (!visible) return null

    return (
        <div className={`space-y-2 ${className}`}>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                Get the App
            </p>
            <div className="flex flex-col gap-2">
                <AppStoreBadge />
                <AndroidDownloadBadge />
            </div>
        </div>
    )
}
