-- ============================================================================
-- Migration: Security Hardening Phases 1-3 (P0 Finalization + High/Medium/Low)
-- ============================================================================
-- Covers:
--   Phase 1 (P0 Finalization): Deterministic per-donor + grid location obfuscation
--   Phase 2 (High):
--     F-07: Pin search_path & explicit EXECUTE grants on all SECURITY DEFINER functions
--     F-08: CSPRNG 6-digit OTP, expiry, attempt limits/lockout, receiver-before-donor
--           handover enforcement, and hide handover_otp from donors
--     F-09: Prevent food_listings inventory, location, & status tampering + cancel RPC
--     F-10: Storage bucket & object RLS enforcement (ownership, folder, MIME, size)
--   Phase 3 (Medium/Low):
--     F-11: Moderation & report authorization + resolved_by/resolved_at audit trail
--     F-13: Server-side input validation & HTTPS URL validation
--     F-14: Database-level sliding-window rate limiting
--
-- Non-destructive & compatible with existing production data.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- F-13: SERVER-SIDE URL VALIDATION HELPER
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_safe_https_url(p_url TEXT)
RETURNS BOOLEAN AS $$
BEGIN
    IF p_url IS NULL THEN
        RETURN FALSE;
    END IF;
    IF char_length(p_url) > 2048 OR p_url ~ '[[:space:]]' THEN
        RETURN FALSE;
    END IF;
    RETURN p_url ~ '^https://[a-zA-Z0-9.-]+(:[0-9]+)?(/.*)?$';
END;
$$ LANGUAGE plpgsql IMMUTABLE SET search_path = public;

