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
        <div id="walkthrough-rsvp">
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
                    className="inline-flex items-center rounded-md bg-white px-3 py-2 text-[11px] sm:text-sm font-semibold text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 hover:bg-gray-50 whitespace-nowrap"
                >
                    Edit RSVP
                </button>
            ) : status === 'declined' ? (
                <button
                    onClick={() => setIsModalOpen(true)}
                    className="inline-flex items-center rounded-md bg-white px-3 py-2 text-[11px] sm:text-sm font-semibold text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 hover:bg-gray-50 whitespace-nowrap"
                >
                    Edit RSVP
                </button>
            ) : (
                <button
                    type="button"
                    onClick={() => setIsModalOpen(true)}
                    className="inline-flex items-center rounded-md bg-indigo-600 px-3 py-2 text-[11px] sm:text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 whitespace-nowrap"
                >
                    RSVP
                </button>
            )}
        </div>
    )
}
