-- ============================================================================
-- Migration: Self-Service Account Deletion, Moderation Evidence Preservation
-- on Account Deletion, and Table/Function Grant Hygiene
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. PRESERVE SAFETY REPORTS IF REPORTER OR REPORTED USER DELETES ACCOUNT
-- ----------------------------------------------------------------------------
ALTER TABLE public.reports
    ALTER COLUMN reporter_id DROP NOT NULL;

DO $$
DECLARE
    v_fk RECORD;
BEGIN
    FOR v_fk IN
        SELECT tc.constraint_name, kcu.column_name
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu
          ON tc.constraint_name = kcu.constraint_name
         AND tc.table_schema = kcu.table_schema
        WHERE tc.table_schema = 'public'
          AND tc.table_name = 'reports'
          AND tc.constraint_type = 'FOREIGN KEY'
          AND kcu.column_name IN ('reporter_id', 'reported_user_id')
    LOOP
        EXECUTE format('ALTER TABLE public.reports DROP CONSTRAINT %I', v_fk.constraint_name);
    END LOOP;

    ALTER TABLE public.reports
        ADD CONSTRAINT reports_reporter_id_fkey
        FOREIGN KEY (reporter_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

    ALTER TABLE public.reports
        ADD CONSTRAINT reports_reported_user_id_fkey
        FOREIGN KEY (reported_user_id) REFERENCES public.profiles(id) ON DELETE SET NULL;
END $$;

-- ----------------------------------------------------------------------------
-- 2. SELF-SERVICE ACCOUNT DELETION RPC
-- ----------------------------------------------------------------------------
-- Deletes the authenticated caller's listings/pending claims/rate-limit rows
-- and auth.users account (cascading profile, messages, notifications, blocks),
-- while preserving safety report audit records (via ON DELETE SET NULL).
-- Blocked if the caller is part of an active 'approved' handover claim.
CREATE OR REPLACE FUNCTION public.can_delete_my_account()
RETURNS JSONB AS $$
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
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.can_delete_my_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_delete_my_account() TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS BOOLEAN AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_pending RECORD;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required to delete your account.' USING ERRCODE = '42501';
    END IF;

    PERFORM public.enforce_rate_limit(v_uid, 'delete_account', 3, interval '1 hour');

    -- Require completion or cancellation of approved claims first
    IF EXISTS (
        SELECT 1
        FROM public.claims c
        JOIN public.food_listings fl ON fl.id = c.listing_id
        WHERE c.status = 'approved'
          AND (c.receiver_id = v_uid OR fl.donor_id = v_uid)
    ) THEN
        RAISE EXCEPTION 'Please complete or cancel active approved claims before deleting your account.';
    END IF;

    -- Cancel any pending outgoing claims created by this user
    UPDATE public.claims
    SET status = 'cancelled',
        updated_at = now()
    WHERE receiver_id = v_uid
      AND status = 'pending';

    -- Notify pending receivers on donor listings before cascading listing deletion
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

    -- Mark active listings cancelled before cascading delete
    UPDATE public.food_listings
    SET status = 'cancelled',
        available_quantity = 0,
        reserved_quantity = 0,
        updated_at = now()
    WHERE donor_id = v_uid
      AND status IN ('active', 'fully_claimed');

    -- Remove private operational rate-limit records for this user
    DELETE FROM public.rate_limit_events
    WHERE user_id = v_uid;

    -- Delete auth.users row (cascades public.profiles and dependent records)
    DELETE FROM auth.users
    WHERE id = v_uid;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth;

REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. GRANT HYGIENE FOR DEFENSE-IN-DEPTH
-- ----------------------------------------------------------------------------
-- Trigger functions should not be directly invocable as RPC endpoints
REVOKE ALL ON FUNCTION public.validate_and_rate_limit_message() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_and_rate_limit_report() FROM PUBLIC, anon, authenticated;

-- Remove residual anon/schema-default privileges on reports & schema metadata primitives
REVOKE ALL ON public.reports FROM PUBLIC, anon;
REVOKE DELETE, REFERENCES, TRIGGER, TRUNCATE ON public.reports FROM authenticated;

REVOKE DELETE, REFERENCES, TRIGGER, TRUNCATE ON public.profiles FROM PUBLIC, anon, authenticated;
REVOKE REFERENCES, TRIGGER, TRUNCATE ON public.food_listings FROM PUBLIC, anon, authenticated;
REVOKE REFERENCES, TRIGGER, TRUNCATE ON public.food_listing_private_locations FROM PUBLIC, anon, authenticated;
REVOKE REFERENCES, TRIGGER, TRUNCATE ON public.claims FROM PUBLIC, anon, authenticated;
REVOKE REFERENCES, TRIGGER, TRUNCATE ON public.messages FROM PUBLIC, anon, authenticated;
REVOKE REFERENCES, TRIGGER, TRUNCATE ON public.notifications FROM PUBLIC, anon, authenticated;
REVOKE REFERENCES, TRIGGER, TRUNCATE ON public.user_blocks FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. PRIVATE IMAGE BUCKETS + LIFECYCLE-SCOPED STORAGE SELECT POLICIES
-- ----------------------------------------------------------------------------
UPDATE storage.buckets
SET public = false
WHERE id IN ('food-listing-images', 'avatars');

CREATE OR REPLACE FUNCTION public.can_read_listing_storage_object(p_object_name TEXT)
RETURNS BOOLEAN AS $$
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

    IF v_uid IS NOT NULL AND public.is_current_user_admin() THEN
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
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.can_read_listing_storage_object(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_read_listing_storage_object(TEXT) TO anon, authenticated;

DROP POLICY IF EXISTS "Public read listing images" ON storage.objects;
DROP POLICY IF EXISTS "Scoped read listing images" ON storage.objects;
CREATE POLICY "Scoped read listing images"
    ON storage.objects FOR SELECT
    TO anon, authenticated
    USING (
        bucket_id = 'food-listing-images'
        AND public.can_read_listing_storage_object(name)
    );

DROP POLICY IF EXISTS "Authenticated read avatars" ON storage.objects;
CREATE POLICY "Authenticated read avatars"
    ON storage.objects FOR SELECT
    TO authenticated
    USING (bucket_id = 'avatars');

-- ----------------------------------------------------------------------------
-- 5. REMOVE UNUSED public.claims FROM REALTIME PUBLICATION
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'claims'
    ) THEN
        ALTER PUBLICATION supabase_realtime DROP TABLE public.claims;
    END IF;
END $$;
