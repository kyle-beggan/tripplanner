'use client'

import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'

const TripRSVPModal = dynamic(() => import('./TripRSVPModal'), { ssr: false })

interface TripRSVPButtonProps {
    trip: any
    initialData?: any
}

export default function TripRSVPButton({ trip, initialData }: TripRSVPButtonProps) {
    const [isModalOpen, setIsModalOpen] = useState(false)
    const status = initialData?.status

    useEffect(() => {
        const handleOpenRsvp = () => setIsModalOpen(true)
        window.addEventListener('open-rsvp-modal', handleOpenRsvp)
        return () => window.removeEventListener('open-rsvp-modal', handleOpenRsvp)
    }, [])

    return (
        <div id="walkthrough-rsvp" className="w-full sm:w-auto">
            {isModalOpen && (
                <TripRSVPModal
                    isOpen={isModalOpen}
                    onClose={() => setIsModalOpen(false)}
                    trip={trip}
                    initialData={initialData}
                />
            )}

            {status === 'going' ? (
                <button
                    onClick={() => setIsModalOpen(true)}
                    className="inline-flex w-full sm:w-auto items-center justify-center rounded-xl bg-white px-1.5 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold text-gray-900 shadow-sm ring-1 ring-inset ring-gray-200 hover:bg-gray-50 active:scale-95 transition-all whitespace-nowrap"
                >
                    Edit RSVP
                </button>
            ) : status === 'declined' ? (
                <button
                    onClick={() => setIsModalOpen(true)}
                    className="inline-flex w-full sm:w-auto items-center justify-center rounded-xl bg-white px-1.5 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold text-gray-900 shadow-sm ring-1 ring-inset ring-gray-200 hover:bg-gray-50 active:scale-95 transition-all whitespace-nowrap"
                >
                    Edit RSVP
                </button>
            ) : (
                <button
                    type="button"
                    onClick={() => setIsModalOpen(true)}
                    className="inline-flex w-full sm:w-auto items-center justify-center rounded-xl bg-indigo-600 px-1.5 sm:px-3.5 py-2 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-indigo-500 active:scale-95 transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 whitespace-nowrap"
                >
                    RSVP
                </button>
            )}
        </div>
    )
}
