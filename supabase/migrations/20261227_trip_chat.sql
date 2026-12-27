-- Trip Chat messages, UGC moderation (block/report), and trip_chat notification type

-- 1. Allow 'trip_chat' in notifications.type
ALTER TABLE public.notifications
    DROP CONSTRAINT IF EXISTS notifications_type_check;

ALTER TABLE public.notifications
    ADD CONSTRAINT notifications_type_check
    CHECK (type IN ('activity_added', 'activity_updated', 'activity_reminder', 'trip_chat'));

-- 2. Trip chat messages
CREATE TABLE IF NOT EXISTS public.trip_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    content TEXT NOT NULL CHECK (char_length(trim(content)) > 0 AND char_length(content) <= 2000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trip_messages_trip_created
    ON public.trip_messages(trip_id, created_at DESC);

ALTER TABLE public.trip_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Approved users can view trip messages" ON public.trip_messages;
CREATE POLICY "Approved users can view trip messages"
    ON public.trip_messages
    FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.trips t
            WHERE t.id = trip_messages.trip_id
        )
    );

DROP POLICY IF EXISTS "RSVP going users, owners, and admins can send trip messages" ON public.trip_messages;
CREATE POLICY "RSVP going users, owners, and admins can send trip messages"
    ON public.trip_messages
    FOR INSERT
    WITH CHECK (
        auth.uid() = user_id
        AND (
            EXISTS (
                SELECT 1 FROM public.trip_participants tp
                WHERE tp.trip_id = trip_messages.trip_id
                  AND tp.user_id = auth.uid()
                  AND tp.status = 'going'
            )
            OR EXISTS (
                SELECT 1 FROM public.trips t
                WHERE t.id = trip_messages.trip_id
                  AND t.owner_id = auth.uid()
            )
            OR EXISTS (
                SELECT 1 FROM public.profiles p
                WHERE p.id = auth.uid()
                  AND p.role = 'admin'
            )
        )
    );

DROP POLICY IF EXISTS "Authors, trip owners, and admins can delete trip messages" ON public.trip_messages;
CREATE POLICY "Authors, trip owners, and admins can delete trip messages"
    ON public.trip_messages
    FOR DELETE
    USING (
        auth.uid() = user_id
        OR EXISTS (
            SELECT 1 FROM public.trips t
            WHERE t.id = trip_messages.trip_id
              AND t.owner_id = auth.uid()
        )
        OR EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid()
              AND p.role = 'admin'
        )
    );

-- 3. User blocks (App Store Guideline 1.2 moderation)
CREATE TABLE IF NOT EXISTS public.user_blocks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    blocker_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    blocked_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (blocker_id, blocked_id),
    CHECK (blocker_id <> blocked_id)
);

CREATE INDEX IF NOT EXISTS idx_user_blocks_blocker
    ON public.user_blocks(blocker_id);

CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked
    ON public.user_blocks(blocked_id);

ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own blocks" ON public.user_blocks;
CREATE POLICY "Users manage own blocks"
    ON public.user_blocks
    FOR ALL
    USING (auth.uid() = blocker_id)
    WITH CHECK (auth.uid() = blocker_id);

-- 4. Message reports (App Store Guideline 1.2 moderation)
CREATE TABLE IF NOT EXISTS public.trip_message_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id UUID REFERENCES public.trip_messages(id) ON DELETE SET NULL,
    trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
    reporter_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    reported_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    reason TEXT NOT NULL DEFAULT 'Inappropriate content',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trip_message_reports_trip
    ON public.trip_message_reports(trip_id, created_at DESC);

ALTER TABLE public.trip_message_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can report messages" ON public.trip_message_reports;
CREATE POLICY "Users can report messages"
    ON public.trip_message_reports
    FOR INSERT
    WITH CHECK (auth.uid() = reporter_id);

DROP POLICY IF EXISTS "Admins can view message reports" ON public.trip_message_reports;
CREATE POLICY "Admins can view message reports"
    ON public.trip_message_reports
    FOR SELECT
    USING (
        auth.uid() = reporter_id
        OR EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid()
              AND p.role = 'admin'
        )
    );

-- 5. Enable Supabase Realtime for live chat updates (safe if already added)
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.trip_messages;
EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
END $$;
