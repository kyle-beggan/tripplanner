'use client'

import { useState, useEffect } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'

interface CollapsibleSectionProps {
    id?: string
    title: string
    badge?: string | number
    children: React.ReactNode
    headerAction?: React.ReactNode
    defaultOpen?: boolean
    icon?: React.ReactNode
}

export default function CollapsibleSection({
    id,
    title,
    badge,
    children,
    headerAction,
    defaultOpen = false,
    icon
}: CollapsibleSectionProps) {
    const [isOpen, setIsOpen] = useState(defaultOpen)

    useEffect(() => {
        if (!id) return

        const handleHashChange = () => {
            if (window.location.hash === `#${id}`) {
                setIsOpen(true)
            }
        }

        const handleExpandEvent = (e: Event) => {
            const customEvent = e as CustomEvent
            if (customEvent.detail === id) {
                setIsOpen(true)
            }
        }

        handleHashChange()
        window.addEventListener('hashchange', handleHashChange)
        window.addEventListener('expand-section', handleExpandEvent)
        return () => {
            window.removeEventListener('hashchange', handleHashChange)
            window.removeEventListener('expand-section', handleExpandEvent)
        }
    }, [id])

    return (
        <section id={id} className="scroll-mt-16 sm:scroll-mt-6 bg-white shadow-sm ring-1 ring-gray-200/80 rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between bg-white px-4 py-3.5 sm:px-6 sm:py-4">
                <button
                    onClick={() => setIsOpen(!isOpen)}
                    className="flex-1 flex items-center justify-between text-left group min-w-0"
                >
                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                            {icon}
                            <h2 className="text-base sm:text-xl font-bold text-gray-900 group-hover:text-indigo-600 transition-colors truncate">{title}</h2>
                        </div>
                        {badge !== undefined && (
                            <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] sm:text-xs font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-600/20 whitespace-nowrap shrink-0">
                                {badge}
                            </span>
                        )}
                    </div>
                    <div className={`p-1.5 rounded-full hover:bg-gray-100 transition-colors shrink-0 ml-2 ${isOpen ? 'text-indigo-600' : 'text-gray-400'}`}>
                        {isOpen ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
                    </div>
                </button>
                {headerAction && (
                    <div className="ml-3 pl-3 sm:ml-4 sm:pl-4 border-l border-gray-100 shrink-0">
                        {headerAction}
                    </div>
                )}
            </div>
            {isOpen && (
                <div className="px-4 pb-4 sm:px-6 sm:pb-6 border-t border-gray-100 animate-in fade-in slide-in-from-top-2 duration-300">
                    <div className="pt-4 sm:pt-6">
                        {children}
                    </div>
                </div>
            )}
        </section>
    )
}
