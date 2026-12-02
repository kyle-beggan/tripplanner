// Lightweight singleton loader for the Google Maps JavaScript API

declare global {
    interface Window {
        google?: any
        __lfgGoogleMapsInit?: () => void
        gm_authFailure?: () => void
    }
}

let loadPromise: Promise<any> | null = null
let authFailed = false
const authFailureListeners = new Set<() => void>()

export function subscribeGoogleMapsAuthFailure(listener: () => void): () => void {
    if (authFailed) {
        listener()
    }
    authFailureListeners.add(listener)
    return () => {
        authFailureListeners.delete(listener)
    }
}

export function loadGoogleMapsApi(apiKey: string): Promise<any> {
    if (typeof window === 'undefined') {
        return Promise.reject(new Error('Google Maps can only be loaded in the browser.'))
    }

    if (!apiKey) {
        return Promise.reject(new Error('Google Maps API key is not configured.'))
    }

    if (authFailed) {
        return Promise.reject(new Error('Google Maps API authentication failed.'))
    }

    if (window.google?.maps?.Map) {
        return Promise.resolve(window.google.maps)
    }

    if (loadPromise) {
        return loadPromise
    }

    loadPromise = new Promise((resolve, reject) => {
        const previousAuthFailure = window.gm_authFailure
        window.gm_authFailure = () => {
            authFailed = true
            loadPromise = null
            authFailureListeners.forEach((cb) => cb())
            if (typeof previousAuthFailure === 'function') {
                previousAuthFailure()
            }
            reject(new Error('Google Maps API authentication failed. Please verify Maps JavaScript API is enabled and billing is active.'))
        }

        const existingScript = document.getElementById('lfg-google-maps-script') as HTMLScriptElement | null
        if (existingScript) {
            existingScript.addEventListener('load', () => {
                if (window.google?.maps?.Map) {
                    resolve(window.google.maps)
                } else {
                    loadPromise = null
                    reject(new Error('Google Maps failed to initialize.'))
                }
            })
            existingScript.addEventListener('error', () => {
                loadPromise = null
                reject(new Error('Failed to load Google Maps script.'))
            })
            return
        }

        window.__lfgGoogleMapsInit = () => {
            if (window.google?.maps?.Map) {
                resolve(window.google.maps)
            } else {
                loadPromise = null
                reject(new Error('Google Maps failed to initialize.'))
            }
        }

        const script = document.createElement('script')
        script.id = 'lfg-google-maps-script'
        script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly&callback=__lfgGoogleMapsInit`
        script.async = true
        script.defer = true
        script.onerror = () => {
            loadPromise = null
            reject(new Error('Failed to load Google Maps script.'))
        }

        document.head.appendChild(script)
    })

    return loadPromise
}
