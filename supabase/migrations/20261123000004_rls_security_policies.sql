-- ============================================================================
-- Migration 04: Row Level Security (RLS) & Storage Security Policies
-- ============================================================================

-- Enable RLS on all tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.food_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 1. PROFILES POLICIES
-- ----------------------------------------------------------------------------
-- Public can read profile basic info
CREATE POLICY "Public profiles are viewable by everyone"
    ON public.profiles FOR SELECT
    USING (true);

-- Users can update only their own profile
CREATE POLICY "Users can update own profile"
    ON public.profiles FOR UPDATE
    TO authenticated
    USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id);

-- ----------------------------------------------------------------------------
-- 2. FOOD LISTINGS POLICIES
-- ----------------------------------------------------------------------------
-- Everyone can view active food listings (details without exact address are served via discovery RPC)
CREATE POLICY "Active listings are viewable by everyone"
    ON public.food_listings FOR SELECT
    USING (
        status = 'active' 
        OR donor_id = auth.uid()
        OR EXISTS (
            SELECT 1 FROM public.claims c 
            WHERE c.listing_id = food_listings.id 
              AND c.receiver_id = auth.uid()
        )
    );

-- Donors can create listings
CREATE POLICY "Authenticated users can create food listings"
    ON public.food_listings FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = donor_id);

-- Donors can update their own listings
CREATE POLICY "Donors can update own food listings"
    ON public.food_listings FOR UPDATE
    TO authenticated
    USING (auth.uid() = donor_id)
    WITH CHECK (auth.uid() = donor_id);

-- Donors can delete/cancel their own listings if there are no approved claims
CREATE POLICY "Donors can delete own listings without active claims"
    ON public.food_listings FOR DELETE
    TO authenticated
    USING (
        auth.uid() = donor_id 
        AND NOT EXISTS (
            SELECT 1 FROM public.claims c 
            WHERE c.listing_id = food_listings.id 
              AND c.status IN ('approved')
        )
    );

-- Function to check if a user is authorized to see exact pickup address
CREATE OR REPLACE FUNCTION public.can_view_exact_address(p_listing_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.food_listings fl
        WHERE fl.id = p_listing_id 
          AND (
              fl.donor_id = auth.uid()
              OR EXISTS (
                  SELECT 1 FROM public.claims c 
                  WHERE c.listing_id = p_listing_id 
                    AND c.receiver_id = auth.uid() 
                    AND c.status IN ('approved', 'completed')
              )
          )
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE;

-- ----------------------------------------------------------------------------
-- 3. CLAIMS POLICIES
-- ----------------------------------------------------------------------------
-- Participants (Receiver or Donor) can view claims
CREATE POLICY "Claim participants can view claims"
    ON public.claims FOR SELECT
    TO authenticated
    USING (
        receiver_id = auth.uid()
        OR EXISTS (
            SELECT 1 FROM public.food_listings fl
            WHERE fl.id = claims.listing_id 
              AND fl.donor_id = auth.uid()
        )
    );

-- ----------------------------------------------------------------------------
-- 4. DIRECT MESSAGES POLICIES
-- ----------------------------------------------------------------------------
-- Only claim participants can view messages
CREATE POLICY "Claim participants can read messages"
    ON public.messages FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.claims c
            JOIN public.food_listings fl ON c.listing_id = fl.id
            WHERE c.id = messages.claim_id
              AND (c.receiver_id = auth.uid() OR fl.donor_id = auth.uid())
        )
    );

-- Only claim participants can send messages
CREATE POLICY "Claim participants can insert messages"
    ON public.messages FOR INSERT
    TO authenticated
    WITH CHECK (
        sender_id = auth.uid()
        AND EXISTS (
            SELECT 1 FROM public.claims c
            JOIN public.food_listings fl ON c.listing_id = fl.id
            WHERE c.id = messages.claim_id
              AND (c.receiver_id = auth.uid() OR fl.donor_id = auth.uid())
        )
    );

-- ----------------------------------------------------------------------------
-- 5. NOTIFICATIONS POLICIES
-- ----------------------------------------------------------------------------
CREATE POLICY "Users can view own notifications"
    ON public.notifications FOR SELECT
    TO authenticated
    USING (user_id = auth.uid());

CREATE POLICY "Users can update own notifications"
    ON public.notifications FOR UPDATE
    TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 6. REPORTS & USER BLOCKS POLICIES
-- ----------------------------------------------------------------------------
CREATE POLICY "Users can create reports"
    ON public.reports FOR INSERT
    TO authenticated
    WITH CHECK (reporter_id = auth.uid());

CREATE POLICY "Users can view own reports and admins can view all"
    ON public.reports FOR SELECT
    TO authenticated
    USING (
        reporter_id = auth.uid()
        OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_admin = true)
    );

CREATE POLICY "Admins can update reports"
    ON public.reports FOR UPDATE
    TO authenticated
    USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_admin = true));

CREATE POLICY "Users can manage own blocks"
    ON public.user_blocks FOR ALL
    TO authenticated
    USING (blocker_id = auth.uid())
    WITH CHECK (blocker_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 7. STORAGE BUCKETS SETUP
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES 
    ('food-listing-images', 'food-listing-images', true),
    ('avatars', 'avatars', true)
ON CONFLICT (id) DO NOTHING;

-- Public can read images
CREATE POLICY "Public read listing images"
    ON storage.objects FOR SELECT
    USING (bucket_id IN ('food-listing-images', 'avatars'));

-- Authenticated users can upload listing images
CREATE POLICY "Authenticated users can upload listing images"
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (bucket_id IN ('food-listing-images', 'avatars') AND auth.uid() IS NOT NULL);

-- ----------------------------------------------------------------------------
-- 8. SUPABASE REALTIME REPLICATION CONFIGURATION
-- ----------------------------------------------------------------------------
-- Add tables to supabase_realtime publication
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.claims, public.messages, public.notifications;
    END IF;
END $$;
