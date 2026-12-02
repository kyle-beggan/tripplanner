'use client'

import { useState, useEffect, useRef } from 'react'
import { ChevronRight, X, Sparkles } from 'lucide-react'
import { completeWalkthrough } from '@/app/trips/actions'

interface HighlightRect {
    top: number
    left: number
    right: number
    bottom: number
    width: number
    height: number
}

interface Step {
    target: string
    title: string
    content: string
}

const steps: Step[] = [
    {
        target: '#walkthrough-header',
        title: "Welcome to your Trip! ✈️",
        content: "This is your trip dashboard. You can see the destination, dates, and who's hosting right here at the top."
    },
    {
        target: '#walkthrough-rsvp',
        title: "Let them know you're in! ✅",
        content: "Ready to go? Use the RSVP button to confirm your attendance and pick your specific dates."
    },
    {
        target: '#walkthrough-nav',
        title: "Quick Navigation ⚡",
        content: "Use this menu to jump quickly between costs, the itinerary, photos, and participants."
    },
    {
        target: '#walkthrough-cost',
        title: "Track your budget 💰",
        content: "We calculate the estimated cost per person for you. You can toggle whether you're flying to see an updated total."
    },
    {
        target: '#walkthrough-flights',
        title: "Flight Estimates 🛫",
        content: "Will you be flying in? We can help you find flight estimates from your home airport."
    },
    {
        target: '#itinerary',
        title: "The Trip Plan 🌴",
        content: "This is where the magic happens. Your daily itinerary is laid out here so you never miss a beat."
    },
    {
        target: '#walkthrough-schedule-tab',
        title: "Daily Schedule 📅",
        content: "View every activity planned for each leg of the trip. You can join individual events right from here!"
    },
    {
        target: '#walkthrough-lodging-tab',
        title: "Where to Stay 🏠",
        content: "Switch to the lodging tab to see where the group is staying or add your own lodging details."
    },
    {
        target: '#photos',
        title: "Capture the Memories 📸",
        content: "All photos uploaded by participants for this trip will show up here. Share your best shots!"
    },
    {
        target: '#whos-coming',
        title: "The Squad 👥",
        content: "See who else is coming on the trip and who's still pending. The more the merrier!"
    }
]

