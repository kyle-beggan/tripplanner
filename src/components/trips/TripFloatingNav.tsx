'use client'

import React, { useState } from 'react'
import {
    DollarSign,
    Calendar,
    ImageIcon,
    Users,
    UserX,
} from 'lucide-react'
import { triggerHaptic } from '@/lib/native'

interface NavItem {
    id: string
    label: string
    shortLabel: string
    icon: React.ReactNode
}

interface TripFloatingNavProps {
    hasNotComing?: boolean
}

const BASE_NAV_ITEMS: NavItem[] = [
    {
        id: 'details',
        label: 'Cost & Overview',
        shortLabel: 'Overview',
        icon: <DollarSign className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={2.2} />,
    },
    {
        id: 'itinerary',
        label: 'Itinerary',
        shortLabel: 'Itinerary',
        icon: <Calendar className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={2.2} />,
    },
    {
        id: 'photos',
        label: 'Photos',
        shortLabel: 'Photos',
        icon: <ImageIcon className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={2.2} />,
    },
    {
        id: 'whos-coming',
        label: "Who's Coming",
        shortLabel: 'Squad',
        icon: <Users className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={2.2} />,
    },
]

const NOT_COMING_NAV_ITEM: NavItem = {
    id: 'not-coming',
    label: "Who's Not Coming",
    shortLabel: 'Declined',
    icon: <UserX className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={2.2} />,
}

export default function TripFloatingNav({ hasNotComing = false }: TripFloatingNavProps) {
    const [activeId, setActiveId] = useState<string>('details')
    const navItems = hasNotComing ? [...BASE_NAV_ITEMS, NOT_COMING_NAV_ITEM] : BASE_NAV_ITEMS

    const handleNavClick = (id: string) => {
        if (typeof window === 'undefined') return
        void triggerHaptic('light')
        setActiveId(id)

        const main = document.querySelector('main')
        if (!main) return

        window.dispatchEvent(new CustomEvent('expand-section', { detail: id }))

        if (id === 'details') {
            main.scrollTo({ top: 0, behavior: 'smooth' })
            return
        }

        if (id === 'whos-coming') {
            setTimeout(() => {
                main.scrollTo({ top: main.scrollHeight, behavior: 'smooth' })
            }, 300)
            setTimeout(() => {
                main.scrollTo({ top: main.scrollHeight, behavior: 'smooth' })
            }, 600)
            return
        }

        setTimeout(() => {
            const element = document.getElementById(id)
            if (element) {
                element.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }
        }, 250)
    }

    return (
        <>
            {/* Mobile: Native frosted horizontal section pill bar */}
            <div
                id="walkthrough-nav"
                className="sm:hidden sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-gray-200/80 print:hidden"
            >
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar px-3 py-2">
                    {navItems.map((item) => {
                        const isActive = activeId === item.id
                        return (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => handleNavClick(item.id)}
                                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-all active:scale-95 ${
                                    isActive
                                        ? 'bg-indigo-600 text-white shadow-xs'
                                        : 'bg-gray-100 text-gray-700 hover:bg-gray-200/80'
                                }`}
                            >
                                {item.icon}
                                <span>{item.shortLabel}</span>
                            </button>
                        )
                    })}
                </div>
            </div>

            {/* Desktop: Floating vertical right rail */}
            <div className="hidden sm:flex fixed right-6 top-[45%] -translate-y-1/2 z-[60] flex-col gap-3 items-end print:hidden transition-all duration-300">
                <div className="flex flex-col w-auto bg-indigo-600 p-2.5 rounded-2xl shadow-2xl ring-1 ring-white/20 items-center justify-center">
                    {navItems.map((item) => (
                        <div key={item.id} className="relative group flex items-center justify-center">
                            <button
                                type="button"
                                onClick={() => handleNavClick(item.id)}
                                className="p-3.5 rounded-xl text-white/80 hover:text-white hover:bg-white/10 transition-all active:scale-95 cursor-pointer flex items-center justify-center"
                                title={item.label}
                            >
                                {item.icon}
                            </button>
                            <span className="absolute right-full mr-3 top-1/2 -translate-y-1/2 px-2.5 py-1 bg-white text-indigo-900 text-[11px] font-bold rounded-md opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity shadow-lg ring-1 ring-indigo-200 whitespace-nowrap">
                                {item.label}
                            </span>
                        </div>
                    ))}
                </div>
            </div>
        </>
    )
}
