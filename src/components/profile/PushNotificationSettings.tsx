'use client'

import { useCallback, useEffect, useState } from 'react'
import { Bell, CheckCircle2, AlertCircle, Loader2, RefreshCw, Send } from 'lucide-react'
import { toast } from 'sonner'
import { getNativePlatform, isNativeApp } from '@/lib/native'

interface DeviceStatus {
    deviceCount: number
    platforms: string[]
    lastUpdated: string | null
    firebaseConfigured: boolean
    tableError: string | null
}

export default function PushNotificationSettings() {
    const [platform, setPlatform] = useState<'ios' | 'android' | 'web'>('web')
    const [permission, setPermission] = useState<string>('checking')
    const [deviceStatus, setDeviceStatus] = useState<DeviceStatus | null>(null)
    const [lastError, setLastError] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const [testing, setTesting] = useState(false)

    const refreshStatus = useCallback(async () => {
        const currentPlatform = getNativePlatform()
        setPlatform(currentPlatform)

        if (isNativeApp()) {
            try {
                const { PushNotifications } = await import('@capacitor/push-notifications')
                const status = await PushNotifications.checkPermissions()
                setPermission(status.receive)
            } catch (err) {
                setPermission('error')
                setLastError(err instanceof Error ? err.message : 'Unable to check native push permissions')
            }
        } else {
            setPermission('web')
        }

        try {
            const res = await fetch('/api/devices', { cache: 'no-store' })
            if (res.ok) {
                const data = (await res.json()) as DeviceStatus
                setDeviceStatus(data)
            }
        } catch {
            // Ignore offline errors
        }
    }, [])

    useEffect(() => {
        void refreshStatus()
    }, [refreshStatus])

    const handleEnablePush = async () => {
        if (!isNativeApp()) {
            toast.info('Open LFG Places in the iOS or Android app to enable mobile push notifications.')
            return
        }

        setBusy(true)
        setLastError(null)
        try {
            const { PushNotifications } = await import('@capacitor/push-notifications')
            const current = await PushNotifications.checkPermissions()
            let receive = current.receive

            if (receive === 'prompt' || receive === 'prompt-with-rationale') {
                const req = await PushNotifications.requestPermissions()
                receive = req.receive
            }

            setPermission(receive)

            if (receive !== 'granted') {
                const msg = 'Notifications are disabled in your phone Settings. Open Settings → Apps → LFG Places → Notifications and turn on Allow Notifications.'
                setLastError(msg)
                toast.error('Notifications are turned off in phone Settings')
                return
            }

            // Wait briefly for token or registrationError event
            const tokenResult = await new Promise<{ token?: string; error?: string }>((resolve) => {
                let settled = false
                const finish = (val: { token?: string; error?: string }) => {
                    if (settled) return
                    settled = true
                    void regHandle?.remove()
                    void errHandle?.remove()
                    clearTimeout(timeout)
                    resolve(val)
                }

                let regHandle: { remove: () => Promise<void> } | undefined
                let errHandle: { remove: () => Promise<void> } | undefined

                const timeout = setTimeout(() => {
                    finish({ error: 'Timed out waiting for APNs/FCM token. Make sure this build was installed with Push Notifications & Firebase enabled.' })
                }, 8000)

                void (async () => {
                    regHandle = await PushNotifications.addListener('registration', (t) => {
                        finish({ token: t.value })
                    })
                    errHandle = await PushNotifications.addListener('registrationError', (e) => {
                        finish({ error: typeof e?.error === 'string' ? e.error : JSON.stringify(e) })
                    })
                    await PushNotifications.register()
                })()
            })

            if (tokenResult.error) {
                setLastError(tokenResult.error)
                toast.error(tokenResult.error)
                return
            }

            if (tokenResult.token) {
                const saveRes = await fetch('/api/devices', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        token: tokenResult.token,
                        platform: getNativePlatform(),
                    }),
                })
                if (!saveRes.ok) {
                    const data = await saveRes.json().catch(() => ({}))
                    throw new Error(data.error || 'Failed to save push token to server')
                }
                toast.success('Device registered for push notifications!')
            }

            await refreshStatus()
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Push registration failed'
            setLastError(msg)
            toast.error(msg)
        } finally {
            setBusy(false)
        }
    }

    const handleSendTest = async () => {
        setTesting(true)
        setLastError(null)
        try {
            const res = await fetch('/api/notifications/test', { method: 'POST' })
            const data = (await res.json()) as {
                sentCount?: number
                failCount?: number
                errors?: string[]
                firebaseConfigured?: boolean
            }

            if (data.sentCount && data.sentCount > 0) {
                toast.success(`Test push sent to ${data.sentCount} device${data.sentCount > 1 ? 's' : ''}!`)
            } else {
                const errMsg = data.errors?.[0] || (!data.firebaseConfigured ? 'Firebase Admin is not configured on the server' : 'No push sent')
                setLastError(errMsg)
                toast.error(errMsg)
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Failed to send test push'
            setLastError(msg)
            toast.error(msg)
        } finally {
            setTesting(false)
        }
    }

    return (
        <div className="bg-white shadow-sm ring-1 ring-gray-200/80 rounded-2xl p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3 mb-4">
                <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                        <Bell className="h-5 w-5" />
                    </div>
                    <div>
                        <h3 className="text-base font-bold text-gray-900">Mobile Push Notifications</h3>
                        <p className="text-xs text-gray-500">
                            Receive phone alerts for Trip Chat and activity updates.
                        </p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => void refreshStatus()}
                    aria-label="Refresh push status"
                    className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-colors"
                >
                    <RefreshCw className="h-4 w-4" />
                </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mb-4 text-xs">
                <div className="rounded-xl bg-gray-50 border border-gray-100 px-3 py-2.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Device Mode</p>
                    <p className="mt-0.5 font-semibold text-gray-900">
                        {platform === 'ios' ? 'iOS Native App' : platform === 'android' ? 'Android Native App' : 'Web Browser'}
                    </p>
                </div>

                <div className="rounded-xl bg-gray-50 border border-gray-100 px-3 py-2.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">OS Permission</p>
                    <p className="mt-0.5 font-semibold flex items-center gap-1 text-gray-900">
                        {permission === 'granted' ? (
                            <>
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Allowed
                            </>
                        ) : permission === 'denied' ? (
                            <>
                                <AlertCircle className="h-3.5 w-3.5 text-red-600" /> Denied in Settings
                            </>
                        ) : permission === 'web' ? (
                            'Open Mobile App'
                        ) : (
                            'Not Enabled Yet'
                        )}
                    </p>
                </div>

                <div className="rounded-xl bg-gray-50 border border-gray-100 px-3 py-2.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Registered Devices</p>
                    <p className="mt-0.5 font-semibold text-gray-900">
                        {deviceStatus ? (
                            deviceStatus.deviceCount > 0
                                ? `${deviceStatus.deviceCount} connected (${deviceStatus.platforms.join(', ')})`
                                : 'None registered yet'
                        ) : (
                            'Checking...'
                        )}
                    </p>
                </div>
            </div>

            {deviceStatus && !deviceStatus.firebaseConfigured && (
                <div className="mb-4 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
                    Server Firebase credentials (`FIREBASE_SERVICE_ACCOUNT_JSON`) are not active yet on this server.
                </div>
            )}

            {lastError && (
                <div className="mb-4 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800 break-words">
                    {lastError}
                </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
                {platform !== 'web' && (
                    <button
                        type="button"
                        onClick={() => void handleEnablePush()}
                        disabled={busy}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 transition-all"
                    >
                        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />}
                        {deviceStatus && deviceStatus.deviceCount > 0 ? 'Re-Register This Phone' : 'Enable Push Notifications'}
                    </button>
                )}

                <button
                    type="button"
                    onClick={() => void handleSendTest()}
                    disabled={testing}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-gray-900 shadow-xs ring-1 ring-inset ring-gray-200 hover:bg-gray-50 disabled:opacity-50 transition-all"
                >
                    {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4 text-indigo-600" />}
                    Send Test Push
                </button>
            </div>
        </div>
    )
}
