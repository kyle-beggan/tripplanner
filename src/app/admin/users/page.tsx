'use client'

import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { getUsers, updateUserStatus, updateUserProfile, deleteUser } from '../actions'
import { Loader2, Shield, User, ArrowLeft, Pencil, X, Save } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import ConfirmationModal from '@/components/ui/ConfirmationModal'
import { useModalViewportLock } from '@/hooks/useModalViewportLock'
import { formatPhoneNumber } from '@/utils/format'
import { toast } from 'sonner'

interface Profile {
    id: string
    email: string
    username: string | null
    first_name: string | null
    last_name: string | null
    full_name: string | null
    phone_number: string | null
    home_airport: string | null
    avatar_url: string | null
    role: 'user' | 'admin'
    status: 'pending' | 'approved' | 'rejected'
    created_at: string
}

export default function AdminPage() {
    const [users, setUsers] = useState<Profile[]>([])
    const [loading, setLoading] = useState(true)
    const [confirmation, setConfirmation] = useState<{
        isOpen: boolean
        title: string
        message: string
        action: () => Promise<void>
        isDestructive: boolean
    }>({
        isOpen: false,
        title: '',
        message: '',
        action: async () => {},
        isDestructive: false,
    })
    const [processingAction, setProcessingAction] = useState(false)

    // Edit User Modal State
    const [editingUser, setEditingUser] = useState<Profile | null>(null)
    const [editFirstName, setEditFirstName] = useState('')
    const [editLastName, setEditLastName] = useState('')
    const [editUsername, setEditUsername] = useState('')
    const [editEmail, setEditEmail] = useState('')
    const [editPhone, setEditPhone] = useState('')
    const [editHomeAirport, setEditHomeAirport] = useState('')
    const [editRole, setEditRole] = useState<'user' | 'admin'>('user')
    const [editStatus, setEditStatus] = useState<'pending' | 'approved' | 'rejected'>('approved')
    const [savingEdit, setSavingEdit] = useState(false)

    const editViewport = useModalViewportLock(Boolean(editingUser))

    useEffect(() => {
        void loadUsers()
    }, [])

    useEffect(() => {
        if (!editingUser || typeof document === 'undefined') return
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !savingEdit) {
                setEditingUser(null)
            }
        }
        document.addEventListener('keydown', onKeyDown)
        return () => document.removeEventListener('keydown', onKeyDown)
    }, [editingUser, savingEdit])

    const loadUsers = async () => {
        setLoading(true)
        const data = await getUsers()
        setUsers(data as Profile[])
        setLoading(false)
    }

    const openEditModal = (u: Profile) => {
        const nameParts = (u.full_name || '').trim().split(/\s+/)
        const fallbackFirst = u.first_name || nameParts[0] || ''
        const fallbackLast = u.last_name || (nameParts.length > 1 ? nameParts.slice(1).join(' ') : '')
        setEditingUser(u)
        setEditFirstName(fallbackFirst)
        setEditLastName(fallbackLast)
        setEditUsername(u.username || '')
        setEditEmail(u.email || '')
        setEditPhone(u.phone_number || '')
        setEditHomeAirport(u.home_airport || '')
        setEditRole(u.role || 'user')
        setEditStatus(u.status || 'pending')
    }

    const handleSaveEdit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!editingUser || savingEdit) return

        setSavingEdit(true)
        try {
            const result = await updateUserProfile(editingUser.id, {
                first_name: editFirstName,
                last_name: editLastName,
                username: editUsername,
                email: editEmail,
                phone_number: editPhone,
                home_airport: editHomeAirport,
                role: editRole,
                status: editStatus,
            })

            if (result.error) {
                toast.error(result.error)
                return
            }

            if (result.user) {
                setUsers((prev) =>
                    prev.map((u) => (u.id === editingUser.id ? (result.user as Profile) : u))
                )
            }

            if (result.emailSent) {
                toast.success('User updated and activation email sent.')
            } else if (result.emailSent === false) {
                toast.warning(
                    `User updated, but the activation email failed to send: ${result.emailError || 'Unknown error'}`
                )
            } else {
                toast.success('User updated successfully.')
            }
            setEditingUser(null)
        } finally {
            setSavingEdit(false)
        }
    }

    const { pendingCount, approvedCount } = useMemo(() => {
        let pending = 0
        let approved = 0
        for (const u of users) {
            if (u.status === 'pending') pending++
            else if (u.status === 'approved') approved++
        }
        return { pendingCount: pending, approvedCount: approved }
    }, [users])

    const handleStatusUpdate = async (userId: string, status: 'approved' | 'rejected') => {
        setProcessingAction(true)
        const previousUsers = users
        setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, status } : u)))

        const result = await updateUserStatus(userId, status)
        if (result.error) {
            toast.error('Failed to update status: ' + result.error)
            setUsers(previousUsers)
        } else {
            if (status === 'approved') {
                if (result.emailSent) {
                    toast.success('User approved and activation email sent.')
                } else if (result.emailSent === false) {
                    toast.warning(
                        `User approved, but the activation email failed to send: ${result.emailError || 'Unknown error'}`
                    )
                } else {
                    toast.success('User approved.')
                }
            } else {
                toast.success('User status updated.')
            }
        }
        setProcessingAction(false)
    }

    const handleMakeAdmin = (userId: string) => {
        setConfirmation({
            isOpen: true,
            title: 'Make Admin',
            message: 'Are you sure you want to make this user an Admin?',
            isDestructive: false,
            action: async () => {
                const result = await updateUserStatus(userId, 'approved', 'admin')
                if (result.error) {
                    toast.error('Failed to update role: ' + result.error)
                } else {
                    setUsers((prev) =>
                        prev.map((u) =>
                            u.id === userId ? { ...u, status: 'approved', role: 'admin' } : u
                        )
                    )
                    if (result.emailSent) {
                        toast.success('User promoted to admin and activation email sent.')
                    } else if (result.emailSent === false) {
                        toast.warning(
                            `User promoted to admin, but the activation email failed to send: ${result.emailError || 'Unknown error'}`
                        )
                    } else {
                        toast.success('User promoted to admin.')
                    }
                }
            },
        })
    }

    const handleDeleteUser = (userId: string) => {
        setConfirmation({
            isOpen: true,
            title: 'Delete User',
            message: 'Are you sure you want to delete this user? This action cannot be undone.',
            isDestructive: true,
            action: async () => {
                const result = await deleteUser(userId)
                if (result.success) {
                    setUsers((prev) => prev.filter((u) => u.id !== userId))
                    toast.success('User deleted.')
                } else {
                    toast.error('Failed to delete user: ' + result.error)
                }
            },
        })
    }

    const executeConfirmation = async () => {
        setProcessingAction(true)
        try {
            await confirmation.action()
            setConfirmation((prev) => ({ ...prev, isOpen: false }))
        } finally {
            setProcessingAction(false)
        }
    }

    if (loading) {
        return (
            <div className="flex items-center justify-center min-h-screen">
                <Loader2 className="h-8 w-8 animate-spin text-gray-500" />
            </div>
        )
    }

    return (
        <div className="p-4 sm:p-8 max-w-7xl mx-auto">
            <div className="mb-6 flex items-center gap-4">
                <Link href="/admin" className="p-2 hover:bg-gray-100 rounded-full transition-colors">
                    <ArrowLeft className="h-5 w-5 text-gray-500" />
                </Link>
                <h1 className="text-2xl font-bold text-gray-900">User Management</h1>
            </div>

            <div className="grid gap-4 md:grid-cols-3 mb-8">
                <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
                    <h3 className="text-gray-500 text-sm font-medium">Total Users</h3>
                    <p className="text-3xl font-bold text-gray-900 mt-2">{users.length}</p>
                </div>
                <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
                    <h3 className="text-gray-500 text-sm font-medium">Pending Approval</h3>
                    <p className="text-3xl font-bold text-indigo-600 mt-2">{pendingCount}</p>
                </div>
                <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
                    <h3 className="text-gray-500 text-sm font-medium">Active Users</h3>
                    <p className="text-3xl font-bold text-green-600 mt-2">{approvedCount}</p>
                </div>
            </div>

            <div className="bg-white shadow-sm rounded-lg overflow-hidden border border-gray-200">
                {/* Mobile View: Cards */}
                <div className="md:hidden divide-y divide-gray-200">
                    {users.map((user) => (
                        <div key={user.id} className="p-4 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center min-w-0">
                                    <div className="h-10 w-10 flex-shrink-0 relative">
                                        {user.avatar_url ? (
                                            <Image
                                                className="h-10 w-10 rounded-full object-cover"
                                                src={user.avatar_url}
                                                alt=""
                                                fill
                                                sizes="40px"
                                            />
                                        ) : (
                                            <div className="h-10 w-10 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-600 font-bold">
                                                {(user.full_name || user.email || '?')
                                                    .charAt(0)
                                                    .toUpperCase()}
                                            </div>
                                        )}
                                    </div>
                                    <div className="ml-3 min-w-0">
                                        <div className="text-sm font-medium text-gray-900 truncate">
                                            {user.full_name || 'No Name'}
                                        </div>
                                        <div className="text-xs text-gray-500 truncate">{user.email}</div>
                                    </div>
                                </div>
                                <span
                                    className={`shrink-0 px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${
                                        user.status === 'approved'
                                            ? 'bg-green-100 text-green-800'
                                            : user.status === 'rejected'
                                              ? 'bg-red-100 text-red-800'
                                              : 'bg-yellow-100 text-yellow-800'
                                    }`}
                                >
                                    {user.status}
                                </span>
                            </div>

                            <div className="flex items-center gap-4 text-xs text-gray-500">
                                <div className="flex items-center gap-1">
                                    {user.role === 'admin' ? (
                                        <Shield className="h-3 w-3" />
                                    ) : (
                                        <User className="h-3 w-3" />
                                    )}
                                    <span className="capitalize">{user.role}</span>
                                </div>
                                <div>Joined: {new Date(user.created_at).toLocaleDateString()}</div>
                            </div>

                            <div className="flex flex-wrap gap-2 pt-2">
                                {user.status === 'pending' && (
                                    <button
                                        onClick={() => handleStatusUpdate(user.id, 'approved')}
                                        disabled={processingAction}
                                        className="flex-1 bg-green-600 text-white text-xs font-bold py-2 px-3 rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                    >
                                        Approve
                                    </button>
                                )}

                                <button
                                    type="button"
                                    onClick={() => openEditModal(user)}
                                    className="flex-1 inline-flex items-center justify-center gap-1 bg-indigo-50 text-indigo-700 text-xs font-semibold py-2 px-3 rounded-lg border border-indigo-200 hover:bg-indigo-100 transition-colors"
                                >
                                    <Pencil className="h-3.5 w-3.5" />
                                    Edit
                                </button>

                                <button
                                    onClick={() => handleMakeAdmin(user.id)}
                                    disabled={user.role === 'admin'}
                                    className={`flex-1 text-xs font-semibold py-2 px-3 rounded-lg border transition-colors ${
                                        user.role === 'admin'
                                            ? 'bg-gray-50 text-gray-400 border-gray-200 cursor-not-allowed'
                                            : 'bg-white text-blue-600 border-blue-200 hover:bg-blue-50'
                                    }`}
                                >
                                    Make Admin
                                </button>

                                <button
                                    onClick={() => handleDeleteUser(user.id)}
                                    className="px-3 bg-red-50 text-red-600 text-xs font-semibold py-2 rounded-lg border border-red-100 hover:bg-red-100 transition-colors"
                                >
                                    Delete
                                </button>
                            </div>
                        </div>
                    ))}
                </div>

                {/* Desktop View: Table */}
                <table className="hidden md:table min-w-full divide-y divide-gray-200">
                    <thead className="bg-gray-50">
                        <tr>
                            <th
                                scope="col"
                                className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider"
                            >
                                User
                            </th>
                            <th
                                scope="col"
                                className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider"
                            >
                                Status
                            </th>
                            <th
                                scope="col"
                                className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider"
                            >
                                Role
                            </th>
                            <th
                                scope="col"
                                className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider"
                            >
                                Actions
                            </th>
                        </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                        {users.map((user) => (
                            <tr key={user.id}>
                                <td className="px-6 py-4 whitespace-nowrap">
                                    <div className="flex items-center">
                                        <div className="h-10 w-10 flex-shrink-0 relative">
                                            {user.avatar_url ? (
                                                <Image
                                                    className="h-10 w-10 rounded-full object-cover"
                                                    src={user.avatar_url}
                                                    alt=""
                                                    fill
                                                    sizes="40px"
                                                />
                                            ) : (
                                                <div className="h-10 w-10 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-600 font-bold">
                                                    {(user.full_name || user.email || '?')
                                                        .charAt(0)
                                                        .toUpperCase()}
                                                </div>
                                            )}
                                        </div>
                                        <div className="ml-4">
                                            <div className="text-sm font-medium text-gray-900">
                                                {user.full_name || 'No Name'}
                                            </div>
                                            <div className="text-sm text-gray-500">{user.email}</div>
                                            {user.username && (
                                                <div className="text-xs text-gray-400">
                                                    @{user.username}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </td>
                                <td className="px-6 py-4 whitespace-nowrap">
                                    <span
                                        className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${
                                            user.status === 'approved'
                                                ? 'bg-green-100 text-green-800'
                                                : user.status === 'rejected'
                                                  ? 'bg-red-100 text-red-800'
                                                  : 'bg-yellow-100 text-yellow-800'
                                        }`}
                                    >
                                        {user.status}
                                    </span>
                                </td>
                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                    <div className="flex items-center gap-1">
                                        {user.role === 'admin' ? (
                                            <Shield className="h-4 w-4" />
                                        ) : (
                                            <User className="h-4 w-4" />
                                        )}
                                        {user.role}
                                    </div>
                                </td>
                                <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-center">
                                    <div className="flex items-center justify-center gap-2">
                                        {user.status === 'pending' && (
                                            <button
                                                onClick={() => handleStatusUpdate(user.id, 'approved')}
                                                disabled={processingAction}
                                                className="text-green-600 hover:text-green-900 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold px-2 py-1 rounded hover:bg-green-50 transition-colors"
                                            >
                                                Approve
                                            </button>
                                        )}

                                        <button
                                            type="button"
                                            onClick={() => openEditModal(user)}
                                            className="text-indigo-600 hover:text-indigo-900 text-xs font-semibold px-2 py-1 rounded hover:bg-indigo-50 transition-colors"
                                        >
                                            Edit
                                        </button>

                                        {user.role !== 'admin' && (
                                            <button
                                                onClick={() => handleMakeAdmin(user.id)}
                                                className="text-blue-600 hover:text-blue-900 text-xs font-semibold px-2 py-1 rounded hover:bg-blue-50 transition-colors"
                                            >
                                                Make Admin
                                            </button>
                                        )}

                                        <button
                                            onClick={() => handleDeleteUser(user.id)}
                                            className="text-red-600 hover:text-red-900 text-xs font-semibold px-2 py-1 rounded hover:bg-red-50 transition-colors"
                                        >
                                            Delete
                                        </button>
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {/* Edit User Modal */}
            {editingUser && typeof document !== 'undefined' &&
                createPortal(
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label={`Edit user ${editingUser.full_name || editingUser.email}`}
                        style={
                            editViewport.isKeyboardOpen && editViewport.height
                                ? {
                                      top: `${editViewport.top}px`,
                                      height: `${editViewport.height}px`,
                                      bottom: 'auto',
                                  }
                                : undefined
                        }
                        className="fixed inset-0 z-[120] flex flex-col justify-end sm:flex-row sm:items-center sm:justify-center p-0 sm:p-4"
                    >
                        <div
                            className="sm:hidden flex-1 w-full bg-gray-900/60 pb-6 -mb-6"
                            onClick={() => !savingEdit && setEditingUser(null)}
                        />
                        <div
                            className="hidden sm:block absolute inset-0 z-0 bg-gray-900/60 backdrop-blur-sm"
                            onClick={() => !savingEdit && setEditingUser(null)}
                        />

                        <form
                            onSubmit={(e) => void handleSaveEdit(e)}
                            className="relative z-10 w-full sm:max-w-lg max-h-[92%] sm:max-h-[90vh] bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden ring-1 ring-black/5 shrink-0"
                        >
                            <div className="flex justify-center pt-2.5 pb-1 sm:hidden shrink-0">
                                <div className="h-1 w-10 rounded-full bg-gray-300" />
                            </div>

                            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between shrink-0">
                                <div className="min-w-0 pr-2">
                                    <h2 className="text-lg font-bold text-gray-900 truncate">
                                        Edit User
                                    </h2>
                                    <p className="text-xs text-gray-500 truncate">
                                        {editingUser.email}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => !savingEdit && setEditingUser(null)}
                                    aria-label="Close"
                                    className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-colors"
                                >
                                    <X className="h-5 w-5" />
                                </button>
                            </div>

                            <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-4">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div>
                                        <label
                                            htmlFor="admin-edit-first-name"
                                            className="block text-xs font-bold uppercase tracking-wider text-gray-500 mb-1"
                                        >
                                            First Name
                                        </label>
                                        <input
                                            id="admin-edit-first-name"
                                            type="text"
                                            value={editFirstName}
                                            onChange={(e) => setEditFirstName(e.target.value)}
                                            className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-base sm:text-sm text-gray-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            htmlFor="admin-edit-last-name"
                                            className="block text-xs font-bold uppercase tracking-wider text-gray-500 mb-1"
                                        >
                                            Last Name
                                        </label>
                                        <input
                                            id="admin-edit-last-name"
                                            type="text"
                                            value={editLastName}
                                            onChange={(e) => setEditLastName(e.target.value)}
                                            className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-base sm:text-sm text-gray-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label
                                        htmlFor="admin-edit-email"
                                        className="block text-xs font-bold uppercase tracking-wider text-gray-500 mb-1"
                                    >
                                        Email
                                    </label>
                                    <input
                                        id="admin-edit-email"
                                        type="email"
                                        required
                                        value={editEmail}
                                        onChange={(e) => setEditEmail(e.target.value)}
                                        className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-base sm:text-sm text-gray-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                    />
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div>
                                        <label
                                            htmlFor="admin-edit-username"
                                            className="block text-xs font-bold uppercase tracking-wider text-gray-500 mb-1"
                                        >
                                            Username
                                        </label>
                                        <input
                                            id="admin-edit-username"
                                            type="text"
                                            value={editUsername}
                                            onChange={(e) => setEditUsername(e.target.value)}
                                            placeholder="username"
                                            className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-base sm:text-sm text-gray-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                        />
                                    </div>
                                    <div>
                                        <label
                                            htmlFor="admin-edit-airport"
                                            className="block text-xs font-bold uppercase tracking-wider text-gray-500 mb-1"
                                        >
                                            Home Airport
                                        </label>
                                        <input
                                            id="admin-edit-airport"
                                            type="text"
                                            maxLength={3}
                                            value={editHomeAirport}
                                            onChange={(e) =>
                                                setEditHomeAirport(e.target.value.toUpperCase())
                                            }
                                            placeholder="e.g. RDU"
                                            className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-base sm:text-sm text-gray-900 uppercase focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label
                                        htmlFor="admin-edit-phone"
                                        className="block text-xs font-bold uppercase tracking-wider text-gray-500 mb-1"
                                    >
                                        Phone Number
                                    </label>
                                    <input
                                        id="admin-edit-phone"
                                        type="tel"
                                        value={editPhone}
                                        onChange={(e) =>
                                            setEditPhone(formatPhoneNumber(e.target.value))
                                        }
                                        placeholder="(555) 555-5555"
                                        className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-base sm:text-sm text-gray-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-3.5">
                                    <div>
                                        <label
                                            htmlFor="admin-edit-status"
                                            className="block text-xs font-bold uppercase tracking-wider text-gray-500 mb-1"
                                        >
                                            Status
                                        </label>
                                        <select
                                            id="admin-edit-status"
                                            value={editStatus}
                                            onChange={(e) =>
                                                setEditStatus(
                                                    e.target.value as
                                                        | 'pending'
                                                        | 'approved'
                                                        | 'rejected'
                                                )
                                            }
                                            className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-base sm:text-sm text-gray-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                        >
                                            <option value="approved">Approved</option>
                                            <option value="pending">Pending</option>
                                            <option value="rejected">Rejected</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label
                                            htmlFor="admin-edit-role"
                                            className="block text-xs font-bold uppercase tracking-wider text-gray-500 mb-1"
                                        >
                                            Role
                                        </label>
                                        <select
                                            id="admin-edit-role"
                                            value={editRole}
                                            onChange={(e) =>
                                                setEditRole(e.target.value as 'user' | 'admin')
                                            }
                                            className="w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-base sm:text-sm text-gray-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                        >
                                            <option value="user">User</option>
                                            <option value="admin">Admin</option>
                                        </select>
                                    </div>
                                </div>
                            </div>

                            <div
                                style={{
                                    paddingBottom: editViewport.isKeyboardOpen
                                        ? '0.75rem'
                                        : 'max(0.875rem, calc(0.75rem + env(safe-area-inset-bottom)))',
                                }}
                                className="px-5 pt-3 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-2.5 shrink-0"
                            >
                                <button
                                    type="button"
                                    disabled={savingEdit}
                                    onClick={() => setEditingUser(null)}
                                    className="px-4 py-2.5 rounded-xl bg-white border border-gray-200 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingEdit}
                                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-bold shadow-sm hover:bg-indigo-700 disabled:opacity-50 transition-colors"
                                >
                                    {savingEdit ? (
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                        <Save className="h-4 w-4" />
                                    )}
                                    Save Changes
                                </button>
                            </div>
                        </form>
                    </div>,
                    document.body
                )}

            <ConfirmationModal
                isOpen={confirmation.isOpen}
                onClose={() => setConfirmation((prev) => ({ ...prev, isOpen: false }))}
                onConfirm={executeConfirmation}
                title={confirmation.title}
                message={confirmation.message}
                isDestructive={confirmation.isDestructive}
                isLoading={processingAction}
            />
        </div>
    )
}