export default function TripWalkthrough() {
    const [currentStep, setCurrentStep] = useState(0)
    const [isVisible, setIsVisible] = useState(true)
    const [highlightRect, setHighlightRect] = useState<HighlightRect | null>(null)
    const rafRef = useRef<number | null>(null)
    const completeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    useEffect(() => {
        const targetSelector = steps[currentStep].target

        // Dispatch events for step-specific UI changes
        if (targetSelector === '#walkthrough-lodging-tab') {
            window.dispatchEvent(new CustomEvent('walkthrough-show-lodging'))
        }
        if (targetSelector === '#walkthrough-schedule-tab' || targetSelector === '#itinerary') {
            window.dispatchEvent(new CustomEvent('walkthrough-show-schedule'))
        }

        const measure = () => {
            const el = document.querySelector(targetSelector)
            if (!el) return
            const r = el.getBoundingClientRect()
            const next: HighlightRect = {
                top: Math.round(r.top),
                left: Math.round(r.left),
                right: Math.round(r.right),
                bottom: Math.round(r.bottom),
                width: Math.round(r.width),
                height: Math.round(r.height),
            }
            setHighlightRect((prev) =>
                prev &&
                prev.top === next.top &&
                prev.left === next.left &&
                prev.right === next.right &&
                prev.bottom === next.bottom &&
                prev.width === next.width &&
                prev.height === next.height
                    ? prev
                    : next
            )
        }

        const scheduleMeasure = () => {
            if (rafRef.current !== null) return
            rafRef.current = requestAnimationFrame(() => {
                rafRef.current = null
                measure()
            })
        }

        // Trigger scroll once when step changes
        const main = document.querySelector('main')
        const el = document.querySelector(targetSelector)
        if (el) {
            const isItinerary = targetSelector === '#itinerary'
            if (isItinerary && main) {
                const y = el.getBoundingClientRect().top + main.scrollTop - 100
                main.scrollTo({ top: y, behavior: 'smooth' })
            } else {
                el.scrollIntoView({ behavior: 'smooth', block: 'center' })
            }
        }

        measure()
        // Re-measure once after smooth scroll settles
        const settleTimer = setTimeout(measure, 400)

        const resizeObserver = typeof ResizeObserver !== 'undefined' && el
            ? new ResizeObserver(scheduleMeasure)
            : null
        if (resizeObserver && el) resizeObserver.observe(el)

        main?.addEventListener('scroll', scheduleMeasure, { passive: true })
        window.addEventListener('scroll', scheduleMeasure, { passive: true })
        window.addEventListener('resize', scheduleMeasure, { passive: true })

        return () => {
            clearTimeout(settleTimer)
            if (rafRef.current !== null) {
                cancelAnimationFrame(rafRef.current)
                rafRef.current = null
            }
            resizeObserver?.disconnect()
            main?.removeEventListener('scroll', scheduleMeasure)
            window.removeEventListener('scroll', scheduleMeasure)
            window.removeEventListener('resize', scheduleMeasure)
        }
    }, [currentStep])

    useEffect(() => {
        return () => {
            if (completeTimerRef.current) clearTimeout(completeTimerRef.current)
        }
    }, [])

    const nextStep = () => {
        if (currentStep < steps.length - 1) {
            setCurrentStep(prev => prev + 1)
        } else {
            handleComplete()
        }
    }

    const handleComplete = async () => {
        if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current)
            rafRef.current = null
        }

        const main = document.querySelector('main')
        if (main) {
            main.scrollTo({ top: 0, behavior: 'smooth' })
        } else {
            window.scrollTo({ top: 0, behavior: 'smooth' })
        }

        // Give the smooth scroll enough time to finish before unmounting and revalidating
        completeTimerRef.current = setTimeout(async () => {
            setIsVisible(false)
            await completeWalkthrough()
        }, 800)
    }

    if (!isVisible || !highlightRect) return null

    // Add some padding to the highlight
    const PADDING = 12
    const top = highlightRect.top - PADDING
    const left = highlightRect.left - PADDING
    const right = highlightRect.right + PADDING
    const bottom = highlightRect.bottom + PADDING

    return (
        <div className="fixed inset-0 z-[100] pointer-events-none overflow-hidden">
            {/* Dark Overlay with Hole */}
            <div 
                className="absolute inset-0 bg-black/60 transition-opacity duration-300"
                style={{
                    clipPath: `polygon(
                        0% 0%, 
                        0% 100%, 
                        ${left}px 100%, 
                        ${left}px ${top}px, 
                        ${right}px ${top}px, 
                        ${right}px ${bottom}px, 
                        ${left}px ${bottom}px, 
                        ${left}px 100%, 
                        100% 100%, 
                        100% 0%
                    )`
                }}
            />

            {/* Content Card */}
            <div
                key={currentStep}
                className="absolute pointer-events-auto bg-white rounded-2xl shadow-2xl p-6 w-80 border border-indigo-100 ring-1 ring-black/5 animate-in fade-in zoom-in-95 duration-200 transition-[top,left]"
                style={{
                    left: Math.min(window.innerWidth - 340, Math.max(20, left + (highlightRect.width / 2) - 160 + PADDING)),
                    top: (() => {
                        const cardHeight = 320
                        const space = 20

                        // 1. Try below the highlight
                        if (bottom + space + cardHeight < window.innerHeight) {
                            return bottom + space
                        }

                        // 2. Try above the highlight
                        if (top - space - cardHeight > 0) {
                            return top - space - cardHeight
                        }

                        // 3. Fallback: Position in the middle of the viewport or near the top if it's a huge section
                        return Math.max(100, Math.min(window.innerHeight - cardHeight - 100, 200))
                    })()
                }}
            >
                <div className="flex items-start justify-between mb-4">
                    <div className="bg-indigo-50 p-2 rounded-xl">
                        <Sparkles className="w-5 h-5 text-indigo-600" />
                    </div>
                    <button
                        onClick={handleComplete}
                        className="text-gray-400 hover:text-gray-600 transition-colors p-1"
                    >
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <h3 className="text-lg font-bold text-gray-900 mb-2">
                    {steps[currentStep].title}
                </h3>
                <p className="text-sm text-gray-600 leading-relaxed mb-6">
                    {steps[currentStep].content}
                </p>

                <div className="flex items-center justify-between">
                    <div className="flex gap-1.5">
                        {steps.map((_, i) => (
                            <div
                                key={i}
                                className={`h-1.5 rounded-full transition-all duration-300 ${
                                    i === currentStep ? 'w-6 bg-indigo-600' : 'w-1.5 bg-gray-200'
                                }`}
                            />
                        ))}
                    </div>
                    <button
                        onClick={nextStep}
                        className="inline-flex items-center gap-1.5 bg-indigo-600 text-white px-4 py-2 rounded-xl text-sm font-bold hover:bg-indigo-700 transition-all active:scale-[0.98] shadow-md shadow-indigo-200"
                    >
                        {currentStep === steps.length - 1 ? "Let's Go!" : "Next"}
                        <ChevronRight className="w-4 h-4" />
                    </button>
                </div>
            </div>
        </div>
    )
}
