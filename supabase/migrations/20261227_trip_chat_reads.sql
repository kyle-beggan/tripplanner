-- Track per-user read status for Trip Chat unread badge counts

CREATE TABLE IF NOT EXISTS public.trip_chat_reads (
    trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    last_read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (trip_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_trip_chat_reads_user
    ON public.trip_chat_reads(user_id, trip_id);

ALTER TABLE public.trip_chat_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own trip chat read status" ON public.trip_chat_reads;
CREATE POLICY "Users manage own trip chat read status"
    ON public.trip_chat_reads
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

NOTIFY pgrst, 'reload schema';
