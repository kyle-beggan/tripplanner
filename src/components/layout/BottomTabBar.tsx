'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Map, MessageSquare, Shield, User } from 'lucide-react'
import { triggerHaptic } from '@/lib/native'

interface BottomTabBarProps {
    isAdmin: boolean
}

export default function BottomTabBar({ isAdmin }: BottomTabBarProps) {
    const pathname = usePathname()

    const tabs = [
        {
            name: 'Trips',
            href: '/trips',
            icon: Map,
            isActive: pathname === '/' || pathname === '/trips' || pathname.startsWith('/trips/'),
        },
        {
            name: 'Feedback',
            href: '/feedback',
            icon: MessageSquare,
            isActive: pathname === '/feedback' || pathname.startsWith('/feedback/'),
        },
        ...(isAdmin
            ? [
                  {
                      name: 'Admin',
                      href: '/admin',
                      icon: Shield,
                      isActive: pathname === '/admin' || pathname.startsWith('/admin/'),
                  },
              ]
            : []),
        {
            name: 'Profile',
            href: '/profile',
            icon: User,
            isActive: pathname === '/profile' || pathname.startsWith('/profile/'),
        },
    ]

    return (
        <nav
            aria-label="Primary mobile navigation"
            className="lg:hidden fixed bottom-0 left-0 right-0 z-50 bg-white/95 backdrop-blur-xl border-t border-gray-200/80 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgba(15,23,42,0.06)]"
        >
            <div className="flex items-stretch justify-around px-2 pt-1.5 pb-1">
                {tabs.map((tab) => {
                    const Icon = tab.icon
                    return (
                        <Link
                            key={tab.name}
                            href={tab.href}
                            aria-current={tab.isActive ? 'page' : undefined}
                            onClick={() => void triggerHaptic('light')}
                            className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 min-h-[48px] rounded-xl px-1 py-1 transition-all active:scale-95 ${
                                tab.isActive
                                    ? 'text-indigo-600'
                                    : 'text-gray-500 hover:text-gray-800'
                            }`}
                        >
                            <span
                                className={`flex items-center justify-center rounded-full px-3.5 py-1 transition-colors ${
                                    tab.isActive ? 'bg-indigo-100/90' : 'bg-transparent'
                                }`}
                            >
                                <Icon
                                    className="h-5 w-5"
                                    strokeWidth={tab.isActive ? 2.4 : 1.9}
                                    aria-hidden="true"
                                />
                            </span>
                            <span
                                className={`text-[11px] leading-tight tracking-tight ${
                                    tab.isActive ? 'font-bold text-indigo-700' : 'font-medium'
                                }`}
                            >
                                {tab.name}
                            </span>
                        </Link>
                    )
                })}
            </div>
        </nav>
    )
}
