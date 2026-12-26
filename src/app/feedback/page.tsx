import { getUserProfile } from '@/utils/get-user-profile'
import { getFeedbackList } from './actions'
import FeedbackList from './FeedbackList'
import CreateFeedbackButton from './CreateFeedbackButton'

export default async function FeedbackPage() {
    const [feedback, { user, profile }] = await Promise.all([
        getFeedbackList(),
        getUserProfile()
    ])

    const currentUser = user ? {
        id: user.id,
        isAdmin: profile?.role === 'admin'
    } : null

    return (
        <div className="px-4 py-5 sm:p-8 max-w-7xl mx-auto">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-6 sm:mb-8">
                <div>
                    <h1 className="text-2xl font-bold text-gray-900">Feedback</h1>
                    <p className="mt-1 text-sm text-gray-500">
                        Help us improve LFG Places by reporting bugs or requesting features.
                    </p>
                </div>
                <CreateFeedbackButton />
            </div>

            <FeedbackList initialFeedback={feedback} currentUser={currentUser} />
        </div>
    )
}
