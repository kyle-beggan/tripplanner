-- Add optional custom header background image URL to trips

ALTER TABLE public.trips
    ADD COLUMN IF NOT EXISTS header_image_url TEXT;

NOTIFY pgrst, 'reload schema';
