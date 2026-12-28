-- Marauder's Map: opt-in live attendee geolocation & spot check-ins per trip

CREATE TABLE IF NOT EXISTS public.trip_member_locations (
    trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    lat DOUBLE PRECISION NOT NULL CHECK (lat >= -90 AND lat <= 90),
    lng DOUBLE PRECISION NOT NULL CHECK (lng >= -180 AND lng <= 180),
    accuracy DOUBLE PRECISION,
    source TEXT NOT NULL DEFAULT 'gps' CHECK (source IN ('gps', 'manual', 'spot')),
    status_note TEXT CHECK (status_note IS NULL OR char_length(status_note) <= 120),
    spot_name TEXT CHECK (spot_name IS NULL OR char_length(spot_name) <= 120),
    sharing_enabled BOOLEAN NOT NULL DEFAULT true,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (trip_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_trip_member_locations_trip_updated
    ON public.trip_member_locations(trip_id, updated_at DESC);

ALTER TABLE public.trip_member_locations ENABLE ROW LEVEL SECURITY;

-- Only RSVP'd "going" attendees, the trip owner, or admins can view trip locations
DROP POLICY IF EXISTS "Trip squad can view member locations" ON public.trip_member_locations;
CREATE POLICY "Trip squad can view member locations"
    ON public.trip_member_locations
    FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.trip_participants tp
            WHERE tp.trip_id = trip_member_locations.trip_id
              AND tp.user_id = auth.uid()
              AND tp.status = 'going'
        )
        OR EXISTS (
            SELECT 1 FROM public.trips t
            WHERE t.id = trip_member_locations.trip_id
              AND t.owner_id = auth.uid()
        )
        OR EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid()
              AND p.role = 'admin'
        )
    );

-- Users can only insert/update/delete their own location row (and must be going, owner, or admin)
DROP POLICY IF EXISTS "Trip squad members can insert own location" ON public.trip_member_locations;
CREATE POLICY "Trip squad members can insert own location"
    ON public.trip_member_locations
    FOR INSERT
    WITH CHECK (
        auth.uid() = user_id
        AND (
            EXISTS (
                SELECT 1 FROM public.trip_participants tp
                WHERE tp.trip_id = trip_member_locations.trip_id
                  AND tp.user_id = auth.uid()
                  AND tp.status = 'going'
            )
            OR EXISTS (
                SELECT 1 FROM public.trips t
                WHERE t.id = trip_member_locations.trip_id
                  AND t.owner_id = auth.uid()
            )
            OR EXISTS (
                SELECT 1 FROM public.profiles p
                WHERE p.id = auth.uid()
                  AND p.role = 'admin'
            )
        )
    );

DROP POLICY IF EXISTS "Trip squad members can update own location" ON public.trip_member_locations;
CREATE POLICY "Trip squad members can update own location"
    ON public.trip_member_locations
    FOR UPDATE
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Trip squad members can delete own location" ON public.trip_member_locations;
CREATE POLICY "Trip squad members can delete own location"
    ON public.trip_member_locations
    FOR DELETE
    USING (auth.uid() = user_id);

-- Enable Supabase Realtime so pins update live across devices
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.trip_member_locations;
EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
END $$;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';
