-- Emoji reactions on Trip Chat messages

CREATE TABLE IF NOT EXISTS public.trip_message_reactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id UUID NOT NULL REFERENCES public.trip_messages(id) ON DELETE CASCADE,
    trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL CHECK (char_length(trim(emoji)) > 0 AND char_length(emoji) <= 16),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (message_id, user_id, emoji)
);

CREATE INDEX IF NOT EXISTS idx_trip_message_reactions_trip_msg
    ON public.trip_message_reactions(trip_id, message_id);

ALTER TABLE public.trip_message_reactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Approved users can view trip message reactions" ON public.trip_message_reactions;
CREATE POLICY "Approved users can view trip message reactions"
    ON public.trip_message_reactions
    FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.trips t
            WHERE t.id = trip_message_reactions.trip_id
        )
    );

DROP POLICY IF EXISTS "RSVP going users, owners, and admins can react to trip messages" ON public.trip_message_reactions;
CREATE POLICY "RSVP going users, owners, and admins can react to trip messages"
    ON public.trip_message_reactions
    FOR INSERT
    WITH CHECK (
        auth.uid() = user_id
        AND (
            EXISTS (
                SELECT 1 FROM public.trip_participants tp
                WHERE tp.trip_id = trip_message_reactions.trip_id
                  AND tp.user_id = auth.uid()
                  AND tp.status = 'going'
            )
            OR EXISTS (
                SELECT 1 FROM public.trips t
                WHERE t.id = trip_message_reactions.trip_id
                  AND t.owner_id = auth.uid()
            )
            OR EXISTS (
                SELECT 1 FROM public.profiles p
                WHERE p.id = auth.uid()
                  AND p.role = 'admin'
            )
        )
    );

DROP POLICY IF EXISTS "Users can remove their own trip message reactions" ON public.trip_message_reactions;
CREATE POLICY "Users can remove their own trip message reactions"
    ON public.trip_message_reactions
    FOR DELETE
    USING (auth.uid() = user_id);

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.trip_message_reactions;
EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
END $$;

NOTIFY pgrst, 'reload schema';
