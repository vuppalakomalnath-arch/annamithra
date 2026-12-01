-- ============================================================================
-- Migration: Harden PostGIS Schema Isolation, Internal Helpers, RLS InitPlans,
--            Default-Deny Policies, and Missing Foreign Key Indexes
-- Target: Resolves Supabase Advisors (0013, 0014, 0028, 0008, 0003, 0001)
--         with ZERO data loss and preserves all security guarantees.
-- ============================================================================

-- 1. Ensure private internal schema exists and is not exposed to anon/PUBLIC
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE SCHEMA IF NOT EXISTS app_internal;

REVOKE ALL ON SCHEMA app_internal FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA app_internal TO authenticated, service_role;

-- 2. Move internal-only helpers into non-API schema `app_internal`
CREATE OR REPLACE FUNCTION app_internal.is_current_user_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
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
$$;

REVOKE ALL ON FUNCTION app_internal.is_current_user_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_internal.is_current_user_admin() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_internal.is_listing_donor(p_listing_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1
        FROM public.food_listings fl
        WHERE fl.id = p_listing_id
          AND fl.donor_id = auth.uid()
    );
END;
$$;

REVOKE ALL ON FUNCTION app_internal.is_listing_donor(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_internal.is_listing_donor(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_internal.is_claim_receiver_for_listing(p_listing_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1
        FROM public.claims c
        WHERE c.listing_id = p_listing_id
          AND c.receiver_id = auth.uid()
    );
END;
$$;

REVOKE ALL ON FUNCTION app_internal.is_claim_receiver_for_listing(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_internal.is_claim_receiver_for_listing(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_internal.is_claim_messaging_allowed(p_claim_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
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
$$;

REVOKE ALL ON FUNCTION app_internal.is_claim_messaging_allowed(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_internal.is_claim_messaging_allowed(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_internal.can_view_exact_address(p_listing_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RETURN FALSE;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.food_listings fl
        WHERE fl.id = p_listing_id
          AND (
              fl.donor_id = v_uid
              OR EXISTS (
                  SELECT 1
                  FROM public.claims c
                  WHERE c.listing_id = p_listing_id
                    AND c.receiver_id = v_uid
                    AND c.status IN ('approved', 'completed')
              )
          )
    );
END;
$$;

REVOKE ALL ON FUNCTION app_internal.can_view_exact_address(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_internal.can_view_exact_address(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_internal.can_delete_food_listing(p_listing_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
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
$$;

REVOKE ALL ON FUNCTION app_internal.can_delete_food_listing(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_internal.can_delete_food_listing(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_internal.can_read_listing_storage_object(p_object_name TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, app_internal
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_first_folder TEXT;
BEGIN
    IF p_object_name IS NULL OR btrim(p_object_name) = '' THEN
        RETURN FALSE;
    END IF;

    v_first_folder := split_part(p_object_name, '/', 1);
    IF v_uid IS NOT NULL AND v_first_folder = v_uid::text THEN
        RETURN TRUE;
    END IF;

    IF v_uid IS NOT NULL AND app_internal.is_current_user_admin() THEN
        RETURN TRUE;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.food_listings fl
        WHERE (
            fl.status = 'active'
            OR (v_uid IS NOT NULL AND fl.donor_id = v_uid)
            OR (
                v_uid IS NOT NULL
                AND EXISTS (
                    SELECT 1 FROM public.claims c
                    WHERE c.listing_id = fl.id AND c.receiver_id = v_uid
                )
            )
        )
        AND EXISTS (
            SELECT 1 FROM unnest(fl.images) img
            WHERE img LIKE '%/food-listing-images/' || p_object_name
               OR img = p_object_name
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION app_internal.can_read_listing_storage_object(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_internal.can_read_listing_storage_object(TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_internal.enforce_rate_limit(
    p_user_id UUID,
    p_action TEXT,
    p_max_requests INTEGER,
    p_window INTERVAL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_recent_count INTEGER;
BEGIN
    IF p_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;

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
$$;

REVOKE ALL ON FUNCTION app_internal.enforce_rate_limit(UUID, TEXT, INTEGER, INTERVAL) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_internal.enforce_rate_limit(UUID, TEXT, INTEGER, INTERVAL) TO service_role;

CREATE OR REPLACE FUNCTION app_internal.generate_secure_handover_otp()
RETURNS VARCHAR(6)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
        IF v_val < 4294000000 THEN
            RETURN lpad((v_val % 1000000)::text, 6, '0');
        END IF;
    END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION app_internal.generate_secure_handover_otp() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_internal.generate_secure_handover_otp() TO service_role;

-- 3. Safely relocate PostGIS from `public` -> `extensions` with explicit EWKT backup + assertions
ALTER TABLE public.food_listings
    ADD COLUMN _tmp_approx_ewkt TEXT,
    ADD COLUMN _tmp_exact_ewkt TEXT;

ALTER TABLE public.food_listing_private_locations
    ADD COLUMN _tmp_exact_ewkt TEXT;

UPDATE public.food_listings
SET
    _tmp_approx_ewkt = public.ST_AsEWKT(approximate_location),
    _tmp_exact_ewkt = public.ST_AsEWKT(exact_location);

UPDATE public.food_listing_private_locations
SET _tmp_exact_ewkt = public.ST_AsEWKT(exact_location);

DO $$
DECLARE
    v_fl_approx INT;
    v_fl_tmp_approx INT;
    v_fl_exact INT;
    v_fl_tmp_exact INT;
    v_pl_exact INT;
    v_pl_tmp_exact INT;
BEGIN
    SELECT COUNT(approximate_location), COUNT(_tmp_approx_ewkt),
           COUNT(exact_location), COUNT(_tmp_exact_ewkt)
    INTO v_fl_approx, v_fl_tmp_approx, v_fl_exact, v_fl_tmp_exact
    FROM public.food_listings;

    SELECT COUNT(exact_location), COUNT(_tmp_exact_ewkt)
    INTO v_pl_exact, v_pl_tmp_exact
    FROM public.food_listing_private_locations;

    IF v_fl_approx IS DISTINCT FROM v_fl_tmp_approx
       OR v_fl_exact IS DISTINCT FROM v_fl_tmp_exact
       OR v_pl_exact IS DISTINCT FROM v_pl_tmp_exact THEN
        RAISE EXCEPTION 'PostGIS EWKT backup count mismatch before migration!';
    END IF;
END $$;

DROP FUNCTION IF EXISTS public.compute_approximate_location(public.geography, UUID);
DROP FUNCTION IF EXISTS public.compute_approximate_location(public.geography);
DROP INDEX IF EXISTS public.idx_food_listings_approx_loc;

ALTER TABLE public.food_listings
    DROP COLUMN approximate_location,
    DROP COLUMN exact_location;

ALTER TABLE public.food_listing_private_locations
    DROP COLUMN exact_location;

-- Drop PostGIS WITHOUT CASCADE so Postgres fails fast if any unexpected dependency exists
DROP EXTENSION postgis;
CREATE EXTENSION postgis WITH SCHEMA extensions;

ALTER TABLE public.food_listings
    ADD COLUMN approximate_location extensions.geography(Point, 4326),
    ADD COLUMN exact_location extensions.geography(Point, 4326);

ALTER TABLE public.food_listing_private_locations
    ADD COLUMN exact_location extensions.geography(Point, 4326);

UPDATE public.food_listings
SET
    approximate_location = extensions.ST_GeogFromText(_tmp_approx_ewkt),
    exact_location = CASE
        WHEN _tmp_exact_ewkt IS NOT NULL THEN extensions.ST_GeogFromText(_tmp_exact_ewkt)
        ELSE NULL
    END;

UPDATE public.food_listing_private_locations
SET exact_location = extensions.ST_GeogFromText(_tmp_exact_ewkt);

DO $$
DECLARE
    v_fl_mismatch INT;
    v_pl_mismatch INT;
BEGIN
    SELECT COUNT(*)
    INTO v_fl_mismatch
    FROM public.food_listings
    WHERE (_tmp_approx_ewkt IS NOT NULL AND approximate_location IS NULL)
       OR (_tmp_exact_ewkt IS NOT NULL AND exact_location IS NULL)
       OR (_tmp_approx_ewkt IS DISTINCT FROM extensions.ST_AsEWKT(approximate_location));

    SELECT COUNT(*)
    INTO v_pl_mismatch
    FROM public.food_listing_private_locations
    WHERE (_tmp_exact_ewkt IS NOT NULL AND exact_location IS NULL)
       OR (_tmp_exact_ewkt IS DISTINCT FROM extensions.ST_AsEWKT(exact_location));

    IF v_fl_mismatch > 0 OR v_pl_mismatch > 0 THEN
        RAISE EXCEPTION 'PostGIS coordinate restoration integrity check failed (fl=%, pl=%)!',
            v_fl_mismatch, v_pl_mismatch;
    END IF;
END $$;

ALTER TABLE public.food_listings
    DROP COLUMN _tmp_approx_ewkt,
    DROP COLUMN _tmp_exact_ewkt;

ALTER TABLE public.food_listing_private_locations
    DROP COLUMN _tmp_exact_ewkt;

ALTER TABLE public.food_listings
    ALTER COLUMN approximate_location SET NOT NULL;

ALTER TABLE public.food_listing_private_locations
    ALTER COLUMN exact_location SET NOT NULL;

CREATE INDEX idx_food_listings_approx_loc
    ON public.food_listings USING GIST (approximate_location);

-- Restore exact column privilege boundaries on food_listings
GRANT SELECT (approximate_location) ON public.food_listings TO anon, authenticated;
REVOKE SELECT, INSERT, UPDATE, REFERENCES (address_exact, exact_location) ON public.food_listings FROM PUBLIC, anon, authenticated;

-- 4. Move compute_approximate_location to `app_internal` using `extensions.*` PostGIS types/functions
CREATE OR REPLACE FUNCTION app_internal.compute_approximate_location(p_exact_point extensions.geography)
RETURNS extensions.geography
LANGUAGE plpgsql
SET search_path = public, extensions
AS $$
DECLARE
    v_rand_hex TEXT := replace(gen_random_uuid()::text, '-', '');
    v_rand_bytes_dist BYTEA := decode(substr(v_rand_hex, 1, 4), 'hex');
    v_rand_bytes_angle BYTEA := decode(substr(v_rand_hex, 5, 4), 'hex');
    v_dist_unit FLOAT8;
    v_angle_unit FLOAT8;
    v_offset_meters FLOAT8;
    v_azimuth_rad FLOAT8;
BEGIN
    v_dist_unit := ((get_byte(v_rand_bytes_dist, 0) * 256 + get_byte(v_rand_bytes_dist, 1))::float8) / 65535.0;
    v_angle_unit := ((get_byte(v_rand_bytes_angle, 0) * 256 + get_byte(v_rand_bytes_angle, 1))::float8) / 65535.0;

    v_offset_meters := 200.0 + (v_dist_unit * 250.0);
    v_azimuth_rad := v_angle_unit * (2.0 * pi());

    RETURN extensions.ST_Project(p_exact_point, v_offset_meters, v_azimuth_rad)::extensions.geography;
END;
$$;

CREATE OR REPLACE FUNCTION app_internal.compute_approximate_location(
    p_exact_point extensions.geography,
    p_donor_id UUID
)
RETURNS extensions.geography
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, app_internal
AS $$
DECLARE
    v_salt UUID;
    v_geom extensions.geometry := p_exact_point::extensions.geometry;
    v_grid_key TEXT;
    v_hash BYTEA;
    v_dist_unit FLOAT8;
    v_angle_unit FLOAT8;
    v_offset_meters FLOAT8;
    v_azimuth_rad FLOAT8;
BEGIN
    IF p_donor_id IS NULL THEN
        RETURN app_internal.compute_approximate_location(p_exact_point);
    END IF;

    INSERT INTO public.location_obfuscation_salts (donor_id)
    VALUES (p_donor_id)
    ON CONFLICT (donor_id) DO NOTHING;

    SELECT salt INTO v_salt
    FROM public.location_obfuscation_salts
    WHERE donor_id = p_donor_id;

    v_grid_key := round((extensions.ST_Y(v_geom) * 1000)::numeric)::text
        || ':'
        || round((extensions.ST_X(v_geom) * 1000)::numeric)::text;

    v_hash := sha256(convert_to(v_salt::text || '|' || v_grid_key, 'UTF8'));

    v_dist_unit := ((get_byte(v_hash, 0) * 256 + get_byte(v_hash, 1))::float8) / 65535.0;
    v_angle_unit := ((get_byte(v_hash, 2) * 256 + get_byte(v_hash, 3))::float8) / 65535.0;

    v_offset_meters := 250.0 + (v_dist_unit * 200.0);
    v_azimuth_rad := v_angle_unit * (2.0 * pi());

    RETURN extensions.ST_Project(p_exact_point, v_offset_meters, v_azimuth_rad)::extensions.geography;
END;
$$;

REVOKE ALL ON FUNCTION app_internal.compute_approximate_location(extensions.geography) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_internal.compute_approximate_location(extensions.geography, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_internal.compute_approximate_location(extensions.geography) TO service_role;
GRANT EXECUTE ON FUNCTION app_internal.compute_approximate_location(extensions.geography, UUID) TO service_role;

-- 5. Update `public` RPCs & triggers to reference `app_internal` and `extensions`, and restrict `anon`
CREATE OR REPLACE FUNCTION public.approve_food_claim(p_claim_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app_internal
AS $$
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

    v_otp := app_internal.generate_secure_handover_otp();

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
$$;

CREATE OR REPLACE FUNCTION public.confirm_dual_handover(
    p_claim_id UUID,
    p_role TEXT,
    p_otp TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app_internal
AS $$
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

        IF v_claim.receiver_confirmed_at IS NULL THEN
            RAISE EXCEPTION 'Receiver must confirm pickup before donor can complete handover.';
        END IF;

        PERFORM app_internal.enforce_rate_limit(v_user_id, 'otp_verify', 10, interval '5 minutes');

        IF v_claim.handover_otp_locked_until IS NOT NULL AND v_claim.handover_otp_locked_until > now() THEN
            RAISE EXCEPTION 'Too many failed handover code attempts. Please wait until % before trying again.',
                to_char(v_claim.handover_otp_locked_until AT TIME ZONE 'UTC', 'HH24:MI "UTC"');
        END IF;

        IF v_claim.handover_otp_expires_at IS NOT NULL AND v_claim.handover_otp_expires_at < now() THEN
            RAISE EXCEPTION 'Handover verification code has expired.';
        END IF;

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
$$;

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
    p_latitude DOUBLE PRECISION,
    p_longitude DOUBLE PRECISION,
    p_images TEXT[] DEFAULT '{}'::TEXT[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, app_internal
AS $$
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
    v_approx_point extensions.geography;
    v_exact_point extensions.geography;
    v_listing public.food_listings%ROWTYPE;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required to publish food listings.'
            USING ERRCODE = '42501';
    END IF;

    PERFORM app_internal.enforce_rate_limit(v_user_id, 'create_listing', 10, interval '1 hour');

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

    v_exact_point := extensions.ST_SetSRID(extensions.ST_MakePoint(p_longitude, p_latitude), 4326)::extensions.geography;
    v_approx_point := app_internal.compute_approximate_location(v_exact_point, v_user_id);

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
$$;

CREATE OR REPLACE FUNCTION public.get_nearby_food_listings(
    p_lat DOUBLE PRECISION,
    p_lng DOUBLE PRECISION,
    p_radius_meters DOUBLE PRECISION DEFAULT 15000,
    p_food_type TEXT DEFAULT NULL,
    p_exclude_allergens TEXT[] DEFAULT NULL
)
RETURNS TABLE(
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
    distance_meters DOUBLE PRECISION,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_user_location extensions.geography;
    v_current_user_id UUID;
    v_clamped_radius FLOAT8;
BEGIN
    IF p_lat IS NULL OR p_lng IS NULL OR p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
        RAISE EXCEPTION 'Invalid search coordinates.';
    END IF;

    v_current_user_id := auth.uid();
    IF v_current_user_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;

    v_clamped_radius := LEAST(GREATEST(COALESCE(p_radius_meters, 15000), 100), 50000);
    v_user_location := extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography;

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
        extensions.ST_Distance(fl.approximate_location, v_user_location) AS distance_meters,
        extensions.ST_Y(fl.approximate_location::extensions.geometry) AS latitude,
        extensions.ST_X(fl.approximate_location::extensions.geometry) AS longitude
    FROM public.food_listings fl
    JOIN public.profiles p ON fl.donor_id = p.id
    WHERE fl.status = 'active'
      AND fl.available_quantity > 0
      AND fl.safe_pickup_deadline > now()
      AND extensions.ST_DWithin(fl.approximate_location, v_user_location, v_clamped_radius)
      AND NOT EXISTS (
          SELECT 1 FROM public.user_blocks ub
          WHERE (ub.blocker_id = v_current_user_id AND ub.blocked_id = fl.donor_id)
             OR (ub.blocker_id = fl.donor_id AND ub.blocked_id = v_current_user_id)
      )
      AND (p_food_type IS NULL OR fl.food_type = p_food_type)
      AND (p_exclude_allergens IS NULL OR NOT (fl.allergens && p_exclude_allergens))
    ORDER BY distance_meters ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_nearby_food_listings(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_nearby_food_listings(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.request_food_claim(
    p_listing_id UUID,
    p_quantity NUMERIC,
    p_notes TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app_internal
AS $$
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

    PERFORM app_internal.enforce_rate_limit(v_user_id, 'request_claim', 15, interval '1 hour');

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
$$;

CREATE OR REPLACE FUNCTION public.resolve_safety_report(
    p_report_id UUID,
    p_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app_internal
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_report public.reports%ROWTYPE;
BEGIN
    IF v_uid IS NULL OR NOT app_internal.is_current_user_admin() THEN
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
$$;

CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, app_internal
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_pending RECORD;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required to delete your account.' USING ERRCODE = '42501';
    END IF;

    PERFORM app_internal.enforce_rate_limit(v_uid, 'delete_account', 3, interval '1 hour');

    IF EXISTS (
        SELECT 1
        FROM public.claims c
        JOIN public.food_listings fl ON fl.id = c.listing_id
        WHERE c.status = 'approved'
          AND (c.receiver_id = v_uid OR fl.donor_id = v_uid)
    ) THEN
        RAISE EXCEPTION 'Please complete or cancel active approved claims before deleting your account.';
    END IF;

    UPDATE public.claims
    SET status = 'cancelled',
        updated_at = now()
    WHERE receiver_id = v_uid
      AND status = 'pending';

    FOR v_pending IN
        SELECT c.id AS claim_id, c.receiver_id, fl.title
        FROM public.claims c
        JOIN public.food_listings fl ON fl.id = c.listing_id
        WHERE fl.donor_id = v_uid
          AND c.status = 'pending'
    LOOP
        UPDATE public.claims
        SET status = 'cancelled',
            updated_at = now()
        WHERE id = v_pending.claim_id;

        INSERT INTO public.notifications (user_id, title, body, type, reference_id)
        VALUES (
            v_pending.receiver_id,
            'Food Request Cancelled',
            format('The listing "%s" is no longer available because the donor closed their account.', v_pending.title),
            'claim_rejected',
            NULL
        );
    END LOOP;

    UPDATE public.food_listings
    SET status = 'cancelled',
        available_quantity = 0,
        reserved_quantity = 0,
        updated_at = now()
    WHERE donor_id = v_uid
      AND status IN ('active', 'fully_claimed');

    DELETE FROM public.rate_limit_events
    WHERE user_id = v_uid;

    DELETE FROM auth.users
    WHERE id = v_uid;

    RETURN TRUE;
END;
$$;

-- Switch can_delete_my_account to SECURITY INVOKER (reads only caller's own claims/listings via RLS)
CREATE OR REPLACE FUNCTION public.can_delete_my_account()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.claims c
        JOIN public.food_listings fl ON fl.id = c.listing_id
        WHERE c.status = 'approved'
          AND (c.receiver_id = v_uid OR fl.donor_id = v_uid)
    ) THEN
        RETURN jsonb_build_object(
            'allowed', false,
            'reason', 'Please complete or cancel active approved claims before deleting your account.'
        );
    END IF;

    RETURN jsonb_build_object('allowed', true, 'reason', null);
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_and_rate_limit_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app_internal
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NOT NULL AND NEW.sender_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'Unauthorized: sender_id must match authenticated user.'
            USING ERRCODE = '42501';
    END IF;

    PERFORM app_internal.enforce_rate_limit(COALESCE(v_uid, NEW.sender_id), 'send_message', 30, interval '1 minute');

    NEW.content := btrim(COALESCE(NEW.content, ''));
    IF char_length(NEW.content) < 1 OR char_length(NEW.content) > 2000 THEN
        RAISE EXCEPTION 'Message content must be between 1 and 2000 characters.';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_and_rate_limit_report()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app_internal
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NOT NULL AND NEW.reporter_id IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'Unauthorized: reporter_id must match authenticated user.'
            USING ERRCODE = '42501';
    END IF;

    PERFORM app_internal.enforce_rate_limit(COALESCE(v_uid, NEW.reporter_id), 'submit_report', 5, interval '1 hour');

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
$$;

-- Revoke API execution on event trigger helper
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;

-- 6. Update ALL 15 `auth_rls_initplan` policies + internal helper references + storage policy
-- claims
DROP POLICY IF EXISTS "Claim participants can view claims" ON public.claims;
CREATE POLICY "Claim participants can view claims"
    ON public.claims
    FOR SELECT
    TO authenticated
    USING ((receiver_id = (select auth.uid())) OR app_internal.is_listing_donor(listing_id));

-- food_listing_private_locations
DROP POLICY IF EXISTS "Authorized users can view exact listing location" ON public.food_listing_private_locations;
CREATE POLICY "Authorized users can view exact listing location"
    ON public.food_listing_private_locations
    FOR SELECT
    TO authenticated
    USING (app_internal.can_view_exact_address(listing_id));

DROP POLICY IF EXISTS "Donors can insert own private listing location" ON public.food_listing_private_locations;
CREATE POLICY "Donors can insert own private listing location"
    ON public.food_listing_private_locations
    FOR INSERT
    TO authenticated
    WITH CHECK ((donor_id = (select auth.uid())) AND app_internal.is_listing_donor(listing_id));

DROP POLICY IF EXISTS "Donors can update own private listing location" ON public.food_listing_private_locations;
CREATE POLICY "Donors can update own private listing location"
    ON public.food_listing_private_locations
    FOR UPDATE
    TO authenticated
    USING (donor_id = (select auth.uid()))
    WITH CHECK (donor_id = (select auth.uid()));

DROP POLICY IF EXISTS "Donors can delete own private listing location" ON public.food_listing_private_locations;
CREATE POLICY "Donors can delete own private listing location"
    ON public.food_listing_private_locations
    FOR DELETE
    TO authenticated
    USING (donor_id = (select auth.uid()));

-- food_listings (split non-overlapping roles so anon never invokes is_claim_receiver_for_listing or auth.uid())
DROP POLICY IF EXISTS "Active listings are viewable by everyone" ON public.food_listings;
DROP POLICY IF EXISTS "Active listings are viewable by anon" ON public.food_listings;
DROP POLICY IF EXISTS "Active, donor, or receiver listings viewable by authenticated" ON public.food_listings;

CREATE POLICY "Active listings are viewable by anon"
    ON public.food_listings
    FOR SELECT
    TO anon
    USING (status = 'active');

CREATE POLICY "Active, donor, or receiver listings viewable by authenticated"
    ON public.food_listings
    FOR SELECT
    TO authenticated
    USING (
        (status = 'active')
        OR (donor_id = (select auth.uid()))
        OR app_internal.is_claim_receiver_for_listing(id)
    );

DROP POLICY IF EXISTS "Authenticated users can create food listings" ON public.food_listings;
CREATE POLICY "Authenticated users can create food listings"
    ON public.food_listings
    FOR INSERT
    TO authenticated
    WITH CHECK ((select auth.uid()) = donor_id);

DROP POLICY IF EXISTS "Donors can update own food listings" ON public.food_listings;
CREATE POLICY "Donors can update own food listings"
    ON public.food_listings
    FOR UPDATE
    TO authenticated
    USING ((select auth.uid()) = donor_id)
    WITH CHECK ((select auth.uid()) = donor_id);

DROP POLICY IF EXISTS "Donors can delete own listings without active claims" ON public.food_listings;
CREATE POLICY "Donors can delete own listings without active claims"
    ON public.food_listings
    FOR DELETE
    TO authenticated
    USING (app_internal.can_delete_food_listing(id));

-- messages
DROP POLICY IF EXISTS "Claim participants can read messages" ON public.messages;
CREATE POLICY "Claim participants can read messages"
    ON public.messages
    FOR SELECT
    TO authenticated
    USING (app_internal.is_claim_messaging_allowed(claim_id));

DROP POLICY IF EXISTS "Claim participants can insert messages" ON public.messages;
CREATE POLICY "Claim participants can insert messages"
    ON public.messages
    FOR INSERT
    TO authenticated
    WITH CHECK ((sender_id = (select auth.uid())) AND app_internal.is_claim_messaging_allowed(claim_id));

-- notifications
DROP POLICY IF EXISTS "Users can view own notifications" ON public.notifications;
CREATE POLICY "Users can view own notifications"
    ON public.notifications
    FOR SELECT
    TO authenticated
    USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS "Users can update own notifications" ON public.notifications;
CREATE POLICY "Users can update own notifications"
    ON public.notifications
    FOR UPDATE
    TO authenticated
    USING (user_id = (select auth.uid()))
    WITH CHECK (user_id = (select auth.uid()));

-- profiles
DROP POLICY IF EXISTS "Users can insert own verified profile" ON public.profiles;
CREATE POLICY "Users can insert own verified profile"
    ON public.profiles
    FOR INSERT
    TO authenticated
    WITH CHECK (((select auth.uid()) = id) AND (is_admin = false));

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
    ON public.profiles
    FOR UPDATE
    TO authenticated
    USING ((select auth.uid()) = id)
    WITH CHECK ((select auth.uid()) = id);

-- reports
DROP POLICY IF EXISTS "Users can create reports" ON public.reports;
CREATE POLICY "Users can create reports"
    ON public.reports
    FOR INSERT
    TO authenticated
    WITH CHECK ((reporter_id = (select auth.uid())) AND (status = 'pending'));

DROP POLICY IF EXISTS "Users can view own reports and admins can view all" ON public.reports;
CREATE POLICY "Users can view own reports and admins can view all"
    ON public.reports
    FOR SELECT
    TO authenticated
    USING ((reporter_id = (select auth.uid())) OR app_internal.is_current_user_admin());

DROP POLICY IF EXISTS "Admins can update reports" ON public.reports;
CREATE POLICY "Admins can update reports"
    ON public.reports
    FOR UPDATE
    TO authenticated
    USING (app_internal.is_current_user_admin())
    WITH CHECK (app_internal.is_current_user_admin());

-- user_blocks
DROP POLICY IF EXISTS "Users can manage own blocks" ON public.user_blocks;
CREATE POLICY "Users can manage own blocks"
    ON public.user_blocks
    FOR ALL
    TO authenticated
    USING (blocker_id = (select auth.uid()))
    WITH CHECK (blocker_id = (select auth.uid()));

-- storage.objects
DROP POLICY IF EXISTS "Scoped read listing images" ON storage.objects;
CREATE POLICY "Scoped read listing images"
    ON storage.objects
    FOR SELECT
    TO authenticated
    USING (
        bucket_id = 'food-listing-images'
        AND app_internal.can_read_listing_storage_object(name)
    );

-- Explicit deny-all RLS policies for internal tables (resolves 0008_rls_enabled_no_policy)
DROP POLICY IF EXISTS "Deny all client access to location salts" ON public.location_obfuscation_salts;
CREATE POLICY "Deny all client access to location salts"
    ON public.location_obfuscation_salts
    FOR ALL
    TO anon, authenticated
    USING (false)
    WITH CHECK (false);

DROP POLICY IF EXISTS "Deny all client access to rate limit events" ON public.rate_limit_events;
CREATE POLICY "Deny all client access to rate limit events"
    ON public.rate_limit_events
    FOR ALL
    TO anon, authenticated
    USING (false)
    WITH CHECK (false);

-- 7. Drop old `public` copies of internal helpers WITHOUT CASCADE
DROP FUNCTION public.can_read_listing_storage_object(TEXT);
DROP FUNCTION public.can_view_exact_address(UUID);
DROP FUNCTION public.can_delete_food_listing(UUID);
DROP FUNCTION public.is_claim_messaging_allowed(UUID);
DROP FUNCTION public.is_claim_receiver_for_listing(UUID);
DROP FUNCTION public.is_current_user_admin();
DROP FUNCTION public.is_listing_donor(UUID);
DROP FUNCTION public.enforce_rate_limit(UUID, TEXT, INTEGER, INTERVAL);
DROP FUNCTION public.generate_secure_handover_otp();

-- 8. Add missing covering foreign key indexes (resolves 0001_unindexed_foreign_keys)
CREATE INDEX IF NOT EXISTS idx_private_locations_donor_id
    ON public.food_listing_private_locations (donor_id);

CREATE INDEX IF NOT EXISTS idx_food_listings_donor_id
    ON public.food_listings (donor_id);

CREATE INDEX IF NOT EXISTS idx_messages_sender_id
    ON public.messages (sender_id);

CREATE INDEX IF NOT EXISTS idx_reports_reported_listing_id
    ON public.reports (reported_listing_id);

CREATE INDEX IF NOT EXISTS idx_reports_reported_user_id
    ON public.reports (reported_user_id);

CREATE INDEX IF NOT EXISTS idx_reports_reporter_id
    ON public.reports (reporter_id);

CREATE INDEX IF NOT EXISTS idx_reports_resolved_by
    ON public.reports (resolved_by);

CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked_id
    ON public.user_blocks (blocked_id);
