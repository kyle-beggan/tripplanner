'use client'

import { Dialog, DialogBackdrop, DialogPanel, DialogTitle } from '@headlessui/react'
import { AlertTriangle, X } from 'lucide-react'

interface ConfirmationModalProps {
    isOpen: boolean
    onClose: () => void
    onConfirm: () => void
    title: string
    message: string
    confirmLabel?: string
    cancelLabel?: string
    isDestructive?: boolean
    isLoading?: boolean
}

export default function ConfirmationModal({
    isOpen,
    onClose,
    onConfirm,
    title,
    message,
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    isDestructive = false,
    isLoading = false
}: ConfirmationModalProps) {
    return (
        <Dialog open={isOpen} onClose={onClose} className="relative z-[150]">
            <DialogBackdrop
                transition
                className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm transition-opacity data-[closed]:opacity-0 data-[enter]:duration-300 data-[leave]:duration-200 data-[enter]:ease-out data-[leave]:ease-in"
            />

            <div className="fixed inset-0 z-10 w-screen overflow-y-auto overscroll-contain">
                <div className="flex min-h-full items-end justify-center p-0 text-center sm:items-center sm:p-4">
                    <DialogPanel
                        transition
                        className="relative w-full transform overflow-hidden rounded-t-3xl sm:rounded-2xl bg-white px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-left shadow-2xl transition-all data-[closed]:translate-y-6 data-[closed]:opacity-0 data-[enter]:duration-300 data-[leave]:duration-200 data-[enter]:ease-out data-[leave]:ease-in sm:my-8 sm:max-w-lg sm:p-6 overscroll-contain"
                    >
                        <div className="flex justify-center pb-3 sm:hidden">
                            <div className="h-1 w-10 rounded-full bg-gray-300" />
                        </div>

                        <div className="absolute right-0 top-0 hidden pr-4 pt-4 sm:block">
                            <button
                                type="button"
                                onClick={onClose}
                                className="rounded-full p-1.5 bg-white text-gray-400 hover:text-gray-600 hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            >
                                <span className="sr-only">Close</span>
                                <X className="h-5 w-5" aria-hidden="true" />
                            </button>
                        </div>
                        <div className="sm:flex sm:items-start">
                            <div className={`mx-auto flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full sm:mx-0 sm:h-10 sm:w-10 ${isDestructive ? 'bg-red-100' : 'bg-blue-100'}`}>
                                <AlertTriangle className={`h-6 w-6 ${isDestructive ? 'text-red-600' : 'text-blue-600'}`} aria-hidden="true" />
                            </div>
                            <div className="mt-3 text-center sm:ml-4 sm:mt-0 sm:text-left">
                                <DialogTitle as="h3" className="text-base font-bold leading-6 text-gray-900">
                                    {title}
                                </DialogTitle>
                                <div className="mt-2">
                                    <p className="text-sm text-gray-500">
                                        {message}
                                    </p>
                                </div>
                            </div>
                        </div>
                        <div className="mt-6 sm:mt-5 sm:flex sm:flex-row-reverse gap-2.5">
                            <button
                                type="button"
                                disabled={isLoading}
                                onClick={onConfirm}
                                className={`inline-flex w-full justify-center rounded-xl px-4 py-3 sm:py-2.5 text-sm font-bold text-white shadow-sm sm:w-auto ${isDestructive
                                    ? 'bg-red-600 hover:bg-red-500 focus-visible:outline-red-600'
                                    : 'bg-indigo-600 hover:bg-indigo-500 focus-visible:outline-indigo-600'
                                    } focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50`}
                            >
                                {isLoading ? 'Processing...' : confirmLabel}
                            </button>
                            <button
                                type="button"
                                disabled={isLoading}
                                onClick={onClose}
                                className="mt-2.5 sm:mt-0 inline-flex w-full justify-center rounded-xl bg-white px-4 py-3 sm:py-2.5 text-sm font-semibold text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 hover:bg-gray-50 sm:w-auto"
                            >
                                {cancelLabel}
                            </button>
                        </div>
                    </DialogPanel>
                </div>
            </div>
        </Dialog>
    )
}
