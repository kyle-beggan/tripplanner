'use client'

import { useState, useEffect } from 'react'
import { X, Mail, Send, Loader2, Plus, Info } from 'lucide-react'
import { sendTripInvitation, getTripItineraryPreview } from '@/app/trips/actions'
import { toast } from 'sonner'

interface InviteModalProps {
    isOpen: boolean
    onClose: () => void
    tripId: string
    tripName: string
}

export default function InviteModal({ isOpen, onClose, tripId, tripName }: InviteModalProps) {
    const [emails, setEmails] = useState('')
    const [message, setMessage] = useState(
        `Hey! I'm planning a trip to ${tripName} and thought you might want to join. \n\nIf you have never logged into LFG Places before, you'll have to create an account and an admin will have to approve it. *Don't delete this email* After your account is approved, you can use the button below to jump straight to the trip details.\n\nCheck out the details and RSVP here:`
    )
    const [isSending, setIsSending] = useState(false)
    const [itineraryHtml, setItineraryHtml] = useState<string>('')

    useEffect(() => {
        if (isOpen) {
            getTripItineraryPreview(tripId).then(setItineraryHtml)
        }
    }, [isOpen, tripId])

    if (!isOpen) return null

    const handleSend = async () => {
        if (!emails.trim()) {
            toast.error('Please enter at least one email address.')
            return
        }

        setIsSending(true)
        try {
            // Split emails by comma, newline, or semicolon and clean up
            const emailList = emails
                .split(/[\n,;]+/)
                .map(e => e.trim())
                .filter(e => e.length > 0)

            if (emailList.length === 0) {
                toast.error('No valid emails found.')
                setIsSending(false)
                return
            }

            const result = await sendTripInvitation(tripId, emailList, message)

            if (result.success) {
                toast.success(`Invitations sent to ${emailList.length} people!`)
                setEmails('')
                onClose()
            } else {
                toast.error(result.message || 'Failed to send invitations.')
            }
        } catch (error) {
            console.error('Send invite error:', error)
            toast.error('An unexpected error occurred.')
        } finally {
            setIsSending(false)
        }
    }

    return (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-gray-900/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="relative w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[92dvh] sm:max-h-[90vh] overflow-hidden overscroll-contain animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200">
                <div className="flex justify-center pt-2.5 pb-1 sm:hidden shrink-0">
                    <div className="h-1 w-10 rounded-full bg-gray-300" />
                </div>

                {/* Header */}
                <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-5 border-b border-gray-100 bg-white shrink-0">
                    <div>
                        <h2 className="text-lg sm:text-xl font-bold text-gray-900 flex items-center gap-2">
                            <Mail className="h-5 w-5 text-indigo-600" />
                            Invite Friends
                        </h2>
                        <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                            Send an email invitation to join this trip.
                        </p>
                    </div>
                    <button
                        onClick={onClose}
                        aria-label="Close"
                        className="p-2 -mr-1 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100 transition-colors"
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {/* Body */}
                <div className="px-4 sm:px-6 py-4 sm:py-6 space-y-5 overflow-y-auto overscroll-contain flex-1">

                    {/* Email Input */}
                    <div className="space-y-2">
                        <label htmlFor="emails" className="text-sm font-medium text-gray-700 block">
                            Email Addresses <span className="text-gray-400 font-normal">(comma separated)</span>
                        </label>
                        <textarea
                            id="emails"
                            value={emails}
                            onChange={(e) => setEmails(e.target.value)}
                            placeholder="friend@example.com, another@example.com"
                            className="w-full min-h-[80px] p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none resize-none text-sm"
                        />
                    </div>

                    {/* Message Preview */}
                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <label htmlFor="message" className="text-sm font-medium text-gray-700 block">
                                Message Preview
                            </label>
                            <span className="text-xs text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full font-medium">
                                Editable
                            </span>
                        </div>
                        <div className="relative">
                            <textarea
                                id="message"
                                value={message}
                                onChange={(e) => setMessage(e.target.value)}
                                className="w-full min-h-[120px] p-3 bg-gray-50 border border-gray-200 rounded-lg text-sm text-gray-600 focus:bg-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition-colors resize-y"
                            />
                            <div className="absolute bottom-3 right-3">
                                <Info className="h-4 w-4 text-gray-300 pointer-events-none" />
                            </div>
                        </div>
                        <p className="text-xs text-gray-400 italic">
                            A link to this trip page will be automatically appended to your message.
                        </p>
                    </div>

                    {/* Itinerary Preview */}
                    {itineraryHtml && (
                        <div className="space-y-2">
                            <label className="text-sm font-medium text-gray-700 block">
                                Itinerary Included
                            </label>
                            <div className="border border-gray-200 rounded-lg overflow-hidden">
                                <div className="max-h-60 overflow-y-auto p-2 bg-white">
                                    <div
                                        className="scale-95 origin-top-left w-[105%]"
                                        dangerouslySetInnerHTML={{ __html: itineraryHtml }}
                                    />
                                </div>
                            </div>
                        </div>
                    )}

                </div>

                {/* Footer */}
                <div className="flex items-center justify-end gap-3 px-4 sm:px-6 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:py-5 bg-gray-50 border-t border-gray-100 shrink-0">
                    <button
                        onClick={onClose}
                        disabled={isSending}
                        className="flex-1 sm:flex-none px-4 py-2.5 text-sm font-semibold text-gray-700 bg-white border border-gray-300 rounded-xl hover:bg-gray-50 transition-all disabled:opacity-50"
                    >
                        Cancel
                    </button>
                    <button
                        onClick={handleSend}
                        disabled={isSending || !emails.trim()}
                        className="flex-[2] sm:flex-none px-5 py-2.5 text-sm font-bold text-white bg-indigo-600 rounded-xl hover:bg-indigo-700 shadow-sm transition-all flex items-center justify-center gap-2 disabled:opacity-70 disabled:shadow-none"
                    >
                        {isSending ? (
                            <>
                                <Loader2 className="h-4 w-4 animate-spin" />
                                Sending...
                            </>
                        ) : (
                            <>
                                <Send className="h-4 w-4" />
                                Send Invites
                            </>
                        )}
                    </button>
                </div>

            </div>
        </div>
    )
}
