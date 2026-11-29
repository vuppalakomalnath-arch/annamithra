-- ============================================================================
-- Migration: Fix 42P17 Infinite RLS Recursion Between food_listings and claims
-- ============================================================================
-- Previously:
--   "Active listings are viewable by everyone" on public.food_listings queried public.claims
--   "Claim participants can view claims" on public.claims queried public.food_listings
-- Evaluating SELECT policies across both tables caused PostgreSQL error 42P17
-- (infinite recursion -> HTTP 500 on INSERT ... RETURNING * and claim queries).
--
-- Fix: Use SECURITY DEFINER helper functions so cross-table ownership checks
-- evaluate without re-entering RLS policies on the opposite table.

CREATE OR REPLACE FUNCTION public.is_claim_receiver_for_listing(p_listing_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1
        FROM public.claims c
        WHERE c.listing_id = p_listing_id
          AND c.receiver_id = auth.uid()
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public;

CREATE OR REPLACE FUNCTION public.is_listing_donor(p_listing_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1
        FROM public.food_listings fl
        WHERE fl.id = p_listing_id
          AND fl.donor_id = auth.uid()
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public;

DROP POLICY IF EXISTS "Active listings are viewable by everyone" ON public.food_listings;
CREATE POLICY "Active listings are viewable by everyone"
    ON public.food_listings FOR SELECT
    USING (
        status = 'active'
        OR donor_id = auth.uid()
        OR public.is_claim_receiver_for_listing(id)
    );

DROP POLICY IF EXISTS "Donors can delete own listings without active claims" ON public.food_listings;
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

DROP POLICY IF EXISTS "Claim participants can view claims" ON public.claims;
CREATE POLICY "Claim participants can view claims"
    ON public.claims FOR SELECT
    TO authenticated
    USING (
        receiver_id = auth.uid()
        OR public.is_listing_donor(listing_id)
    );
