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
        <section id={id} className="bg-white shadow rounded-lg overflow-hidden">
            <div className="flex items-center justify-between bg-white px-6 py-4">
                <button
                    onClick={() => setIsOpen(!isOpen)}
                    className="flex-1 flex items-center justify-between text-left group"
                >
                    <div className="flex items-center gap-3">
                        <div className="flex items-center gap-2">
                            {icon}
                            <h2 className="text-xl font-semibold text-gray-900 group-hover:text-indigo-600 transition-colors">{title}</h2>
                        </div>
                        {badge !== undefined && (
                            <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] sm:text-xs font-medium text-indigo-700 ring-1 ring-inset ring-indigo-600/20 whitespace-nowrap">
                                {badge}
                            </span>
                        )}
                    </div>
                    <div className={`p-1 rounded-full hover:bg-gray-100 transition-colors ${isOpen ? 'text-indigo-600' : 'text-gray-400'}`}>
                        {isOpen ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
                    </div>
                </button>
                {headerAction && (
                    <div className="ml-4 pl-4 border-l border-gray-100">
                        {headerAction}
                    </div>
                )}
            </div>
            {isOpen && (
                <div className="px-6 pb-6 border-t border-gray-100 animate-in fade-in slide-in-from-top-2 duration-300">
                    <div className="pt-6">
                        {children}
                    </div>
                </div>
            )}
        </section>
    )
}
