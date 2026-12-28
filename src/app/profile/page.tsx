import { getUserProfile } from '@/utils/get-user-profile'
import ProfileForm from '@/components/profile/ProfileForm'
import PushNotificationSettings from '@/components/profile/PushNotificationSettings'
import { redirect } from 'next/navigation'

export default async function ProfilePage() {
    const { user, profile } = await getUserProfile()

    if (!user) {
        redirect('/login')
    }

    return (
        <div className="min-h-full py-5 px-4 sm:py-10 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-3xl space-y-6">
                <div className="md:flex md:items-center md:justify-between">
                    <div className="min-w-0 flex-1">
                        <h2 className="text-2xl font-bold leading-7 text-gray-900 sm:truncate sm:text-3xl sm:tracking-tight">
                            My Profile
                        </h2>
                        <p className="mt-1 text-sm text-gray-500">
                            Manage your personal information and profile settings.
                        </p>
                    </div>
                </div>

                <PushNotificationSettings />

                <div className="bg-white shadow-sm ring-1 ring-gray-200/80 rounded-2xl p-5 sm:p-8">
                    <ProfileForm user={user} profile={profile} />
                </div>
            </div>
        </div>
    )
}
