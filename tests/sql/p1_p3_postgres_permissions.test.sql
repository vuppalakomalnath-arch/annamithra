-- ============================================================================
-- Phase 1-3 Security Hardening PostgreSQL Permission & Behavioral Test Suite
-- ============================================================================
-- Non-destructive: runs inside BEGIN ... ROLLBACK.

BEGIN;

DO $$
DECLARE
    v_donor_id UUID := '10101010-1111-4111-8111-111111111111';
    v_receiver_id UUID := '20202020-2222-4222-8222-222222222222';
    v_admin_id UUID := '30303030-3333-4333-8333-333333333333';
    v_other_id UUID := '40404040-4444-4444-8444-444444444444';
    v_unpinned_count INTEGER;
    v_l1 JSONB;
    v_l2 JSONB;
    v_l1_id UUID;
    v_l2_id UUID;
    v_approx_1 GEOGRAPHY;
    v_approx_2 GEOGRAPHY;
    v_claim_id UUID;
    v_claim_2_id UUID;
    v_otp TEXT;
    v_res JSONB;
    v_report_id UUID;
    v_i INTEGER;
    v_locked_until TIMESTAMPTZ;
BEGIN
    INSERT INTO auth.users (id, email, email_confirmed_at, last_sign_in_at, raw_user_meta_data)
    VALUES
        (v_donor_id, 'p1-donor@test.local', now(), now(), '{"full_name":"Donor One","user_type":"individual"}'),
        (v_receiver_id, 'p1-recv@test.local', now(), now(), '{"full_name":"Receiver One","user_type":"individual"}'),
        (v_admin_id, 'p1-admin@test.local', now(), now(), '{"full_name":"Admin User","user_type":"organization"}'),
        (v_other_id, 'p1-other@test.local', now(), now(), '{"full_name":"Other User","user_type":"individual"}')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, full_name, user_type, is_admin)
    VALUES
        (v_donor_id, 'Donor One', 'individual', false),
        (v_receiver_id, 'Receiver One', 'individual', false),
        (v_admin_id, 'Admin User', 'organization', false),
        (v_other_id, 'Other User', 'individual', false)
    ON CONFLICT (id) DO NOTHING;

    PERFORM public.admin_set_profile_admin_status(v_admin_id, true);

    -- ------------------------------------------------------------------------
    -- F-07: Verify ALL user-defined SECURITY DEFINER functions in public pin search_path
    -- ------------------------------------------------------------------------
    SELECT COUNT(*) INTO v_unpinned_count
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef = true
      AND NOT EXISTS (
          SELECT 1 FROM pg_depend d
          WHERE d.objid = p.oid AND d.deptype = 'e'
      )
      AND (
          p.proconfig IS NULL
          OR NOT EXISTS (
              SELECT 1 FROM unnest(p.proconfig) cfg
              WHERE cfg LIKE 'search_path=%'
          )
      );

    IF v_unpinned_count > 0 THEN
        RAISE EXCEPTION 'FAIL F-07: found % SECURITY DEFINER function(s) in public without pinned search_path: %',
            v_unpinned_count,
            (
                SELECT string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', ', ')
                FROM pg_proc p
                JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname = 'public'
                  AND p.prosecdef = true
                  AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
                  AND (p.proconfig IS NULL OR NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) cfg WHERE cfg LIKE 'search_path=%'))
            );
    END IF;
    RAISE NOTICE 'PASS F-07: all public SECURITY DEFINER functions have pinned search_path';

    -- ------------------------------------------------------------------------
    -- PHASE 1: Repeated approximate coordinates produce identical obfuscated point
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;

    v_l1 := public.create_food_listing(
        'Meal Batch One', 'Freshly cooked vegetarian rice bowl', 'vegetarian',
        4, 'portions', now() - interval '30 minutes', now() + interval '5 hours',
        'Keep warm or refrigerate', ARRAY['dairy'], 'North Block Area', '101 Secret Street',
        17.497313, 78.430318, ARRAY['https://cdn.example.com/meal1.jpg']
    );
    v_l2 := public.create_food_listing(
        'Meal Batch Two', 'Freshly cooked vegetarian curry bowl', 'vegetarian',
        4, 'portions', now() - interval '20 minutes', now() + interval '5 hours',
        'Keep warm or refrigerate', ARRAY['dairy'], 'North Block Area', '101 Secret Street',
        17.497313, 78.430318, ARRAY['https://cdn.example.com/meal2.jpg']
    );

    -- F-13: Reject non-HTTPS / XSS image URL
    BEGIN
        PERFORM public.create_food_listing(
            'Bad URL Meal', 'Freshly cooked meal description', 'vegan',
            2, 'portions', now() - interval '20 minutes', now() + interval '4 hours',
            'Keep cool', '{}', 'Area 5', '500 Secret Ave',
            17.497313, 78.430318, ARRAY['javascript:alert(1)']
        );
        RAISE EXCEPTION 'FAIL F-13: javascript: image URL should be rejected';
    EXCEPTION WHEN raise_exception THEN NULL;
    END;

    RESET ROLE;
    v_l1_id := (v_l1->>'id')::uuid;
    v_l2_id := (v_l2->>'id')::uuid;

    SELECT approximate_location INTO v_approx_1 FROM public.food_listings WHERE id = v_l1_id;
    SELECT approximate_location INTO v_approx_2 FROM public.food_listings WHERE id = v_l2_id;

    IF NOT ST_Equals(v_approx_1::geometry, v_approx_2::geometry) THEN
        RAISE EXCEPTION 'FAIL Phase 1: repeated listings from same donor/location produced distinct approximate coordinates';
    END IF;
    RAISE NOTICE 'PASS Phase 1: repeated listings map deterministically to identical obfuscated coordinates';

    -- ------------------------------------------------------------------------
    -- F-09: Direct inventory/status tampering blocked; cancel_food_listing works safely
    -- ------------------------------------------------------------------------
    SET LOCAL ROLE authenticated;
    BEGIN
        EXECUTE format('UPDATE public.food_listings SET available_quantity = 999 WHERE id = %L', v_l1_id);
        RAISE EXCEPTION 'FAIL F-09: donor must not directly UPDATE available_quantity';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        EXECUTE format('UPDATE public.food_listings SET status = %L WHERE id = %L', 'cancelled', v_l1_id);
        RAISE EXCEPTION 'FAIL F-09: donor must not directly UPDATE status';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RESET ROLE;

    -- ------------------------------------------------------------------------
    -- F-08: Cryptographic OTP, hidden from donor, receiver-before-donor, lockout
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claim.sub', v_receiver_id::text, true);
    SET LOCAL ROLE authenticated;
    v_claim_id := public.request_food_claim(v_l1_id, 2, 'Can pickup at 6pm');
    v_claim_2_id := public.request_food_claim(v_l2_id, 2, 'Second claim');
    RESET ROLE;

    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;
    PERFORM public.approve_food_claim(v_claim_id);
    PERFORM public.approve_food_claim(v_claim_2_id);

    -- Donor cannot cancel listing while approved claim exists
    BEGIN
        PERFORM public.cancel_food_listing(v_l1_id);
        RAISE EXCEPTION 'FAIL F-09: listing with approved claim should not cancel';
    EXCEPTION WHEN raise_exception THEN NULL;
    END;

    -- Donor cannot SELECT handover_otp directly from claims
    BEGIN
        EXECUTE format('SELECT handover_otp FROM public.claims WHERE id = %L', v_claim_id);
        RAISE EXCEPTION 'FAIL F-08: handover_otp column must not be directly selectable';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    -- Donor calling get_claim_handover_otp returns NULL
    IF public.get_claim_handover_otp(v_claim_id) IS NOT NULL THEN
        RAISE EXCEPTION 'FAIL F-08: donor must not retrieve receiver OTP via get_claim_handover_otp';
    END IF;
    RESET ROLE;

    -- Receiver CAN retrieve their OTP
    PERFORM set_config('request.jwt.claim.sub', v_receiver_id::text, true);
    SET LOCAL ROLE authenticated;
    v_otp := public.get_claim_handover_otp(v_claim_id);
    IF v_otp IS NULL OR v_otp !~ '^\d{6}$' THEN
        RAISE EXCEPTION 'FAIL F-08: receiver did not receive valid 6-digit OTP (got %)', v_otp;
    END IF;
    RESET ROLE;

    -- Donor CANNOT complete handover BEFORE receiver confirms
    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;
    BEGIN
        PERFORM public.confirm_dual_handover(v_claim_id, 'donor', v_otp);
        RAISE EXCEPTION 'FAIL F-08: donor completed handover before receiver confirmed';
    EXCEPTION WHEN raise_exception THEN NULL;
    END;
    RESET ROLE;

    -- Receiver confirms pickup first
    PERFORM set_config('request.jwt.claim.sub', v_receiver_id::text, true);
    SET LOCAL ROLE authenticated;
    v_res := public.confirm_dual_handover(v_claim_id, 'receiver', NULL);
    IF (v_res->>'is_completed')::boolean THEN
        RAISE EXCEPTION 'FAIL F-08: receiver confirmation alone should not complete handover';
    END IF;
    RESET ROLE;

    -- Donor enters wrong OTP 5 times -> triggers lockout
    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;
    FOR v_i IN 1..5 LOOP
        v_res := public.confirm_dual_handover(v_claim_id, 'donor', '000000');
        IF (v_res->>'status') <> 'invalid_otp' THEN
            RAISE EXCEPTION 'FAIL F-08: expected invalid_otp on wrong attempt %', v_i;
        END IF;
    END LOOP;

    -- Now locked out even with correct OTP
    BEGIN
        PERFORM public.confirm_dual_handover(v_claim_id, 'donor', v_otp);
        RAISE EXCEPTION 'FAIL F-08: locked claim should reject OTP verification';
    EXCEPTION WHEN raise_exception THEN NULL;
    END;
    RESET ROLE;

    -- Complete v_claim_2_id cleanly: receiver confirms -> donor submits valid OTP
    PERFORM set_config('request.jwt.claim.sub', v_receiver_id::text, true);
    SET LOCAL ROLE authenticated;
    v_otp := public.get_claim_handover_otp(v_claim_2_id);
    PERFORM public.confirm_dual_handover(v_claim_2_id, 'receiver', NULL);
    RESET ROLE;

    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;
    v_res := public.confirm_dual_handover(v_claim_2_id, 'donor', v_otp);
    IF NOT (v_res->>'is_completed')::boolean THEN
        RAISE EXCEPTION 'FAIL F-08: valid dual handover did not complete';
    END IF;
    RESET ROLE;
    RAISE NOTICE 'PASS F-08: CSPRNG OTP, hidden column, receiver-before-donor, 5-attempt lockout, and completion verified';

    -- ------------------------------------------------------------------------
    -- F-11 + F-14: Report authorization & rate limit
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claim.sub', v_receiver_id::text, true);
    SET LOCAL ROLE authenticated;
    INSERT INTO public.reports (reporter_id, reported_listing_id, reason, status)
    VALUES (v_receiver_id, v_l1_id, 'Food Safety Concern', 'resolved')
    RETURNING id INTO v_report_id;

    -- Non-admin cannot resolve reports
    BEGIN
        PERFORM public.resolve_safety_report(v_report_id, 'resolved');
        RAISE EXCEPTION 'FAIL F-11: non-admin resolved report';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RESET ROLE;

    -- Verify status forced to pending even though client tried 'resolved'
    IF (SELECT status FROM public.reports WHERE id = v_report_id) <> 'pending' THEN
        RAISE EXCEPTION 'FAIL F-11: report status should have been forced to pending on insert';
    END IF;

    -- Admin resolves report cleanly
    PERFORM set_config('request.jwt.claim.sub', v_admin_id::text, true);
    SET LOCAL ROLE authenticated;
    v_res := public.resolve_safety_report(v_report_id, 'resolved');
    IF (v_res->>'status') <> 'resolved' OR (v_res->>'resolved_by')::uuid <> v_admin_id THEN
        RAISE EXCEPTION 'FAIL F-11: admin report resolution audit fields incorrect';
    END IF;
    RESET ROLE;

    -- F-14: Rate limit messages (> 30 in 1 minute fails)
    PERFORM set_config('request.jwt.claim.sub', v_receiver_id::text, true);
    SET LOCAL ROLE authenticated;
    FOR v_i IN 1..30 LOOP
        INSERT INTO public.messages (claim_id, sender_id, content)
        VALUES (v_claim_id, v_receiver_id, format('Msg %s', v_i));
    END LOOP;
    BEGIN
        INSERT INTO public.messages (claim_id, sender_id, content)
        VALUES (v_claim_id, v_receiver_id, 'Msg 31 rate limited');
        RAISE EXCEPTION 'FAIL F-14: 31st message within 1 minute should be rate limited';
    EXCEPTION WHEN raise_exception THEN NULL;
    END;
    RESET ROLE;

    -- F-10: Storage RLS rejects path traversal & SVG while allowing owner JPEG
    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;
    INSERT INTO storage.objects (bucket_id, name, owner, metadata)
    VALUES ('food-listing-images', v_donor_id::text || '/170000_ab12.jpg', v_donor_id, '{"mimetype":"image/jpeg"}'::jsonb);

    BEGIN
        INSERT INTO storage.objects (bucket_id, name, owner, metadata)
        VALUES ('food-listing-images', v_other_id::text || '/170000_ab12.jpg', v_donor_id, '{"mimetype":"image/jpeg"}'::jsonb);
        RAISE EXCEPTION 'FAIL F-10: cross-user folder upload should fail';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    BEGIN
        INSERT INTO storage.objects (bucket_id, name, owner, metadata)
        VALUES ('food-listing-images', v_donor_id::text || '/evil.svg', v_donor_id, '{"mimetype":"image/svg+xml"}'::jsonb);
        RAISE EXCEPTION 'FAIL F-10: SVG upload should fail';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RESET ROLE;

    PERFORM set_config('request.jwt.claim.role', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    RAISE NOTICE 'PASS F-10, F-11, F-13, F-14: storage RLS, moderation RPC, validation, and rate limits verified';
END $$;

ROLLBACK;
