'use client'

import { CalendarCheck, Lock } from 'lucide-react'
import { triggerHaptic } from '@/lib/native'

interface RsvpRequiredBannerProps {
    status?: string | null
}

export default function RsvpRequiredBanner({ status }: RsvpRequiredBannerProps) {
    const isDeclined = status === 'declined'

    const handleOpenRsvp = () => {
        void triggerHaptic('light')
        window.dispatchEvent(new CustomEvent('open-rsvp-modal'))
    }

    return (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                    <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                        <Lock className="h-4 w-4" />
                    </div>
                    <div>
                        <h3 className="text-sm font-bold text-amber-950">
                            {isDeclined
                                ? "You're currently marked as not going"
                                : 'RSVP required to register for activities'}
                        </h3>
                        <p className="mt-0.5 text-xs sm:text-sm text-amber-800">
                            {isDeclined
                                ? 'Update your RSVP to "I\'m in" to join activities or share lodging.'
                                : 'Let the group know you\'re going to unlock activity registration and lodging.'}
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={handleOpenRsvp}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 active:scale-95 transition-all"
                >
                    <CalendarCheck className="h-4 w-4" />
                    {isDeclined ? 'Update RSVP' : 'RSVP Now'}
                </button>
            </div>
        </div>
    )
}
