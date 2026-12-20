import { NextResponse } from 'next/server'

// Public runtime config for native Capacitor social sign-in (avoids baking OAuth client IDs at build time)
export async function GET() {
    const env = process.env
    return NextResponse.json({
        googleWebClientId:
            env['GOOGLE_CLIENT_ID'] || env['NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID'] || '',
        googleIosClientId:
            env['GOOGLE_IOS_CLIENT_ID'] ||
            env['NEXT_PUBLIC_GOOGLE_IOS_CLIENT_ID'] ||
            '922313092318-76cloh7mk7u14q6o2of2ng01052ovvvg.apps.googleusercontent.com',
        appleClientId:
            env['APPLE_BUNDLE_ID'] || env['NEXT_PUBLIC_APPLE_CLIENT_ID'] || 'com.lfgplaces.app',
    })
}
