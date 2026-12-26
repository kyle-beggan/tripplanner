import type { CapacitorConfig } from '@capacitor/cli'

const serverUrl = process.env.CAPACITOR_SERVER_URL || 'https://lfgplaces.com'
let extraNavHosts: string[] = []
try {
    const parsedHost = new URL(serverUrl).hostname
    if (parsedHost && parsedHost !== 'lfgplaces.com' && parsedHost !== 'www.lfgplaces.com') {
        extraNavHosts = [parsedHost]
    }
} catch {
    // Ignore invalid URL
}

const config: CapacitorConfig = {
    appId: 'com.lfgplaces.app',
    appName: 'LFG Places',
    webDir: 'mobile/www',
    server: {
        url: serverUrl,
        cleartext: serverUrl.startsWith('http://'),
        errorPath: 'index.html',
        allowNavigation: [
            ...extraNavHosts,
            'lfgplaces.com',
            'www.lfgplaces.com',
            '*.lfgplaces.com',
            'accounts.google.com',
            'appleid.apple.com',
            'm.facebook.com',
            'www.facebook.com',
            '*.supabase.co',
        ],
    },
    ios: {
        contentInset: 'automatic',
        allowsLinkPreview: false,
        scrollEnabled: true,
        backgroundColor: '#f9fafb',
    },
    android: {
        backgroundColor: '#f9fafb',
        allowMixedContent: false,
        captureInput: true,
    },
    plugins: {
        SplashScreen: {
            launchShowDuration: 1500,
            launchAutoHide: true,
            backgroundColor: '#ffffff',
            showSpinner: false,
        },
        StatusBar: {
            overlaysWebView: false,
            style: 'LIGHT',
            backgroundColor: '#ffffff',
        },
        PushNotifications: {
            presentationOptions: ['badge', 'sound', 'alert'],
        },
        Badge: {
            persist: true,
            autoClear: false,
        },
        SocialLogin: {
            providers: {
                google: true,
                apple: true,
                facebook: false,
                twitter: false,
            },
        },
    },
}

export default config
