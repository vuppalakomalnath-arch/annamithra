-- ============================================================================
-- Migration: Final Security Verification Hardening (Profiles Privacy,
-- User Blocks Enforcement, Moderation Evidence Preservation & Table Grants)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. PROTECT public.profiles.is_admin AND public.profiles.phone FROM SCRAPING
-- ----------------------------------------------------------------------------
-- Restrict direct SELECT to public profile attributes only so anonymous and
-- cross-user queries cannot enumerate admins (`is_admin=eq.true`) or scrape phones.
REVOKE SELECT ON public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, full_name, avatar_url, user_type, bio, created_at, updated_at)
    ON public.profiles TO anon, authenticated;

-- Authenticated caller reads only their own private profile fields via RPC
CREATE OR REPLACE FUNCTION public.get_my_private_profile()
RETURNS TABLE (
    id UUID,
    is_admin BOOLEAN,
    phone TEXT
) AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT p.id, p.is_admin, p.phone
    FROM public.profiles p
    WHERE p.id = v_uid;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.get_my_private_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_private_profile() TO authenticated;

-- Counterpart phone is disclosed ONLY to an active participant of an
-- 'approved' or 'completed' claim, and NEVER when a user block exists.
CREATE OR REPLACE FUNCTION public.get_claim_counterpart_phone(p_claim_id UUID)
RETURNS TEXT AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_claim RECORD;
    v_target_user_id UUID;
    v_phone TEXT;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;

    SELECT c.receiver_id, c.status, fl.donor_id
    INTO v_claim
    FROM public.claims c
    JOIN public.food_listings fl ON fl.id = c.listing_id
    WHERE c.id = p_claim_id;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    IF v_claim.status NOT IN ('approved', 'completed') THEN
        RETURN NULL;
    END IF;

    IF v_uid = v_claim.receiver_id THEN
        v_target_user_id := v_claim.donor_id;
    ELSIF v_uid = v_claim.donor_id THEN
        v_target_user_id := v_claim.receiver_id;
    ELSE
        RETURN NULL;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.user_blocks ub
        WHERE (ub.blocker_id = v_claim.donor_id AND ub.blocked_id = v_claim.receiver_id)
           OR (ub.blocker_id = v_claim.receiver_id AND ub.blocked_id = v_claim.donor_id)
    ) THEN
        RETURN NULL;
    END IF;

    SELECT p.phone INTO v_phone
    FROM public.profiles p
    WHERE p.id = v_target_user_id;

    RETURN v_phone;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.get_claim_counterpart_phone(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_claim_counterpart_phone(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. ENFORCE public.user_blocks IN MESSAGING AND CLAIMS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_claim_messaging_allowed(p_claim_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL OR p_claim_id IS NULL THEN
        RETURN FALSE;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.claims c
        JOIN public.food_listings fl ON fl.id = c.listing_id
        WHERE c.id = p_claim_id
          AND (c.receiver_id = v_uid OR fl.donor_id = v_uid)
          AND NOT EXISTS (
              SELECT 1 FROM public.user_blocks ub
              WHERE (ub.blocker_id = fl.donor_id AND ub.blocked_id = c.receiver_id)
                 OR (ub.blocker_id = c.receiver_id AND ub.blocked_id = fl.donor_id)
          )
    );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.is_claim_messaging_allowed(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_claim_messaging_allowed(UUID) TO authenticated;

DROP POLICY IF EXISTS "Claim participants can read messages" ON public.messages;
CREATE POLICY "Claim participants can read messages"
    ON public.messages FOR SELECT
    TO authenticated
    USING (public.is_claim_messaging_allowed(claim_id));

DROP POLICY IF EXISTS "Claim participants can insert messages" ON public.messages;
CREATE POLICY "Claim participants can insert messages"
    ON public.messages FOR INSERT
    TO authenticated
    WITH CHECK (
        sender_id = auth.uid()
        AND public.is_claim_messaging_allowed(claim_id)
    );

-- Block direct message mutation/deletion and restrict INSERT columns
REVOKE ALL ON public.messages FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT (claim_id, sender_id, content) ON public.messages TO authenticated;

-- Enforce user_blocks inside request_food_claim and approve_food_claim
CREATE OR REPLACE FUNCTION public.request_food_claim(
    p_listing_id UUID,
    p_quantity NUMERIC,
    p_notes TEXT DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_user_id UUID;
    v_listing RECORD;
    v_claim_id UUID;
    v_clean_notes TEXT := NULLIF(btrim(COALESCE(p_notes, '')), '');
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required to claim food.' USING ERRCODE = '42501';
    END IF;

    PERFORM public.enforce_rate_limit(v_user_id, 'request_claim', 15, interval '1 hour');

    IF v_clean_notes IS NOT NULL AND char_length(v_clean_notes) > 500 THEN
        RAISE EXCEPTION 'Claim notes must be 500 characters or fewer.';
    END IF;

    SELECT * INTO v_listing
    FROM public.food_listings
    WHERE id = p_listing_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Food listing not found.';
    END IF;
    IF v_listing.status <> 'active' THEN
        RAISE EXCEPTION 'Food listing is no longer active.';
    END IF;
    IF v_listing.safe_pickup_deadline <= now() THEN
        RAISE EXCEPTION 'Food safe pickup deadline has passed.';
    END IF;
    IF v_listing.donor_id = v_user_id THEN
        RAISE EXCEPTION 'Donors cannot claim their own food listings.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.user_blocks ub
        WHERE (ub.blocker_id = v_listing.donor_id AND ub.blocked_id = v_user_id)
           OR (ub.blocker_id = v_user_id AND ub.blocked_id = v_listing.donor_id)
    ) THEN
        RAISE EXCEPTION 'Unable to submit claim for this listing.' USING ERRCODE = '42501';
    END IF;

    IF p_quantity IS NULL OR p_quantity <= 0 THEN
        RAISE EXCEPTION 'Requested quantity must be greater than zero.';
    END IF;
    IF p_quantity > v_listing.available_quantity THEN
        RAISE EXCEPTION 'Requested quantity (%) exceeds available quantity (%).',
            p_quantity, v_listing.available_quantity;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.claims
        WHERE listing_id = p_listing_id
          AND receiver_id = v_user_id
          AND status IN ('pending', 'approved')
    ) THEN
        RAISE EXCEPTION 'You already have an active request for this listing.';
    END IF;

    INSERT INTO public.claims (listing_id, receiver_id, requested_quantity, notes, status)
    VALUES (p_listing_id, v_user_id, p_quantity, v_clean_notes, 'pending')
    RETURNING id INTO v_claim_id;

    INSERT INTO public.notifications (user_id, title, body, type, reference_id)
    VALUES (
        v_listing.donor_id,
        'New Food Request Received',
        format('A neighbor requested %s %s of "%s".', p_quantity, v_listing.unit, v_listing.title),
        'claim_requested',
        v_claim_id
    );

    RETURN v_claim_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.request_food_claim(UUID, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_food_claim(UUID, NUMERIC, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.approve_food_claim(p_claim_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
    v_user_id UUID;
    v_claim RECORD;
    v_listing RECORD;
    v_otp VARCHAR(6);
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_claim FROM public.claims WHERE id = p_claim_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Claim not found.';
    END IF;
    IF v_claim.status <> 'pending' THEN
        RAISE EXCEPTION 'Claim is not in pending status (current status: %).', v_claim.status;
    END IF;

    SELECT * INTO v_listing
    FROM public.food_listings
    WHERE id = v_claim.listing_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Listing not found for this claim.';
    END IF;
    IF v_listing.donor_id <> v_user_id THEN
        RAISE EXCEPTION 'Only the food donor can approve this claim.' USING ERRCODE = '42501';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.user_blocks ub
        WHERE (ub.blocker_id = v_listing.donor_id AND ub.blocked_id = v_claim.receiver_id)
           OR (ub.blocker_id = v_claim.receiver_id AND ub.blocked_id = v_listing.donor_id)
    ) THEN
        RAISE EXCEPTION 'Cannot approve claim while a user block is active.' USING ERRCODE = '42501';
    END IF;

    IF v_listing.safe_pickup_deadline <= now() THEN
        RAISE EXCEPTION 'Cannot approve claim: safe pickup deadline has passed.';
    END IF;
    IF v_listing.available_quantity < v_claim.requested_quantity THEN
        RAISE EXCEPTION 'Insufficient quantity available (Requested: %, Available: %).',
            v_claim.requested_quantity, v_listing.available_quantity;
    END IF;

    v_otp := public.generate_secure_handover_otp();

    UPDATE public.food_listings
    SET
        available_quantity = available_quantity - v_claim.requested_quantity,
        reserved_quantity = reserved_quantity + v_claim.requested_quantity,
        status = CASE
            WHEN (available_quantity - v_claim.requested_quantity) = 0 THEN 'fully_claimed'
            ELSE status
        END,
        updated_at = now()
    WHERE id = v_listing.id;

    UPDATE public.claims
    SET
        status = 'approved',
        handover_otp = v_otp,
        handover_otp_expires_at = GREATEST(now() + interval '2 hours', v_listing.safe_pickup_deadline + interval '2 hours'),
        handover_otp_attempts = 0,
        handover_otp_locked_until = NULL,
        updated_at = now()
    WHERE id = p_claim_id;

    INSERT INTO public.notifications (user_id, title, body, type, reference_id)
    VALUES (
        v_claim.receiver_id,
        'Food Request Approved!',
        format('Your request for %s %s of "%s" was approved! View pickup details and your handover code.',
            v_claim.requested_quantity, v_listing.unit, v_listing.title),
        'claim_approved',
        p_claim_id
    );

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.approve_food_claim(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_food_claim(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. PRESERVE SAFETY REPORTS & AUDIT HISTORY AGAINST LISTING DELETION
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_fk_name TEXT;
BEGIN
    SELECT tc.constraint_name INTO v_fk_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name
     AND tc.table_schema = kcu.table_schema
    WHERE tc.table_schema = 'public'
      AND tc.table_name = 'reports'
      AND tc.constraint_type = 'FOREIGN KEY'
      AND kcu.column_name = 'reported_listing_id'
    LIMIT 1;

    IF v_fk_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.reports DROP CONSTRAINT %I', v_fk_name);
    END IF;

    ALTER TABLE public.reports
        ADD CONSTRAINT reports_reported_listing_id_fkey
        FOREIGN KEY (reported_listing_id) REFERENCES public.food_listings(id) ON DELETE SET NULL;
END $$;

CREATE OR REPLACE FUNCTION public.can_delete_food_listing(p_listing_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL OR p_listing_id IS NULL THEN
        RETURN FALSE;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.food_listings fl
        WHERE fl.id = p_listing_id
          AND fl.donor_id = v_uid
          AND NOT EXISTS (
              SELECT 1 FROM public.claims c
              WHERE c.listing_id = fl.id
                AND c.status IN ('approved', 'completed')
          )
          AND NOT EXISTS (
              SELECT 1 FROM public.reports r
              WHERE r.reported_listing_id = fl.id
                AND r.status = 'pending'
          )
    );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.can_delete_food_listing(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_delete_food_listing(UUID) TO authenticated;

DROP POLICY IF EXISTS "Donors can delete own listings without active claims" ON public.food_listings;
CREATE POLICY "Donors can delete own listings without active claims"
    ON public.food_listings FOR DELETE
    TO authenticated
    USING (public.can_delete_food_listing(id));

-- ----------------------------------------------------------------------------
-- 4. TIGHTEN DIRECT PRIVILEGES ON NOTIFICATIONS, USER_BLOCKS, REPORTS, CLAIMS
-- ----------------------------------------------------------------------------
REVOKE ALL ON public.notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.notifications TO authenticated;
GRANT UPDATE (is_read) ON public.notifications TO authenticated;

REVOKE ALL ON public.user_blocks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT (blocker_id, blocked_id), DELETE ON public.user_blocks TO authenticated;

REVOKE DELETE ON public.reports FROM PUBLIC, anon, authenticated;

REVOKE INSERT, UPDATE, DELETE ON public.claims FROM PUBLIC, anon, authenticated;
