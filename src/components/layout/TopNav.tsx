'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useState, useRef, useEffect } from 'react'
import { createClient } from '@/utils/supabase/client'
import { User, ChevronDown, LogOut } from 'lucide-react'
import NotificationBell from '@/components/layout/NotificationBell'
import { triggerHaptic, unregisterNativePush } from '@/lib/native'

export default function TopNav({ user, profile }: { user: any; profile: any }) {
    const [isOpen, setIsOpen] = useState(false)
    const dropdownRef = useRef<HTMLDivElement>(null)

    const displayName = profile?.full_name || profile?.username || user?.email?.split('@')[0] || 'User'
    const avatarUrl = profile?.avatar_url || user?.user_metadata?.avatar_url

    useEffect(() => {
        if (!isOpen) return
        function handleClickOutside(event: MouseEvent) {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsOpen(false)
            }
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [isOpen])

    const handleSignOut = async () => {
        void triggerHaptic('medium')
        await unregisterNativePush()
        const supabase = createClient()
        await supabase.auth.signOut()
        window.location.href = '/login'
    }

    return (
        <header className="fixed top-0 left-0 right-0 z-50 w-full bg-white/90 backdrop-blur-xl border-b border-gray-200/80 pt-[env(safe-area-inset-top)] transition-colors">
            <div className="flex h-14 lg:h-16 items-center justify-between px-4 sm:px-6 lg:px-8">
                {/* Brand: Always show App Icon + "LFG Places" on both mobile and desktop */}
                <Link
                    href="/trips"
                    aria-label="LFG Places Home"
                    onClick={() => void triggerHaptic('light')}
                    className="flex items-center gap-2.5 min-w-0 active:opacity-80 transition-opacity"
                >
                    <div className="relative h-9 w-9 lg:h-10 lg:w-10 shrink-0 overflow-hidden rounded-xl shadow-sm ring-1 ring-gray-200/80 bg-gradient-to-br from-white via-gray-50 to-gray-100">
                        <Image
                            src="/LFGPlaces_logo.png"
                            alt="LFG Places Logo"
                            fill
                            sizes="40px"
                            priority
                            className="object-contain p-0.5"
                        />
                    </div>
                    <span className="text-lg lg:text-xl font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-indigo-600 to-purple-600 truncate">
                        LFG Places
                    </span>
                </Link>

                {/* Right Side: Notifications & User Menu */}
                <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
                    <NotificationBell userId={user?.id} />
                    <div className="relative" ref={dropdownRef}>
                        <button
                            type="button"
                            onClick={() => {
                                void triggerHaptic('light')
                                setIsOpen(!isOpen)
                            }}
                            aria-label="Account menu"
                            aria-expanded={isOpen}
                            className="flex items-center gap-2 rounded-full bg-gray-100/80 p-1 pr-2 lg:px-2.5 lg:py-1.5 hover:bg-gray-200/70 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                        >
                            <div className="relative h-8 w-8 overflow-hidden rounded-full bg-indigo-100 ring-1 ring-indigo-200">
                                {avatarUrl ? (
                                    <Image src={avatarUrl} alt={displayName} fill sizes="32px" className="object-cover" />
                                ) : (
                                    <span className="flex h-full w-full items-center justify-center text-xs font-bold text-indigo-700">
                                        {displayName.charAt(0).toUpperCase()}
                                    </span>
                                )}
                            </div>
                            <span className="text-sm font-semibold text-gray-700 hidden md:block max-w-[150px] truncate">
                                {displayName}
                            </span>
                            <ChevronDown className={`h-4 w-4 text-gray-500 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                        </button>

                        {isOpen && (
                            <div className="absolute right-0 mt-2 w-56 origin-top-right rounded-2xl bg-white py-1.5 shadow-xl ring-1 ring-black/5 border border-gray-100 animate-in fade-in zoom-in-95 duration-150">
                                <div className="px-4 py-2.5 border-b border-gray-100">
                                    <p className="text-sm font-bold text-gray-900 truncate">{displayName}</p>
                                    <p className="text-xs text-gray-500 truncate">{user?.email}</p>
                                </div>

                                <Link
                                    href="/profile"
                                    className="flex items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                                    onClick={() => {
                                        void triggerHaptic('light')
                                        setIsOpen(false)
                                    }}
                                >
                                    <User className="h-4 w-4 text-gray-400" />
                                    My Profile
                                </Link>

                                <button
                                    type="button"
                                    onClick={handleSignOut}
                                    className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50 text-left transition-colors"
                                >
                                    <LogOut className="h-4 w-4" />
                                    Logout
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </header>
    )
}
