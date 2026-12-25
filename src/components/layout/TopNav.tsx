'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useState, useRef, useEffect } from 'react'
import { createClient } from '@/utils/supabase/client'
import { User, ChevronDown, LogOut, Menu, X, Map, MessageSquare, Shield } from 'lucide-react'
import AppDownloadButtons from '@/components/ui/AppStoreBadge'
import NotificationBell from '@/components/layout/NotificationBell'
import { unregisterNativePush } from '@/lib/native'


export default function TopNav({ user, profile }: { user: any, profile: any }) {
    const [isOpen, setIsOpen] = useState(false)
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
    const dropdownRef = useRef<HTMLDivElement>(null)
    const mobileMenuRef = useRef<HTMLDivElement>(null)
    const mobileMenuButtonRef = useRef<HTMLButtonElement>(null)

    const displayName = profile?.full_name || profile?.username || user?.email?.split('@')[0] || 'User'
    const avatarUrl = profile?.avatar_url || user?.user_metadata?.avatar_url // fallback to OAuth avatar if synced

    // Close dropdown when clicking outside (only bind listener while a menu is open)
    useEffect(() => {
        if (!isOpen && !isMobileMenuOpen) return
        function handleClickOutside(event: MouseEvent) {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsOpen(false)
            }
            if (
                mobileMenuRef.current &&
                !mobileMenuRef.current.contains(event.target as Node) &&
                !mobileMenuButtonRef.current?.contains(event.target as Node)
            ) {
                setIsMobileMenuOpen(false)
            }
        }
        document.addEventListener("mousedown", handleClickOutside)
        return () => {
            document.removeEventListener("mousedown", handleClickOutside)
        }
    }, [isOpen, isMobileMenuOpen])

    const handleSignOut = async () => {
        await unregisterNativePush()
        const supabase = createClient()
        await supabase.auth.signOut()
        window.location.href = '/login'
    }

    return (
        <header className="fixed top-0 left-0 right-0 z-50 w-full bg-white border-b border-gray-200 shadow-sm pt-[env(safe-area-inset-top)] transition-colors">
            <div className="flex h-16 items-center justify-between px-4 sm:px-6 lg:px-8">
                {/* Logo & Branding */}
                <div className="flex items-center gap-4">
                    {/* Mobile Menu Button */}
                    <button
                        ref={mobileMenuButtonRef}
                        type="button"
                        onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                        className="lg:hidden p-2 -ml-2 text-gray-500 hover:bg-gray-100 rounded-md focus:outline-none focus:ring-2 focus:ring-inset focus:ring-indigo-500"
                    >
                        <span className="sr-only">Open main menu</span>
                        {isMobileMenuOpen ? (
                            <X className="block h-6 w-6" aria-hidden="true" />
                        ) : (
                            <Menu className="block h-6 w-6" aria-hidden="true" />
                        )}
                    </button>

                    <Link href="/trips" className="flex items-center gap-2" aria-label="Home">
                        <div className="relative h-12 w-12 overflow-hidden rounded-xl shadow-lg border border-white bg-gradient-to-br from-white via-gray-100 to-gray-200">
                            <Image src="/LFGPlaces_logo.png" alt="LFG Places Logo" fill sizes="48px" priority className="object-contain" />
                        </div>
                        {/* Title removed as requested */}
                        <span className="hidden md:block text-xl font-black text-transparent bg-clip-text bg-gradient-to-r from-indigo-600 to-purple-600">
                            LFG Places
                        </span>
                    </Link>

                </div>

                {/* Right Side: Notifications & User Menu */}
                <div className="flex items-center gap-2 sm:gap-3">
                    <NotificationBell />
                    <div className="relative" ref={dropdownRef}>
                        <button
                            onClick={() => setIsOpen(!isOpen)}
                            className="flex items-center gap-2 rounded-full bg-gray-50 px-3 py-1.5 hover:bg-gray-100 transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2"
                        >
                            <div className="relative h-8 w-8 overflow-hidden rounded-full bg-indigo-100 border border-indigo-200">
                                {avatarUrl ? (
                                    <Image src={avatarUrl} alt={displayName} fill sizes="32px" className="object-cover" />
                                ) : (
                                    <span className="flex h-full w-full items-center justify-center text-sm font-medium text-indigo-600">
                                        {displayName.charAt(0).toUpperCase()}
                                    </span>
                                )}
                            </div>
                            <span className="text-sm font-medium text-gray-700 hidden md:block max-w-[150px] truncate">
                                {displayName}
                            </span>
                            <ChevronDown className={`h-4 w-4 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                        </button>

                        {/* Dropdown Menu */}
                        {isOpen && (
                            <div className="absolute right-0 mt-2 w-48 origin-top-right rounded-md bg-white py-1 shadow-lg ring-1 ring-black ring-opacity-5 focus:outline-none border border-gray-100 animate-in fade-in zoom-in duration-200">
                                <div className="px-4 py-2 border-b border-gray-100 md:hidden">
                                    <p className="text-sm font-medium text-gray-900 truncate">{displayName}</p>
                                    <p className="text-xs text-gray-500 truncate">{user.email}</p>
                                </div>

                                <Link
                                    href="/profile"
                                    className="flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
                                    onClick={() => setIsOpen(false)}
                                >
                                    <User className="h-4 w-4" />
                                    My Profile
                                </Link>

                                <button
                                    onClick={handleSignOut}
                                    className="flex w-full items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-red-50 text-left transition-colors"
                                >
                                    <LogOut className="h-4 w-4" />
                                    Logout
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Mobile Navigation Menu */}
            {isMobileMenuOpen && (
                <div className="lg:hidden" ref={mobileMenuRef}>
                    <div className="space-y-1 px-2 pb-3 pt-2 sm:px-3 bg-white border-b border-gray-200 shadow-lg absolute w-full">
                        <Link
                            href="/trips"
                            className="text-gray-700 hover:bg-indigo-50 hover:text-indigo-600 group flex items-center gap-x-3 rounded-md p-2 text-base font-medium transition-colors"
                            onClick={() => setIsMobileMenuOpen(false)}
                        >
                            <Map className="h-6 w-6 shrink-0 text-gray-400 group-hover:text-indigo-600" aria-hidden="true" />
                            Trips
                        </Link>
                        <Link
                            href="/feedback"
                            className="text-gray-700 hover:bg-indigo-50 hover:text-indigo-600 group flex items-center gap-x-3 rounded-md p-2 text-base font-medium transition-colors"
                            onClick={() => setIsMobileMenuOpen(false)}
                        >
                            <MessageSquare className="h-6 w-6 shrink-0 text-gray-400 group-hover:text-indigo-600" aria-hidden="true" />
                            Feedback
                        </Link>
                        {profile?.role === 'admin' && (
                            <Link
                                href="/admin"
                                className="text-gray-700 hover:bg-indigo-50 hover:text-indigo-600 group flex items-center gap-x-3 rounded-md p-2 text-base font-medium transition-colors"
                                onClick={() => setIsMobileMenuOpen(false)}
                            >
                                <Shield className="h-6 w-6 shrink-0 text-gray-400 group-hover:text-indigo-600" aria-hidden="true" />
                                Admin
                            </Link>
                        )}
                        <div className="my-2 border-t border-gray-100" />
                        <Link
                            href="/profile"
                            className="text-gray-700 hover:bg-indigo-50 hover:text-indigo-600 group flex items-center gap-x-3 rounded-md p-2 text-base font-medium transition-colors"
                            onClick={() => setIsMobileMenuOpen(false)}
                        >
                            <User className="h-6 w-6 shrink-0 text-gray-400 group-hover:text-indigo-600" aria-hidden="true" />
                            My Profile
                        </Link>
                        <button
                            type="button"
                            onClick={() => {
                                setIsMobileMenuOpen(false)
                                void handleSignOut()
                            }}
                            className="w-full text-left text-red-600 hover:bg-red-50 group flex items-center gap-x-3 rounded-md p-2 text-base font-medium transition-colors"
                        >
                            <LogOut className="h-6 w-6 shrink-0 text-red-500" aria-hidden="true" />
                            Logout
                        </button>
                        <AppDownloadButtons className="mt-2 pt-3 border-t border-gray-100 px-2 pb-1" />
                    </div>
                </div>
            )}
        </header>
    )
}
