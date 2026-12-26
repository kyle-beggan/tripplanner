/** @type {import('next').NextConfig} */
const nextConfig = {
    allowedDevOrigins: ['192.168.1.15', 'localhost'],
    serverExternalPackages: ['firebase-admin'],
    experimental: {
        optimizePackageImports: ['@headlessui/react', 'lucide-react', 'date-fns'],
    },
    images: {
        formats: ['image/avif', 'image/webp'],
        remotePatterns: [
            {
                protocol: 'https',
                hostname: 'lh3.googleusercontent.com',
            },
            {
                protocol: 'https',
                hostname: 'platform-lookaside.fbsbx.com',
            },
            {
                protocol: 'https',
                hostname: 'avatars.githubusercontent.com', // Optional
            },
            {
                protocol: 'https',
                hostname: 'qkzeilmjdsrqsioklbst.supabase.co',
            },
        ],
    },
};

module.exports = nextConfig;