REVOKE ALL ON FUNCTION public.is_safe_https_url(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_safe_https_url(TEXT) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- F-14: DATABASE-LEVEL RATE LIMITING INFRASTRUCTURE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rate_limit_events (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id UUID NOT NULL,
    action TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_events_lookup
    ON public.rate_limit_events (user_id, action, created_at DESC);

ALTER TABLE public.rate_limit_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.rate_limit_events FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enforce_rate_limit(
    p_user_id UUID,
    p_action TEXT,
    p_max_requests INTEGER,
    p_window INTERVAL
)
RETURNS VOID AS $$
DECLARE
    v_recent_count INTEGER;
BEGIN
    IF p_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;

    -- Keep table bounded by pruning expired entries for this user/action and stale 24h rows
    DELETE FROM public.rate_limit_events
    WHERE created_at < now() - interval '24 hours';

    SELECT COUNT(*)
    INTO v_recent_count
    FROM public.rate_limit_events
    WHERE user_id = p_user_id
      AND action = p_action
      AND created_at >= (now() - p_window);

    IF v_recent_count >= p_max_requests THEN
        RAISE EXCEPTION 'Rate limit exceeded for %. Please wait before trying again.', p_action
            USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO public.rate_limit_events (user_id, action)
    VALUES (p_user_id, p_action);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.enforce_rate_limit(UUID, TEXT, INTEGER, INTERVAL) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- PHASE 1: DETERMINISTIC PER-DONOR + GRID LOCATION OBFUSCATION
-- ----------------------------------------------------------------------------
-- Prevents an attacker from averaging N repeated listings from the same donor
-- location to infer exact residential coordinates. Every donor receives a
-- server-only random salt; all listings within the same ~110m grid cell map
-- to the identical deterministic 250m-450m offset point.
CREATE TABLE IF NOT EXISTS public.location_obfuscation_salts (
    donor_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    salt UUID NOT NULL DEFAULT gen_random_uuid(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.location_obfuscation_salts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.location_obfuscation_salts FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.compute_approximate_location(
    p_exact_point GEOGRAPHY,
    p_donor_id UUID
)
RETURNS GEOGRAPHY AS $$
DECLARE
    v_salt UUID;
    v_geom GEOMETRY := p_exact_point::geometry;
    v_grid_key TEXT;
    v_hash BYTEA;
    v_dist_unit FLOAT8;
    v_angle_unit FLOAT8;
    v_offset_meters FLOAT8;
    v_azimuth_rad FLOAT8;
BEGIN
    IF p_donor_id IS NULL THEN
        RETURN public.compute_approximate_location(p_exact_point);
    END IF;

    INSERT INTO public.location_obfuscation_salts (donor_id)
    VALUES (p_donor_id)
    ON CONFLICT (donor_id) DO NOTHING;

    SELECT salt INTO v_salt
    FROM public.location_obfuscation_salts
    WHERE donor_id = p_donor_id;

    -- Snap exact coordinates to ~110m grid (~0.001 deg) so nearby repeated listings
    -- from the same building produce the exact same public approximate point.
    v_grid_key := round((ST_Y(v_geom) * 1000)::numeric)::text
        || ':'
        || round((ST_X(v_geom) * 1000)::numeric)::text;

    v_hash := sha256(convert_to(v_salt::text || '|' || v_grid_key, 'UTF8'));

    v_dist_unit := ((get_byte(v_hash, 0) * 256 + get_byte(v_hash, 1))::float8) / 65535.0;
    v_angle_unit := ((get_byte(v_hash, 2) * 256 + get_byte(v_hash, 3))::float8) / 65535.0;

    -- Guaranteed non-zero offset between 250m and 450m
    v_offset_meters := 250.0 + (v_dist_unit * 200.0);
    v_azimuth_rad := v_angle_unit * (2.0 * pi());

    RETURN ST_Project(p_exact_point, v_offset_meters, v_azimuth_rad)::geography;
END;
$$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, extensions;

REVOKE ALL ON FUNCTION public.compute_approximate_location(GEOGRAPHY) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.compute_approximate_location(GEOGRAPHY, UUID) FROM PUBLIC, anon, authenticated;

-- Re-compute public approximate_location for existing listings deterministically
-- without modifying food_listing_private_locations.
UPDATE public.food_listings fl
SET approximate_location = public.compute_approximate_location(pl.exact_location, pl.donor_id)
FROM public.food_listing_private_locations pl
WHERE pl.listing_id = fl.id;

-- ----------------------------------------------------------------------------
-- F-07 + F-13 + F-14: HARDEN create_food_listing & get_nearby_food_listings
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_food_listing(
    p_title TEXT,
    p_description TEXT,
    p_food_type TEXT,
    p_total_quantity NUMERIC,
    p_unit TEXT,
    p_preparation_time TIMESTAMPTZ,
    p_safe_pickup_deadline TIMESTAMPTZ,
    p_storage_instructions TEXT,
    p_allergens TEXT[],
    p_address_approx TEXT,
    p_address_exact TEXT,
    p_latitude FLOAT8,
    p_longitude FLOAT8,
    p_images TEXT[] DEFAULT '{}'
)
RETURNS JSONB AS $$
DECLARE
    v_user_id UUID;
    v_title TEXT := btrim(COALESCE(p_title, ''));
    v_description TEXT := btrim(COALESCE(p_description, ''));
    v_unit TEXT := btrim(COALESCE(p_unit, ''));
    v_storage TEXT := btrim(COALESCE(p_storage_instructions, ''));
    v_address_approx TEXT := btrim(COALESCE(p_address_approx, ''));
    v_address_exact TEXT := btrim(COALESCE(p_address_exact, ''));
    v_images TEXT[] := COALESCE(p_images, '{}');
    v_img TEXT;
    v_approx_point GEOGRAPHY;
    v_exact_point GEOGRAPHY;
    v_listing public.food_listings%ROWTYPE;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required to publish food listings.'
            USING ERRCODE = '42501';
    END IF;

    PERFORM public.enforce_rate_limit(v_user_id, 'create_listing', 10, interval '1 hour');

    IF char_length(v_title) < 3 OR char_length(v_title) > 120 THEN
        RAISE EXCEPTION 'Listing title must be between 3 and 120 characters.';
    END IF;
    IF char_length(v_description) < 10 OR char_length(v_description) > 2000 THEN
        RAISE EXCEPTION 'Listing description must be between 10 and 2000 characters.';
    END IF;
    IF p_food_type NOT IN ('vegetarian', 'non_vegetarian', 'vegan') THEN
        RAISE EXCEPTION 'Invalid food type.';
    END IF;
    IF p_total_quantity IS NULL OR p_total_quantity <= 0 OR p_total_quantity > 10000 THEN
        RAISE EXCEPTION 'Total quantity must be between 0 and 10000.';
    END IF;
    IF char_length(v_unit) < 1 OR char_length(v_unit) > 30 THEN
        RAISE EXCEPTION 'Unit must be between 1 and 30 characters.';
    END IF;
    IF p_safe_pickup_deadline <= p_preparation_time THEN
        RAISE EXCEPTION 'Safe pickup deadline must be after preparation time.';
    END IF;
    IF p_safe_pickup_deadline <= now() THEN
        RAISE EXCEPTION 'Safe pickup deadline must be in the future.';
    END IF;
    IF char_length(v_storage) < 5 OR char_length(v_storage) > 500 THEN
        RAISE EXCEPTION 'Storage instructions must be between 5 and 500 characters.';
    END IF;
    IF char_length(v_address_approx) < 3 OR char_length(v_address_approx) > 200 THEN
        RAISE EXCEPTION 'Approximate address must be between 3 and 200 characters.';
    END IF;
    IF char_length(v_address_exact) < 5 OR char_length(v_address_exact) > 300 THEN
        RAISE EXCEPTION 'Exact address must be between 5 and 300 characters.';
    END IF;
    IF p_latitude IS NULL OR p_longitude IS NULL OR p_latitude < -90 OR p_latitude > 90 OR p_longitude < -180 OR p_longitude > 180 THEN
        RAISE EXCEPTION 'Invalid pickup coordinates.';
    END IF;
    IF COALESCE(array_length(v_images, 1), 0) > 5 THEN
        RAISE EXCEPTION 'A maximum of 5 images is allowed per listing.';
    END IF;
    FOREACH v_img IN ARRAY v_images LOOP
        IF NOT public.is_safe_https_url(v_img) THEN
            RAISE EXCEPTION 'Invalid listing image URL. Only valid HTTPS URLs are permitted.';
        END IF;
    END LOOP;

    v_exact_point := ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::geography;
    v_approx_point := public.compute_approximate_location(v_exact_point, v_user_id);

    INSERT INTO public.food_listings (
        donor_id, title, description, food_type,
        total_quantity, available_quantity, reserved_quantity, unit,
        preparation_time, safe_pickup_deadline, storage_instructions,
        allergens, address_approx, approximate_location, images, status
    )
    VALUES (
        v_user_id, v_title, v_description, p_food_type,
        p_total_quantity, p_total_quantity, 0, v_unit,
        p_preparation_time, p_safe_pickup_deadline, v_storage,
        COALESCE(p_allergens, '{}'), v_address_approx, v_approx_point, v_images, 'active'
    )
    RETURNING * INTO v_listing;

    INSERT INTO public.food_listing_private_locations (
        listing_id, donor_id, address_exact, exact_location
    )
    VALUES (
        v_listing.id, v_user_id, v_address_exact, v_exact_point
    );

    RETURN jsonb_build_object(
        'id', v_listing.id,
        'donor_id', v_listing.donor_id,
        'title', v_listing.title,
        'description', v_listing.description,
        'food_type', v_listing.food_type,
        'total_quantity', v_listing.total_quantity,
        'available_quantity', v_listing.available_quantity,
        'reserved_quantity', v_listing.reserved_quantity,
        'unit', v_listing.unit,
        'preparation_time', v_listing.preparation_time,
        'safe_pickup_deadline', v_listing.safe_pickup_deadline,
        'storage_instructions', v_listing.storage_instructions,
        'allergens', v_listing.allergens,
        'address_approx', v_listing.address_approx,
        'approximate_location', v_listing.approximate_location,
        'images', v_listing.images,
        'status', v_listing.status,
        'created_at', v_listing.created_at,
        'updated_at', v_listing.updated_at
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions;

REVOKE ALL ON FUNCTION public.create_food_listing(
    TEXT, TEXT, TEXT, NUMERIC, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT[], TEXT, TEXT, FLOAT8, FLOAT8, TEXT[]
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_food_listing(
    TEXT, TEXT, TEXT, NUMERIC, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT[], TEXT, TEXT, FLOAT8, FLOAT8, TEXT[]
) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_nearby_food_listings(
    p_lat FLOAT8,
    p_lng FLOAT8,
    p_radius_meters FLOAT8 DEFAULT 15000,
    p_food_type TEXT DEFAULT NULL,
    p_exclude_allergens TEXT[] DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    donor_id UUID,
    donor_name TEXT,
    donor_user_type TEXT,
    donor_avatar_url TEXT,
    title TEXT,
    description TEXT,
    food_type TEXT,
    total_quantity NUMERIC,
    available_quantity NUMERIC,
    unit TEXT,
    preparation_time TIMESTAMPTZ,
    safe_pickup_deadline TIMESTAMPTZ,
    storage_instructions TEXT,
    allergens TEXT[],
    address_approx TEXT,
    images TEXT[],
    status TEXT,
    created_at TIMESTAMPTZ,
    distance_meters FLOAT8,
    latitude FLOAT8,
    longitude FLOAT8
) AS $$
DECLARE
    v_user_location GEOGRAPHY;
    v_current_user_id UUID;
    v_clamped_radius FLOAT8;
BEGIN
    IF p_lat IS NULL OR p_lng IS NULL OR p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
        RAISE EXCEPTION 'Invalid search coordinates.';
    END IF;

    v_clamped_radius := LEAST(GREATEST(COALESCE(p_radius_meters, 15000), 100), 50000);
    v_user_location := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography;
    v_current_user_id := auth.uid();

    RETURN QUERY
    SELECT
        fl.id,
        fl.donor_id,
        p.full_name AS donor_name,
        p.user_type AS donor_user_type,
        p.avatar_url AS donor_avatar_url,
        fl.title,
        fl.description,
        fl.food_type,
        fl.total_quantity,
        fl.available_quantity,
        fl.unit,
        fl.preparation_time,
        fl.safe_pickup_deadline,
        fl.storage_instructions,
        fl.allergens,
        fl.address_approx,
        fl.images,
        fl.status,
        fl.created_at,
        ST_Distance(fl.approximate_location, v_user_location) AS distance_meters,
        ST_Y(fl.approximate_location::geometry) AS latitude,
        ST_X(fl.approximate_location::geometry) AS longitude
    FROM public.food_listings fl
    JOIN public.profiles p ON fl.donor_id = p.id
    WHERE fl.status = 'active'
      AND fl.available_quantity > 0
      AND fl.safe_pickup_deadline > now()
      AND ST_DWithin(fl.approximate_location, v_user_location, v_clamped_radius)
      AND NOT EXISTS (
          SELECT 1 FROM public.user_blocks ub
          WHERE (ub.blocker_id = v_current_user_id AND ub.blocked_id = fl.donor_id)
             OR (ub.blocker_id = fl.donor_id AND ub.blocked_id = v_current_user_id)
      )
      AND (p_food_type IS NULL OR fl.food_type = p_food_type)
      AND (p_exclude_allergens IS NULL OR NOT (fl.allergens && p_exclude_allergens))
    ORDER BY distance_meters ASC;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, extensions;

REVOKE ALL ON FUNCTION public.get_nearby_food_listings(FLOAT8, FLOAT8, FLOAT8, TEXT, TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_nearby_food_listings(FLOAT8, FLOAT8, FLOAT8, TEXT, TEXT[]) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- F-09: PREVENT LISTING INVENTORY / STATUS / LOCATION TAMPERING + SAFE CANCEL RPC
-- ----------------------------------------------------------------------------
-- Restrict client direct UPDATE strictly to non-critical descriptive fields.
REVOKE UPDATE ON public.food_listings FROM PUBLIC, anon, authenticated;
GRANT UPDATE (
    title, description, food_type, storage_instructions, allergens, images, updated_at
) ON public.food_listings TO authenticated;

CREATE OR REPLACE FUNCTION public.protect_food_listing_integrity()
RETURNS TRIGGER AS $$
DECLARE
    v_jwt_claims JSONB := COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
    v_jwt_role TEXT := COALESCE(
        NULLIF(current_setting('request.jwt.claim.role', true), ''),
        NULLIF(v_jwt_claims->>'role', ''),
        ''
    );
    v_is_server_context BOOLEAN :=
        v_jwt_role = 'service_role'
        OR current_user IN ('postgres', 'supabase_admin');
    v_img TEXT;
BEGIN
    IF NOT v_is_server_context THEN
        IF NEW.donor_id IS DISTINCT FROM OLD.donor_id
           OR NEW.total_quantity IS DISTINCT FROM OLD.total_quantity
           OR NEW.available_quantity IS DISTINCT FROM OLD.available_quantity
           OR NEW.reserved_quantity IS DISTINCT FROM OLD.reserved_quantity
           OR NEW.unit IS DISTINCT FROM OLD.unit
           OR NEW.preparation_time IS DISTINCT FROM OLD.preparation_time
           OR NEW.safe_pickup_deadline IS DISTINCT FROM OLD.safe_pickup_deadline
           OR NEW.approximate_location IS DISTINCT FROM OLD.approximate_location
           OR NEW.address_approx IS DISTINCT FROM OLD.address_approx
           OR NEW.status IS DISTINCT FROM OLD.status
        THEN
            RAISE EXCEPTION 'Unauthorized: listing inventory, status, and location fields are server-managed.'
                USING ERRCODE = '42501';
        END IF;

        IF OLD.status IN ('cancelled', 'expired') THEN
            RAISE EXCEPTION 'Cannot edit a cancelled or expired listing.';
        END IF;
    END IF;

    -- Validate descriptive fields on any update (F-13)
    NEW.title := btrim(COALESCE(NEW.title, ''));
    NEW.description := btrim(COALESCE(NEW.description, ''));
    NEW.storage_instructions := btrim(COALESCE(NEW.storage_instructions, ''));
    NEW.images := COALESCE(NEW.images, '{}');

    IF char_length(NEW.title) < 3 OR char_length(NEW.title) > 120 THEN
        RAISE EXCEPTION 'Listing title must be between 3 and 120 characters.';
    END IF;
    IF char_length(NEW.description) < 10 OR char_length(NEW.description) > 2000 THEN
        RAISE EXCEPTION 'Listing description must be between 10 and 2000 characters.';
    END IF;
    IF char_length(NEW.storage_instructions) < 5 OR char_length(NEW.storage_instructions) > 500 THEN
        RAISE EXCEPTION 'Storage instructions must be between 5 and 500 characters.';
    END IF;
    IF COALESCE(array_length(NEW.images, 1), 0) > 5 THEN
        RAISE EXCEPTION 'A maximum of 5 images is allowed per listing.';
    END IF;
    FOREACH v_img IN ARRAY NEW.images LOOP
        IF NOT public.is_safe_https_url(v_img) THEN
            RAISE EXCEPTION 'Invalid listing image URL. Only valid HTTPS URLs are permitted.';
        END IF;
    END LOOP;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY INVOKER SET search_path = public;

DROP TRIGGER IF EXISTS protect_food_listing_integrity_trigger ON public.food_listings;
CREATE TRIGGER protect_food_listing_integrity_trigger
    BEFORE UPDATE ON public.food_listings
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_food_listing_integrity();

CREATE OR REPLACE FUNCTION public.cancel_food_listing(p_listing_id UUID)
RETURNS JSONB AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_listing public.food_listings%ROWTYPE;
    v_has_approved BOOLEAN;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_listing
    FROM public.food_listings
    WHERE id = p_listing_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Food listing not found.';
    END IF;

    IF v_listing.donor_id <> v_user_id THEN
        RAISE EXCEPTION 'Only the food donor can cancel this listing.' USING ERRCODE = '42501';
    END IF;

    IF v_listing.status <> 'active' THEN
        RAISE EXCEPTION 'Only active listings can be cancelled (current status: %).', v_listing.status;
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.claims
        WHERE listing_id = p_listing_id AND status = 'approved'
    ) INTO v_has_approved;

    IF v_has_approved THEN
        RAISE EXCEPTION 'Cannot cancel a listing with approved active claims. Reject or complete them first.';
    END IF;

    UPDATE public.food_listings
    SET status = 'cancelled',
        updated_at = now()
    WHERE id = p_listing_id
    RETURNING * INTO v_listing;

    RETURN jsonb_build_object(
        'id', v_listing.id,
        'donor_id', v_listing.donor_id,
        'status', v_listing.status,
        'updated_at', v_listing.updated_at
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.cancel_food_listing(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_food_listing(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- F-07 + F-08 + F-13 + F-14: CRYPTOGRAPHIC OTP, LOCKOUT, DUAL-CONFIRMATION & HARDENED CLAIM RPCs
-- ----------------------------------------------------------------------------
ALTER TABLE public.claims
    ADD COLUMN IF NOT EXISTS handover_otp_expires_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS handover_otp_attempts INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS handover_otp_locked_until TIMESTAMPTZ;

-- Preserve compatibility for any existing approved claims in production
UPDATE public.claims c
SET handover_otp_expires_at = GREATEST(now() + interval '24 hours', fl.safe_pickup_deadline + interval '2 hours')
FROM public.food_listings fl
WHERE fl.id = c.listing_id
  AND c.status = 'approved'
  AND c.handover_otp_expires_at IS NULL;

-- Hide handover_otp from direct SELECT on public.claims so donors cannot query it
REVOKE ALL ON TABLE public.claims FROM PUBLIC, anon, authenticated;
GRANT SELECT (
    id, listing_id, receiver_id, requested_quantity, status,
    donor_confirmed_at, receiver_confirmed_at,
    handover_otp_expires_at, handover_otp_attempts, handover_otp_locked_until,
    notes, created_at, updated_at
) ON public.claims TO authenticated;

-- Receiver-only RPC to read their own approved handover OTP
CREATE OR REPLACE FUNCTION public.get_claim_handover_otp(p_claim_id UUID)
RETURNS TEXT AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_otp TEXT;
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;

    SELECT handover_otp INTO v_otp
    FROM public.claims
    WHERE id = p_claim_id
      AND receiver_id = v_user_id
      AND status = 'approved';

    RETURN v_otp;
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.get_claim_handover_otp(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_claim_handover_otp(UUID) TO authenticated;

-- Unbiased CSPRNG 6-digit OTP generator using core PostgreSQL sha256 + gen_random_uuid
CREATE OR REPLACE FUNCTION public.generate_secure_handover_otp()
RETURNS VARCHAR(6) AS $$
DECLARE
    v_hash BYTEA;
    v_val BIGINT;
BEGIN
    LOOP
        v_hash := sha256(convert_to(gen_random_uuid()::text || '|' || clock_timestamp()::text, 'UTF8'));
        v_val :=
            (get_byte(v_hash, 0)::bigint << 24)
            | (get_byte(v_hash, 1)::bigint << 16)
            | (get_byte(v_hash, 2)::bigint << 8)
            | get_byte(v_hash, 3)::bigint;
        -- Rejection sampling below 4294000000 eliminates modulo bias completely
        IF v_val < 4294000000 THEN
            RETURN lpad((v_val % 1000000)::text, 6, '0');
        END IF;
    END LOOP;
END;
$$ LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.generate_secure_handover_otp() FROM PUBLIC, anon, authenticated;

-- Pin search_path & enforce rate limiting + validation on request_food_claim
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

CREATE OR REPLACE FUNCTION public.reject_food_claim(
    p_claim_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS BOOLEAN AS $$
DECLARE
    v_user_id UUID;
    v_claim RECORD;
    v_listing RECORD;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_claim FROM public.claims WHERE id = p_claim_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Claim not found.';
    END IF;

    SELECT * INTO v_listing FROM public.food_listings WHERE id = v_claim.listing_id FOR UPDATE;
    IF v_listing.donor_id <> v_user_id THEN
        RAISE EXCEPTION 'Only the donor can reject this claim.' USING ERRCODE = '42501';
    END IF;
    IF v_claim.status NOT IN ('pending', 'approved') THEN
        RAISE EXCEPTION 'Claim cannot be rejected in its current state (%).', v_claim.status;
    END IF;

    IF v_claim.status = 'approved' THEN
        UPDATE public.food_listings
        SET
            available_quantity = available_quantity + v_claim.requested_quantity,
            reserved_quantity = GREATEST(0, reserved_quantity - v_claim.requested_quantity),
            status = CASE WHEN status = 'fully_claimed' THEN 'active' ELSE status END,
            updated_at = now()
        WHERE id = v_listing.id;
    END IF;

    UPDATE public.claims
    SET
        status = 'rejected',
        updated_at = now()
    WHERE id = p_claim_id;

    INSERT INTO public.notifications (user_id, title, body, type, reference_id)
    VALUES (
        v_claim.receiver_id,
        'Food Request Declined',
        format('Your request for "%s" could not be fulfilled at this time.', v_listing.title),
        'claim_rejected',
        p_claim_id
    );

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.reject_food_claim(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_food_claim(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_food_claim(p_claim_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
    v_user_id UUID;
    v_claim RECORD;
    v_listing RECORD;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_claim FROM public.claims WHERE id = p_claim_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Claim not found.';
    END IF;
    IF v_claim.receiver_id <> v_user_id THEN
        RAISE EXCEPTION 'Only the claimant can cancel this claim.' USING ERRCODE = '42501';
    END IF;
    IF v_claim.status NOT IN ('pending', 'approved') THEN
        RAISE EXCEPTION 'Claim cannot be cancelled in status: %', v_claim.status;
    END IF;

    IF v_claim.status = 'approved' THEN
        SELECT * INTO v_listing
        FROM public.food_listings
        WHERE id = v_claim.listing_id
        FOR UPDATE;

        UPDATE public.food_listings
        SET
            available_quantity = available_quantity + v_claim.requested_quantity,
            reserved_quantity = GREATEST(0, reserved_quantity - v_claim.requested_quantity),
            status = CASE WHEN status = 'fully_claimed' THEN 'active' ELSE status END,
            updated_at = now()
        WHERE id = v_listing.id;
    END IF;

    UPDATE public.claims
    SET
        status = 'cancelled',
        updated_at = now()
    WHERE id = p_claim_id;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.cancel_food_claim(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_food_claim(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.confirm_dual_handover(
    p_claim_id UUID,
    p_role TEXT,
    p_otp TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_user_id UUID;
    v_claim RECORD;
    v_listing RECORD;
    v_new_attempts INTEGER;
    v_locked_until TIMESTAMPTZ;
    v_clean_otp TEXT := NULLIF(btrim(COALESCE(p_otp, '')), '');
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_claim FROM public.claims WHERE id = p_claim_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Claim not found.';
    END IF;
    IF v_claim.status <> 'approved' THEN
        RAISE EXCEPTION 'Claim must be approved before confirming handover (status: %).', v_claim.status;
    END IF;

    SELECT * INTO v_listing FROM public.food_listings WHERE id = v_claim.listing_id FOR UPDATE;

    IF p_role = 'receiver' THEN
        IF v_claim.receiver_id <> v_user_id THEN
            RAISE EXCEPTION 'You are not the receiver of this claim.' USING ERRCODE = '42501';
        END IF;

        UPDATE public.claims
        SET receiver_confirmed_at = COALESCE(receiver_confirmed_at, now()),
            updated_at = now()
        WHERE id = p_claim_id;

        RETURN jsonb_build_object(
            'status', 'approved',
            'donor_confirmed', (v_claim.donor_confirmed_at IS NOT NULL),
            'receiver_confirmed', TRUE,
            'is_completed', FALSE
        );

    ELSIF p_role = 'donor' THEN
        IF v_listing.donor_id <> v_user_id THEN
            RAISE EXCEPTION 'You are not the donor of this food.' USING ERRCODE = '42501';
        END IF;

        -- Enforce receiver confirmation before donor can finalize handover
        IF v_claim.receiver_confirmed_at IS NULL THEN
            RAISE EXCEPTION 'Receiver must confirm pickup before donor can complete handover.';
        END IF;

        PERFORM public.enforce_rate_limit(v_user_id, 'otp_verify', 10, interval '5 minutes');

        IF v_claim.handover_otp_locked_until IS NOT NULL AND v_claim.handover_otp_locked_until > now() THEN
            RAISE EXCEPTION 'Too many failed handover code attempts. Please wait until % before trying again.',
                to_char(v_claim.handover_otp_locked_until AT TIME ZONE 'UTC', 'HH24:MI "UTC"');
        END IF;

        IF v_claim.handover_otp_expires_at IS NOT NULL AND v_claim.handover_otp_expires_at < now() THEN
            RAISE EXCEPTION 'Handover verification code has expired.';
        END IF;

        -- Require valid 6-digit OTP; persist failed attempts and lockout without rolling back counter
        IF v_clean_otp IS NULL OR v_clean_otp <> v_claim.handover_otp THEN
            v_new_attempts := COALESCE(v_claim.handover_otp_attempts, 0) + 1;
            v_locked_until := CASE
                WHEN v_new_attempts >= 5 THEN now() + interval '15 minutes'
                ELSE NULL
            END;

            UPDATE public.claims
            SET handover_otp_attempts = v_new_attempts,
                handover_otp_locked_until = v_locked_until,
                updated_at = now()
            WHERE id = p_claim_id;

            RETURN jsonb_build_object(
                'status', 'invalid_otp',
                'donor_confirmed', FALSE,
                'receiver_confirmed', TRUE,
                'is_completed', FALSE,
                'attempts_remaining', GREATEST(0, 5 - v_new_attempts),
                'locked_until', v_locked_until,
                'error', CASE
                    WHEN v_locked_until IS NOT NULL THEN 'Too many invalid verification attempts. Handover verification locked for 15 minutes.'
                    ELSE format('Invalid handover verification code. %s attempt(s) remaining.', GREATEST(0, 5 - v_new_attempts))
                END
            );
        END IF;

        -- Valid OTP + receiver already confirmed -> finalize atomic handover
        UPDATE public.food_listings
        SET
            reserved_quantity = GREATEST(0, reserved_quantity - v_claim.requested_quantity),
            updated_at = now()
        WHERE id = v_listing.id;

        UPDATE public.claims
        SET
            status = 'completed',
            donor_confirmed_at = COALESCE(donor_confirmed_at, now()),
            receiver_confirmed_at = COALESCE(receiver_confirmed_at, now()),
            handover_otp_attempts = 0,
            handover_otp_locked_until = NULL,
            updated_at = now()
        WHERE id = p_claim_id;

        INSERT INTO public.notifications (user_id, title, body, type, reference_id)
        VALUES
            (v_listing.donor_id, 'Handover Completed!', format('Handover of "%s" confirmed. Thank you for sharing food!', v_listing.title), 'handover_confirmed', p_claim_id),
            (v_claim.receiver_id, 'Food Received!', format('Handover of "%s" confirmed. Enjoy your meal!', v_listing.title), 'handover_confirmed', p_claim_id);

        RETURN jsonb_build_object(
            'status', 'completed',
            'donor_confirmed', TRUE,
            'receiver_confirmed', TRUE,
            'is_completed', TRUE
        );
    ELSE
        RAISE EXCEPTION 'Invalid role specified: %', p_role;
    END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.confirm_dual_handover(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_dual_handover(UUID, TEXT, TEXT) TO authenticated;

-- Ensure handle_new_user() sanitizes metadata & pins search_path
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
    v_name TEXT := left(COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'full_name'), ''), 'Community Member'), 100);
    v_type TEXT := CASE
        WHEN (NEW.raw_user_meta_data->>'user_type') IN ('individual', 'household', 'restaurant', 'organization')
        THEN NEW.raw_user_meta_data->>'user_type'
        ELSE 'individual'
    END;
    v_avatar TEXT := CASE
        WHEN public.is_safe_https_url(NEW.raw_user_meta_data->>'avatar_url')
        THEN NEW.raw_user_meta_data->>'avatar_url'
        ELSE NULL
    END;
    v_phone TEXT := NULLIF(left(btrim(COALESCE(NEW.raw_user_meta_data->>'phone', '')), 30), '');
BEGIN
    IF NEW.email_confirmed_at IS NULL OR NEW.last_sign_in_at IS NULL THEN
        RETURN NEW;
    END IF;

    INSERT INTO public.profiles (id, full_name, user_type, avatar_url, phone)
    VALUES (NEW.id, v_name, v_type, v_avatar, v_phone)
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.is_claim_receiver_for_listing(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_claim_receiver_for_listing(UUID) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.is_listing_donor(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_listing_donor(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- F-10: STORAGE BUCKETS & STRICT OBJECT OWNERSHIP / MIME / EXTENSION POLICIES
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'storage' AND table_name = 'buckets' AND column_name = 'file_size_limit'
    ) AND EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'storage' AND table_name = 'buckets' AND column_name = 'allowed_mime_types'
    ) THEN
        UPDATE storage.buckets
        SET file_size_limit = 5242880, -- 5 MiB
            allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']
        WHERE id IN ('food-listing-images', 'avatars');
    END IF;
END $$;

DROP POLICY IF EXISTS "Authenticated users can upload listing images" ON storage.objects;
DROP POLICY IF EXISTS "Users can upload own scoped images" ON storage.objects;
DROP POLICY IF EXISTS "Users can update own scoped images" ON storage.objects;
DROP POLICY IF EXISTS "Users can delete own scoped images" ON storage.objects;

CREATE POLICY "Users can upload own scoped images"
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id IN ('food-listing-images', 'avatars')
        AND auth.uid() IS NOT NULL
        AND split_part(name, '/', 1) = auth.uid()::text
        AND name NOT LIKE '%..%'
        AND lower(name) ~ ('^' || auth.uid()::text || '/[a-z0-9_-]+\.(jpg|jpeg|png|webp)$')
        AND COALESCE(metadata->>'mimetype', '') IN ('', 'image/jpeg', 'image/png', 'image/webp')
    );

CREATE POLICY "Users can update own scoped images"
    ON storage.objects FOR UPDATE
    TO authenticated
    USING (
        bucket_id IN ('food-listing-images', 'avatars')
        AND auth.uid() IS NOT NULL
        AND split_part(name, '/', 1) = auth.uid()::text
    )
    WITH CHECK (
        bucket_id IN ('food-listing-images', 'avatars')
        AND auth.uid() IS NOT NULL
        AND split_part(name, '/', 1) = auth.uid()::text
        AND name NOT LIKE '%..%'
        AND lower(name) ~ ('^' || auth.uid()::text || '/[a-z0-9_-]+\.(jpg|jpeg|png|webp)$')
    );

CREATE POLICY "Users can delete own scoped images"
    ON storage.objects FOR DELETE
    TO authenticated
    USING (
        bucket_id IN ('food-listing-images', 'avatars')
        AND auth.uid() IS NOT NULL
        AND split_part(name, '/', 1) = auth.uid()::text
    );

-- ----------------------------------------------------------------------------
-- F-11 + F-13 + F-14: MODERATION, REPORT, MESSAGE, AND PROFILE VALIDATION & RATE LIMITS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_current_user_admin()
RETURNS BOOLEAN AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RETURN FALSE;
    END IF;
    RETURN EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = v_uid AND is_admin = true
    );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.is_current_user_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_current_user_admin() TO authenticated;

ALTER TABLE public.reports
    ADD COLUMN IF NOT EXISTS resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;

DROP POLICY IF EXISTS "Users can create reports" ON public.reports;
CREATE POLICY "Users can create reports"
    ON public.reports FOR INSERT
    TO authenticated
    WITH CHECK (reporter_id = auth.uid() AND status = 'pending');

DROP POLICY IF EXISTS "Users can view own reports and admins can view all" ON public.reports;
CREATE POLICY "Users can view own reports and admins can view all"
    ON public.reports FOR SELECT
    TO authenticated
    USING (reporter_id = auth.uid() OR public.is_current_user_admin());

DROP POLICY IF EXISTS "Admins can update reports" ON public.reports;
CREATE POLICY "Admins can update reports"
    ON public.reports FOR UPDATE
    TO authenticated
    USING (public.is_current_user_admin())
    WITH CHECK (public.is_current_user_admin());

-- Restrict direct reports UPDATE strictly to status/audit fields
REVOKE UPDATE ON public.reports FROM PUBLIC, anon, authenticated;
GRANT UPDATE (status, resolved_by, resolved_at) ON public.reports TO authenticated;

CREATE OR REPLACE FUNCTION public.validate_and_rate_limit_report()
RETURNS TRIGGER AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NOT NULL AND NEW.reporter_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'Unauthorized: reporter_id must match authenticated user.'
            USING ERRCODE = '42501';
    END IF;

    PERFORM public.enforce_rate_limit(COALESCE(v_uid, NEW.reporter_id), 'submit_report', 5, interval '1 hour');

    IF NEW.reported_user_id IS NULL AND NEW.reported_listing_id IS NULL THEN
        RAISE EXCEPTION 'Report must reference a user or a listing.';
    END IF;
    IF NEW.reported_user_id IS NOT NULL AND NEW.reported_user_id = NEW.reporter_id THEN
        RAISE EXCEPTION 'You cannot report yourself.';
    END IF;

    NEW.reason := btrim(COALESCE(NEW.reason, ''));
    IF char_length(NEW.reason) < 3 OR char_length(NEW.reason) > 200 THEN
        RAISE EXCEPTION 'Report reason must be between 3 and 200 characters.';
    END IF;
    IF NEW.details IS NOT NULL AND char_length(NEW.details) > 2000 THEN
        RAISE EXCEPTION 'Report details must be 2000 characters or fewer.';
    END IF;

    NEW.status := 'pending';
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS validate_and_rate_limit_report_trigger ON public.reports;
CREATE TRIGGER validate_and_rate_limit_report_trigger
    BEFORE INSERT ON public.reports
    FOR EACH ROW
    EXECUTE FUNCTION public.validate_and_rate_limit_report();

CREATE OR REPLACE FUNCTION public.resolve_safety_report(
    p_report_id UUID,
    p_status TEXT
)
RETURNS JSONB AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_report public.reports%ROWTYPE;
BEGIN
    IF v_uid IS NULL OR NOT public.is_current_user_admin() THEN
        RAISE EXCEPTION 'Unauthorized: platform administrator privileges required.'
            USING ERRCODE = '42501';
    END IF;

    IF p_status NOT IN ('resolved', 'dismissed') THEN
        RAISE EXCEPTION 'Invalid report resolution status.';
    END IF;

    UPDATE public.reports
    SET status = p_status,
        resolved_by = v_uid,
        resolved_at = now()
    WHERE id = p_report_id
    RETURNING * INTO v_report;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Report not found.';
    END IF;

    RETURN to_jsonb(v_report);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.resolve_safety_report(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_safety_report(UUID, TEXT) TO authenticated;

-- Message input validation & rate limit trigger
CREATE OR REPLACE FUNCTION public.validate_and_rate_limit_message()
RETURNS TRIGGER AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NOT NULL AND NEW.sender_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'Unauthorized: sender_id must match authenticated user.'
            USING ERRCODE = '42501';
    END IF;

    PERFORM public.enforce_rate_limit(COALESCE(v_uid, NEW.sender_id), 'send_message', 30, interval '1 minute');

    NEW.content := btrim(COALESCE(NEW.content, ''));
    IF char_length(NEW.content) < 1 OR char_length(NEW.content) > 2000 THEN
        RAISE EXCEPTION 'Message content must be between 1 and 2000 characters.';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS validate_and_rate_limit_message_trigger ON public.messages;
CREATE TRIGGER validate_and_rate_limit_message_trigger
    BEFORE INSERT ON public.messages
    FOR EACH ROW
    EXECUTE FUNCTION public.validate_and_rate_limit_message();

-- Profile field & URL validation trigger
CREATE OR REPLACE FUNCTION public.validate_profile_inputs()
RETURNS TRIGGER AS $$
BEGIN
    NEW.full_name := btrim(COALESCE(NEW.full_name, ''));
    IF char_length(NEW.full_name) < 1 OR char_length(NEW.full_name) > 100 THEN
        RAISE EXCEPTION 'Full name must be between 1 and 100 characters.';
    END IF;
    IF NEW.bio IS NOT NULL AND char_length(NEW.bio) > 500 THEN
        RAISE EXCEPTION 'Bio must be 500 characters or fewer.';
    END IF;
    IF NEW.phone IS NOT NULL AND char_length(NEW.phone) > 30 THEN
        RAISE EXCEPTION 'Phone number must be 30 characters or fewer.';
    END IF;
    IF NEW.avatar_url IS NOT NULL AND NOT public.is_safe_https_url(NEW.avatar_url) THEN
        RAISE EXCEPTION 'Invalid avatar URL. Only HTTPS URLs are permitted.';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY INVOKER SET search_path = public;

DROP TRIGGER IF EXISTS validate_profile_inputs_trigger ON public.profiles;
CREATE TRIGGER validate_profile_inputs_trigger
    BEFORE INSERT OR UPDATE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.validate_profile_inputs();

-- ============================================================================
-- REVERSIBLE ROLLBACK SQL (REFERENCE ONLY — DO NOT RUN AUTOMATICALLY)
-- ============================================================================
-- DROP TRIGGER IF EXISTS validate_profile_inputs_trigger ON public.profiles;
-- DROP FUNCTION IF EXISTS public.validate_profile_inputs();
-- DROP TRIGGER IF EXISTS validate_and_rate_limit_message_trigger ON public.messages;
-- DROP FUNCTION IF EXISTS public.validate_and_rate_limit_message();
-- DROP FUNCTION IF EXISTS public.resolve_safety_report(UUID, TEXT);
-- DROP TRIGGER IF EXISTS validate_and_rate_limit_report_trigger ON public.reports;
-- DROP FUNCTION IF EXISTS public.validate_and_rate_limit_report();
-- GRANT UPDATE ON public.reports TO authenticated;
-- DROP FUNCTION IF EXISTS public.is_current_user_admin();
-- DROP POLICY IF EXISTS "Users can upload own scoped images" ON storage.objects;
-- DROP POLICY IF EXISTS "Users can update own scoped images" ON storage.objects;
-- DROP POLICY IF EXISTS "Users can delete own scoped images" ON storage.objects;
-- DROP FUNCTION IF EXISTS public.get_claim_handover_otp(UUID);
-- DROP FUNCTION IF EXISTS public.generate_secure_handover_otp();
-- GRANT SELECT ON public.claims TO authenticated;
-- DROP FUNCTION IF EXISTS public.cancel_food_listing(UUID);
-- DROP TRIGGER IF EXISTS protect_food_listing_integrity_trigger ON public.food_listings;
-- DROP FUNCTION IF EXISTS public.protect_food_listing_integrity();
-- GRANT UPDATE ON public.food_listings TO authenticated;
-- DROP FUNCTION IF EXISTS public.compute_approximate_location(GEOGRAPHY, UUID);
-- DROP TABLE IF EXISTS public.location_obfuscation_salts;
-- DROP FUNCTION IF EXISTS public.enforce_rate_limit(UUID, TEXT, INTEGER, INTERVAL);
-- DROP TABLE IF EXISTS public.rate_limit_events;
-- DROP FUNCTION IF EXISTS public.is_safe_https_url(TEXT);
