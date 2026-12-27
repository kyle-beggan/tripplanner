import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'
import { getUserProfile } from '@/utils/get-user-profile'
import TopNav from '@/components/layout/TopNav'
import Sidebar from '@/components/layout/Sidebar'
import BottomTabBar from '@/components/layout/BottomTabBar'
import NativeBridge from '@/components/native/NativeBridge'
import OfflineBanner from '@/components/native/OfflineBanner'
import { Toaster } from 'sonner'

const inter = Inter({ subsets: ['latin'] })

export const metadata: Metadata = {
    title: 'LFG Places',
    description: 'Plan your next group adventure with LFG Places.',
    icons: {
        icon: '/LFGPlaces_logo.png',
        shortcut: '/LFGPlaces_logo.png',
        apple: '/LFGPlaces_logo.png',
    },
    appleWebApp: {
        capable: true,
        title: 'LFG Places',
        statusBarStyle: 'default',
    },
}

export const viewport: Viewport = {
    width: 'device-width',
    initialScale: 1,
    viewportFit: 'cover',
    themeColor: '#ffffff',
}

export default async function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode
}>) {
    const data = await getUserProfile()
    const user = data?.user
    const profile = data?.profile

    // Check if we are in an authenticated state roughly (user exists)
    // Ideally we might want different layouts for login vs app, 
    // but for now we'll conditionally render the chrome
    const showChrome = !!user

    const navUser = user
        ? {
            email: user.email,
            user_metadata: { avatar_url: user.user_metadata?.avatar_url }
        }
        : null

    const navProfile = profile
        ? {
            full_name: profile.full_name,
            username: profile.username,
            avatar_url: profile.avatar_url,
            role: profile.role
        }
        : null

    return (
        <html lang="en" className="h-full bg-gray-50">
            <body className={`${inter.className} h-full`}>
                <NativeBridge userId={user?.id ?? null} />
                <OfflineBanner />
                {showChrome && <TopNav user={navUser} profile={navProfile} />}

                <div className="flex h-full">
                    {showChrome && <Sidebar isAdmin={profile?.role === 'admin'} />}

                    <main
                        className={`flex-1 ${
                            showChrome
                                ? 'lg:pl-64 pt-[calc(3.5rem+env(safe-area-inset-top))] lg:pt-[calc(4rem+env(safe-area-inset-top))] pb-[calc(3.75rem+env(safe-area-inset-bottom)*0.35)] lg:pb-0'
                                : 'pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]'
                        } h-full overflow-auto bg-gray-50/90 transition-colors`}
                    >
                        {children}
                    </main>
                </div>
                {showChrome && <BottomTabBar isAdmin={profile?.role === 'admin'} />}
                <Toaster
                    position="top-center"
                    richColors
                    offset="calc(env(safe-area-inset-top) + 12px)"
                    mobileOffset={{ top: 'calc(env(safe-area-inset-top) + 12px)' }}
                />
            </body>
        </html>
    )
}
