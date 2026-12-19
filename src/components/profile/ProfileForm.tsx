'use client'

import { useState } from 'react'
import { createClient } from '@/utils/supabase/client'
import { useRouter } from 'next/navigation'
import AvatarUpload from './AvatarUpload'
import ConfirmationModal from '@/components/ui/ConfirmationModal'
import { Loader2, Save, CheckCircle2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { formatPhoneNumber } from '@/utils/format'
import Link from 'next/link'

export default function ProfileForm({ user, profile }: { user: any, profile: any }) {
    const supabase = createClient()
    const router = useRouter()
    const [loading, setLoading] = useState(false)
    const [message, setMessage] = useState<string | null>(null)
    const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false)
    const [deletingAccount, setDeletingAccount] = useState(false)

    const handleDeleteAccount = async () => {
        setDeletingAccount(true)
        try {
            const res = await fetch('/api/account/delete', { method: 'DELETE' })
            const data = await res.json().catch(() => ({}))
            if (!res.ok) {
                toast.error(data.error || 'Failed to delete account.')
                return
            }
            await supabase.auth.signOut().catch(() => {})
            toast.success('Your account has been permanently deleted.')
            window.location.href = '/login'
        } catch {
            toast.error('An error occurred while deleting your account.')
        } finally {
            setDeletingAccount(false)
            setShowDeleteAccountModal(false)
        }
    }

    const [firstName, setFirstName] = useState(profile?.first_name || '')
    const [lastName, setLastName] = useState(profile?.last_name || '')
    const [username, setUsername] = useState(profile?.username || '')
    const [phoneNumber, setPhoneNumber] = useState(profile?.phone_number || '')
    const [textOptIn, setTextOptIn] = useState(profile?.text_opt_in || false)
    const [homeAirport, setHomeAirport] = useState(profile?.home_airport || '')
    const [avatarUrl, setAvatarUrl] = useState(profile?.avatar_url || user?.user_metadata?.avatar_url || '')

    const updateProfile = async (e: React.FormEvent) => {
        e.preventDefault()
        setLoading(true)
        setMessage(null)

        const updates = {
            id: user.id,
            first_name: firstName,
            last_name: lastName,
            full_name: `${firstName} ${lastName}`.trim(),
            username,
            phone_number: phoneNumber,
            text_opt_in: textOptIn,
            home_airport: homeAirport.toUpperCase(),
            avatar_url: avatarUrl,
            updated_at: new Date().toISOString(),
        }

        const { error } = await supabase.from('profiles').upsert(updates)

        if (error) {
            const msg = `Error: ${error.message}`
            setMessage(msg)
            console.error(error)
            toast.error(msg)
        } else {
            setMessage(null)
            toast.success('Profile updated successfully!')
            router.refresh()
        }
        setLoading(false)
    }

    return (
        <div className="max-w-2xl mx-auto space-y-8">
            {/* Avatar Section */}
            <div className="flex justify-center pb-6 border-b border-gray-100">
                <AvatarUpload
                    uid={user.id}
                    url={avatarUrl}
                    onUpload={(url) => {
                        setAvatarUrl(url)
                    }}
                />
            </div>

            <form onSubmit={updateProfile} className="space-y-6">
                <div className="grid grid-cols-1 gap-x-6 gap-y-6 sm:grid-cols-2">
                    {/* ... (First Name and Last Name fields) */}
                    <div>
                        <label htmlFor="first_name" className="block text-sm font-medium leading-6 text-gray-900">
                            First Name <span className="text-red-500">*</span>
                        </label>
                        <div className="mt-2">
                            <input
                                type="text"
                                id="first_name"
                                required
                                value={firstName}
                                onChange={(e) => setFirstName(e.target.value)}
                                className="block w-full rounded-md border-0 py-1.5 text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-indigo-600 sm:text-sm sm:leading-6"
                            />
                        </div>
                    </div>

                    <div>
                        <label htmlFor="last_name" className="block text-sm font-medium leading-6 text-gray-900">
                            Last Name <span className="text-red-500">*</span>
                        </label>
                        <div className="mt-2">
                            <input
                                type="text"
                                id="last_name"
                                required
                                value={lastName}
                                onChange={(e) => setLastName(e.target.value)}
                                className="block w-full rounded-md border-0 py-1.5 text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-indigo-600 sm:text-sm sm:leading-6"
                            />
                        </div>
                    </div>

                    <div className="sm:col-span-2">
                        <label htmlFor="username" className="block text-sm font-medium leading-6 text-gray-900">
                            Username <span className="text-red-500">*</span>
                        </label>
                        <div className="mt-2">
                            <input
                                type="text"
                                id="username"
                                required
                                value={username}
                                onChange={(e) => setUsername(e.target.value)}
                                className="block w-full rounded-md border-0 py-1.5 text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-indigo-600 sm:text-sm sm:leading-6"
                            />
                        </div>
                    </div>

                    <div className="sm:col-span-2">
                        <label htmlFor="email" className="block text-sm font-medium leading-6 text-gray-900">
                            Email Address
                        </label>
                        <div className="mt-2">
                            <input
                                id="email"
                                type="email"
                                disabled
                                value={user.email}
                                className="block w-full rounded-md border-0 py-1.5 text-gray-500 shadow-sm ring-1 ring-inset ring-gray-300 bg-gray-50 sm:text-sm sm:leading-6 cursor-not-allowed"
                            />
                        </div>
                    </div>

                    <div className="sm:col-span-2">
                        <label htmlFor="phone" className="block text-sm font-medium leading-6 text-gray-900">
                            Phone Number <span className="text-red-500">*</span>
                        </label>
                        <div className="mt-2 flex gap-4 items-start">
                            <div className="flex-1">
                                <input
                                    type="tel"
                                    id="phone"
                                    required
                                    value={phoneNumber}
                                    onChange={(e) => setPhoneNumber(formatPhoneNumber(e.target.value))}
                                    className="block w-full rounded-md border-0 py-1.5 text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-indigo-600 sm:text-sm sm:leading-6"
                                    placeholder="555-555-5555"
                                    maxLength={12}
                                />
                            </div>

                            {textOptIn ? (
                                <button
                                    type="button"
                                    onClick={async () => {
                                        const { error } = await supabase
                                            .from('profiles')
                                            .update({ text_opt_in: false })
                                            .eq('id', user.id)

                                        if (error) {
                                            toast.error(`Error: ${error.message}`)
                                        } else {
                                            setTextOptIn(false)
                                            toast.success('Successfully unsubscribed from SMS.')
                                            router.refresh()
                                        }
                                    }}
                                    className="rounded-md bg-white px-3.5 py-2 text-[11px] sm:text-sm font-semibold text-red-600 shadow-sm ring-1 ring-inset ring-red-300 hover:bg-red-50"
                                >
                                    Unsubscribe
                                </button>
                            ) : (
                                <Link
                                    href="/sms-opt-in"
                                    className="rounded-md bg-white px-3.5 py-2 text-[11px] sm:text-sm font-semibold text-indigo-600 shadow-sm ring-1 ring-inset ring-indigo-300 hover:bg-indigo-50"
                                >
                                    SMS Opt-in
                                </Link>
                            )}
                        </div>

                        {textOptIn && (
                            <div className="mt-2 flex items-center gap-1.5 text-xs text-green-600 font-medium">
                                <CheckCircle2 className="h-4 w-4" />
                                Opted in for SMS notifications
                            </div>
                        )}
                        <p className="mt-2 text-xs text-gray-500">
                            Receive trip updates and activity reminders via text message.
                        </p>
                    </div>

                    <div className="sm:col-span-2">
                        <label htmlFor="home_airport" className="block text-sm font-medium leading-6 text-gray-900">
                            Home Airport <span className="text-gray-400 font-normal">(Optional)</span>
                        </label>
                        <div className="mt-2">
                            <input
                                type="text"
                                id="home_airport"
                                value={homeAirport}
                                onChange={(e) => setHomeAirport(e.target.value)}
                                placeholder="e.g. JFK, LHR"
                                className="block w-full rounded-md border-0 py-1.5 text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-indigo-600 sm:text-sm sm:leading-6 uppercase"
                                maxLength={3}
                            />
                            <p className="mt-1 text-xs text-gray-500">Enter your 3-letter airport code (IATA).</p>
                        </div>
                    </div>
                </div >

                <div className="pt-4 border-t border-gray-100 flex justify-center gap-4">
                    <Link href="/privacy" className="text-xs text-gray-400 hover:text-indigo-600 transition-colors">Privacy Policy</Link>
                    <span className="text-gray-200">|</span>
                    <Link href="/terms" className="text-xs text-gray-400 hover:text-indigo-600 transition-colors">Terms of Service</Link>
                </div>

                {message && (
                    <div className={`p-4 rounded-md text-sm ${message.includes('Error') ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>
                        {message}
                    </div>
                )
                }

                <div className="flex justify-end pt-6 border-t border-gray-100">
                    <button
                        type="submit"
                        disabled={loading}
                        className="flex items-center gap-2 rounded-md bg-indigo-600 px-6 py-2.5 text-[11px] sm:text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                    >
                        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                        {loading ? 'Saving...' : 'Save Profile'}
                    </button>
                </div>
            </form>

            {/* Danger Zone: Self-Service Account Deletion (App Store Guideline 5.1.1(v) & Play Store) */}
            <div className="pt-6 border-t border-gray-200">
                <h3 className="text-sm font-semibold text-red-600">Danger Zone</h3>
                <p className="mt-1 text-xs text-gray-500">
                    Permanently delete your LFG Places account, profile, and trip memberships. This action cannot be undone.
                </p>
                <button
                    type="button"
                    onClick={() => setShowDeleteAccountModal(true)}
                    disabled={deletingAccount}
                    className="mt-3 inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-semibold text-red-600 shadow-sm ring-1 ring-inset ring-red-300 hover:bg-red-50 disabled:opacity-50 transition-colors"
                >
                    <Trash2 className="h-3.5 w-3.5" />
                    {deletingAccount ? 'Deleting Account...' : 'Delete Account'}
                </button>
            </div>

            {showDeleteAccountModal && (
                <ConfirmationModal
                    isOpen={showDeleteAccountModal}
                    onClose={() => setShowDeleteAccountModal(false)}
                    onConfirm={handleDeleteAccount}
                    title="Delete Account"
                    message="Are you sure you want to permanently delete your account and personal data? This cannot be undone."
                    confirmLabel="Delete My Account"
                    isDestructive={true}
                    isLoading={deletingAccount}
                />
            )}
        </div>
    )
}
