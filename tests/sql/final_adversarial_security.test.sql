-- ============================================================================
-- Final Adversarial Security Verification SQL Test Suite
-- ============================================================================
-- Non-destructive: runs inside BEGIN ... ROLLBACK across ALL migrations.

BEGIN;

DO $$
DECLARE
    v_donor_id UUID := 'aaaa1111-1111-4111-8111-111111111111';
    v_recv_id UUID := 'bbbb2222-2222-4222-8222-222222222222';
    v_stranger_id UUID := 'cccc3333-3333-4333-8333-333333333333';
    v_admin_id UUID := 'dddd4444-4444-4444-8444-444444444444';
    v_blocked_id UUID := 'eeee5555-5555-4555-8555-555555555555';
    v_listing_res JSONB;
    v_listing_id UUID;
    v_listing_del_res JSONB;
    v_listing_del_id UUID;
    v_claim_id UUID;
    v_otp TEXT;
    v_report_id UUID;
    v_notif_id UUID;
    v_msg_id UUID;
    v_cnt INTEGER;
    v_phone TEXT;
    v_priv_cnt INTEGER;
    v_tbl_list TEXT;
BEGIN
    INSERT INTO auth.users (id, email, email_confirmed_at, last_sign_in_at, raw_user_meta_data)
    VALUES
        (v_donor_id, 'adv-donor@test.local', now(), now(), '{"full_name":"Adv Donor","user_type":"individual"}'),
        (v_recv_id, 'adv-recv@test.local', now(), now(), '{"full_name":"Adv Receiver","user_type":"individual"}'),
        (v_stranger_id, 'adv-stranger@test.local', now(), now(), '{"full_name":"Adv Stranger","user_type":"individual"}'),
        (v_admin_id, 'adv-admin@test.local', now(), now(), '{"full_name":"Adv Admin","user_type":"organization"}'),
        (v_blocked_id, 'adv-blocked@test.local', now(), now(), '{"full_name":"Adv Blocked","user_type":"individual"}')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, full_name, user_type, phone, is_admin)
    VALUES
        (v_donor_id, 'Adv Donor', 'individual', '+15551110001', false),
        (v_recv_id, 'Adv Receiver', 'individual', '+15551110002', false),
        (v_stranger_id, 'Adv Stranger', 'individual', '+15551110003', false),
        (v_admin_id, 'Adv Admin', 'organization', '+15551110004', false),
        (v_blocked_id, 'Adv Blocked', 'individual', '+15551110005', false)
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        user_type = EXCLUDED.user_type,
        phone = EXCLUDED.phone;

    PERFORM public.admin_set_profile_admin_status(v_admin_id, true);

    -- ------------------------------------------------------------------------
    -- CASE 1: Verify RLS enabled on ALL public tables (except PostGIS spatial_ref_sys)
    -- ------------------------------------------------------------------------
    SELECT string_agg(tablename, ', ') INTO v_tbl_list
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename <> 'spatial_ref_sys'
      AND rowsecurity = false;

    IF v_tbl_list IS NOT NULL THEN
        RAISE EXCEPTION 'FAIL Case 1: public tables without RLS enabled: %', v_tbl_list;
    END IF;
    RAISE NOTICE 'PASS Case 1: All public application tables have RLS enabled';

    -- ------------------------------------------------------------------------
    -- CASE 2: profiles.is_admin & profiles.phone column isolation + upsert test
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_recv_id::text, true);
    SET LOCAL ROLE authenticated;

    -- Direct SELECT of is_admin or phone MUST fail with insufficient_privilege
    BEGIN
        EXECUTE 'SELECT count(*) FROM public.profiles WHERE is_admin = true';
        RAISE EXCEPTION 'FAIL Case 2a: authenticated could filter profiles by is_admin';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    BEGIN
        EXECUTE 'SELECT phone FROM public.profiles LIMIT 1';
        RAISE EXCEPTION 'FAIL Case 2b: authenticated could select profiles.phone';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    -- Public column SELECT succeeds
    SELECT count(*) INTO v_cnt FROM public.profiles WHERE id = v_donor_id;
    IF v_cnt <> 1 THEN
        RAISE EXCEPTION 'FAIL Case 2c: public profile columns unreadable';
    END IF;

    -- Upsert with public columns (matching authStore.ts) works cleanly
    INSERT INTO public.profiles (id, full_name, user_type, phone)
    VALUES (v_recv_id, 'Adv Receiver Updated', 'individual', '+15551110002')
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        updated_at = now();

    -- get_my_private_profile() returns strictly caller's own row
    SELECT count(*) INTO v_priv_cnt
    FROM public.get_my_private_profile() p
    WHERE p.id = v_recv_id AND p.is_admin = false AND p.phone = '+15551110002';

    IF v_priv_cnt <> 1 THEN
        RAISE EXCEPTION 'FAIL Case 2d: get_my_private_profile returned unexpected row';
    END IF;

    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'anon', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    SET LOCAL ROLE anon;

    BEGIN
        EXECUTE 'SELECT is_admin FROM public.profiles LIMIT 1';
        RAISE EXCEPTION 'FAIL Case 2e: anon could read profiles.is_admin';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    BEGIN
        PERFORM * FROM public.get_my_private_profile();
        RAISE EXCEPTION 'FAIL Case 2f: anon could call get_my_private_profile()';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    RESET ROLE;
    RAISE NOTICE 'PASS Case 2: profiles.is_admin & phone protected while self private profile & upsert work';

    -- ------------------------------------------------------------------------
    -- CASE 3: Setup listing, pending claim, counterpart phone privacy & blocks
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;

    v_listing_res := public.create_food_listing(
        'Adversarial Veg Pulao', 'Warm fresh pulao packed safely in steel box', 'vegetarian',
        4, 'portions', now() - interval '30 minutes', now() + interval '4 hours',
        'Keep warm or chill', ARRAY[]::TEXT[], 'Central Park East', '99 Hidden Lane Apt 4',
        17.450123, 78.380456, ARRAY['https://cdn.example.com/pulao.jpg']
    );
    v_listing_id := (v_listing_res->>'id')::uuid;

    v_listing_del_res := public.create_food_listing(
        'Deletable Salad', 'Crisp garden salad bowl ready for pickup', 'vegan',
        2, 'bowls', now() - interval '20 minutes', now() + interval '3 hours',
        'Refrigerate', ARRAY[]::TEXT[], 'South Plaza', '88 Hidden Road',
        17.455000, 78.385000, ARRAY['https://cdn.example.com/salad.jpg']
    );
    v_listing_del_id := (v_listing_del_res->>'id')::uuid;

    -- Receiver submits claim
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_recv_id::text, true);
    SET LOCAL ROLE authenticated;

    v_claim_id := public.request_food_claim(v_listing_id, 2, 'Can pick up in 20 mins');

    -- Counterpart phone MUST NOT be visible while claim is pending
    v_phone := public.get_claim_counterpart_phone(v_claim_id);
    IF v_phone IS NOT NULL THEN
        RAISE EXCEPTION 'FAIL Case 3a: counterpart phone exposed before claim approval';
    END IF;

    -- Donor approves claim -> phone & OTP become available to claim participants only
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;

    PERFORM public.approve_food_claim(v_claim_id);
    v_phone := public.get_claim_counterpart_phone(v_claim_id);
    IF v_phone <> '+15551110002' THEN
        RAISE EXCEPTION 'FAIL Case 3b: approved claim donor could not get receiver phone';
    END IF;

    -- Receiver can read donor phone & send initial message
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_recv_id::text, true);
    SET LOCAL ROLE authenticated;

    v_phone := public.get_claim_counterpart_phone(v_claim_id);
    IF v_phone <> '+15551110001' THEN
        RAISE EXCEPTION 'FAIL Case 3c: approved claim receiver could not get donor phone';
    END IF;

    INSERT INTO public.messages (claim_id, sender_id, content)
    VALUES (v_claim_id, v_recv_id, 'On my way now!')
    RETURNING id INTO v_msg_id;

    -- Direct message UPDATE & DELETE MUST fail
    BEGIN
        UPDATE public.messages SET content = 'Tampered' WHERE id = v_msg_id;
        RAISE EXCEPTION 'FAIL Case 3d: authenticated could UPDATE messages';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    BEGIN
        DELETE FROM public.messages WHERE id = v_msg_id;
        RAISE EXCEPTION 'FAIL Case 3e: authenticated could DELETE messages';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    -- Stranger cannot get counterpart phone
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_stranger_id::text, true);
    SET LOCAL ROLE authenticated;

    IF public.get_claim_counterpart_phone(v_claim_id) IS NOT NULL THEN
        RAISE EXCEPTION 'FAIL Case 3f: stranger retrieved counterpart phone';
    END IF;

    -- ------------------------------------------------------------------------
    -- CASE 4: User blocks stop messaging, phone lookup & new claims
    -- ------------------------------------------------------------------------
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;

    INSERT INTO public.user_blocks (blocker_id, blocked_id) VALUES (v_donor_id, v_recv_id);
    INSERT INTO public.user_blocks (blocker_id, blocked_id) VALUES (v_donor_id, v_blocked_id);

    -- Blocked user cannot read messages, send messages, or inspect counterpart phone
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_recv_id::text, true);
    SET LOCAL ROLE authenticated;

    SELECT count(*) INTO v_cnt FROM public.messages WHERE claim_id = v_claim_id;
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL Case 4a: blocked user still read messages (% rows)', v_cnt;
    END IF;

    BEGIN
        INSERT INTO public.messages (claim_id, sender_id, content)
        VALUES (v_claim_id, v_recv_id, 'Spam after block');
        RAISE EXCEPTION 'FAIL Case 4b: blocked user inserted message into claim';
    EXCEPTION WHEN insufficient_privilege OR check_violation OR SQLSTATE '42501' THEN
        NULL;
    END;

    IF public.get_claim_counterpart_phone(v_claim_id) IS NOT NULL THEN
        RAISE EXCEPTION 'FAIL Case 4c: blocked user still got counterpart phone';
    END IF;

    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_blocked_id::text, true);
    SET LOCAL ROLE authenticated;

    BEGIN
        PERFORM public.request_food_claim(v_listing_id, 1, 'Blocked claim attempt');
        RAISE EXCEPTION 'FAIL Case 4d: blocked user submitted food claim';
    EXCEPTION WHEN SQLSTATE '42501' THEN
        NULL;
    END;

    -- Unblock v_recv_id to complete handover cleanly for listing delete protection test
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;
    DELETE FROM public.user_blocks WHERE blocker_id = v_donor_id AND blocked_id = v_recv_id;

    -- Complete handover cleanly
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_recv_id::text, true);
    SET LOCAL ROLE authenticated;

    v_otp := public.get_claim_handover_otp(v_claim_id);
    PERFORM public.confirm_dual_handover(v_claim_id, 'receiver', NULL);

    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;

    PERFORM public.confirm_dual_handover(v_claim_id, 'donor', v_otp);

    -- ------------------------------------------------------------------------
    -- CASE 5: Report evidence preservation & listing deletion lock
    -- ------------------------------------------------------------------------
    -- Stranger submits pending safety report on v_listing_del_id
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_stranger_id::text, true);
    SET LOCAL ROLE authenticated;

    INSERT INTO public.reports (reporter_id, reported_listing_id, reason)
    VALUES (v_stranger_id, v_listing_del_id, 'Possible allergen mislabeling')
    RETURNING id INTO v_report_id;

    -- Donor CANNOT delete listing with completed claim OR pending report
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;

    DELETE FROM public.food_listings WHERE id = v_listing_id;
    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL Case 5a: donor deleted listing with completed claim';
    END IF;

    DELETE FROM public.food_listings WHERE id = v_listing_del_id;
    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL Case 5b: donor deleted listing with pending report';
    END IF;

    -- Even if admin resolves report and listing is deleted later, report persists with NULL reported_listing_id
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_admin_id::text, true);
    SET LOCAL ROLE authenticated;

    PERFORM public.resolve_safety_report(v_report_id, 'resolved');

    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;

    DELETE FROM public.food_listings WHERE id = v_listing_del_id;

    RESET ROLE;
    SELECT count(*) INTO v_cnt
    FROM public.reports
    WHERE id = v_report_id AND reported_listing_id IS NULL AND status = 'resolved';
    IF v_cnt <> 1 THEN
        RAISE EXCEPTION 'FAIL Case 5c: resolved safety report did not survive listing deletion';
    END IF;

    -- ------------------------------------------------------------------------
    -- CASE 6: Notifications & Claims direct privilege hardening
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;

    BEGIN
        INSERT INTO public.notifications (user_id, title, body, type)
        VALUES (v_stranger_id, 'Fake Alert', 'Spoofed', 'claim_approved');
        RAISE EXCEPTION 'FAIL Case 6a: authenticated could directly insert notification';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    SELECT id INTO v_notif_id FROM public.notifications WHERE user_id = v_donor_id LIMIT 1;
    IF v_notif_id IS NULL THEN
        RAISE EXCEPTION 'FAIL Case 6b: expected notification missing for donor';
    END IF;

    -- Updating is_read works, updating title fails
    UPDATE public.notifications SET is_read = true WHERE id = v_notif_id;
    BEGIN
        UPDATE public.notifications SET title = 'Tampered Title' WHERE id = v_notif_id;
        RAISE EXCEPTION 'FAIL Case 6c: authenticated modified notification title';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    BEGIN
        DELETE FROM public.notifications WHERE id = v_notif_id;
        RAISE EXCEPTION 'FAIL Case 6d: authenticated deleted notification';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    BEGIN
        INSERT INTO public.claims (listing_id, receiver_id, requested_quantity)
        VALUES (v_listing_id, v_donor_id, 1);
        RAISE EXCEPTION 'FAIL Case 6e: authenticated directly inserted into claims bypassing RPC';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    -- ------------------------------------------------------------------------
    -- CASE 7: Self-service account deletion blocks approved claims & preserves moderation logs
    -- ------------------------------------------------------------------------
    -- Report v_blocked_id before deleting v_blocked_id to verify SET NULL preservation
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_stranger_id::text, true);
    SET LOCAL ROLE authenticated;

    INSERT INTO public.reports (reporter_id, reported_user_id, reason)
    VALUES (v_stranger_id, v_blocked_id, 'Spam testing report')
    RETURNING id INTO v_report_id;

    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'anon', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    SET LOCAL ROLE anon;

    BEGIN
        PERFORM public.delete_my_account();
        RAISE EXCEPTION 'FAIL Case 7a: anon could call delete_my_account()';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_blocked_id::text, true);
    SET LOCAL ROLE authenticated;

    IF NOT COALESCE((public.can_delete_my_account()->>'allowed')::boolean, false) THEN
        RAISE EXCEPTION 'FAIL Case 7b0: can_delete_my_account() should allow user without approved claims';
    END IF;

    IF public.delete_my_account() IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION 'FAIL Case 7b: delete_my_account() did not return true';
    END IF;

    RESET ROLE;
    SELECT count(*) INTO v_cnt FROM auth.users WHERE id = v_blocked_id;
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL Case 7c: auth.users row still exists after delete_my_account()';
    END IF;

    SELECT count(*) INTO v_cnt FROM public.profiles WHERE id = v_blocked_id;
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL Case 7d: profile row still exists after delete_my_account()';
    END IF;

    SELECT count(*) INTO v_cnt
    FROM public.reports
    WHERE id = v_report_id AND reported_user_id IS NULL;
    IF v_cnt <> 1 THEN
        RAISE EXCEPTION 'FAIL Case 7e: moderation report was deleted instead of anonymized SET NULL';
    END IF;

    -- ------------------------------------------------------------------------
    -- CASE 8: Private storage buckets, scoped image access & realtime publication
    -- ------------------------------------------------------------------------
    SELECT count(*) INTO v_cnt
    FROM storage.buckets
    WHERE id IN ('food-listing-images', 'avatars')
      AND public = false
      AND file_size_limit = 5242880
      AND allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']::text[];

    IF v_cnt <> 2 THEN
        RAISE EXCEPTION 'FAIL Case 8a: both storage buckets must exist with public=false, 5MB limit, and JPEG/PNG/WebP MIME allowlist (matched % of 2)', v_cnt;
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'claims'
    ) THEN
        RAISE EXCEPTION 'FAIL Case 8b: claims should be removed from supabase_realtime publication';
    END IF;

    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;

    v_listing_del_res := public.create_food_listing(
        'Private Bucket Dish', 'Dish testing private storage signed access', 'vegan',
        2, 'boxes', now() - interval '10 minutes', now() + interval '3 hours',
        'Refrigerate', ARRAY[]::TEXT[], 'West End', '200 Secret Way',
        17.460, 78.390,
        ARRAY['https://ex.supabase.co/storage/v1/object/authenticated/food-listing-images/' || v_donor_id::text || '/active_meal.jpg']
    );
    v_listing_del_id := (v_listing_del_res->>'id')::uuid;

    INSERT INTO storage.objects (bucket_id, name, owner, metadata)
    VALUES
        ('food-listing-images', v_donor_id::text || '/active_meal.jpg', v_donor_id, '{"mimetype":"image/jpeg"}'::jsonb),
        ('food-listing-images', v_donor_id::text || '/unattached_draft.jpg', v_donor_id, '{"mimetype":"image/jpeg"}'::jsonb),
        ('avatars', v_donor_id::text || '/avatar.jpg', v_donor_id, '{"mimetype":"image/jpeg"}'::jsonb);

    -- Anon can see active listing image for discovery, NEVER unattached draft or avatars
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'anon', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    SET LOCAL ROLE anon;

    SELECT count(*) INTO v_cnt FROM storage.objects
    WHERE bucket_id = 'food-listing-images' AND name = v_donor_id::text || '/active_meal.jpg';
    IF v_cnt <> 1 THEN
        RAISE EXCEPTION 'FAIL Case 8c: anon should read active listing image';
    END IF;

    SELECT count(*) INTO v_cnt FROM storage.objects
    WHERE bucket_id = 'food-listing-images' AND name = v_donor_id::text || '/unattached_draft.jpg';
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL Case 8d: anon read unattached draft listing image';
    END IF;

    SELECT count(*) INTO v_cnt FROM storage.objects WHERE bucket_id = 'avatars';
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL Case 8e: anon read private avatar bucket';
    END IF;

    -- Cancel listing as donor -> active_meal.jpg immediately becomes unreadable to anon
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;
    PERFORM public.cancel_food_listing(v_listing_del_id);

    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', 'anon', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    SET LOCAL ROLE anon;

    SELECT count(*) INTO v_cnt FROM storage.objects
    WHERE bucket_id = 'food-listing-images' AND name = v_donor_id::text || '/active_meal.jpg';
    IF v_cnt <> 0 THEN
        RAISE EXCEPTION 'FAIL Case 8f: cancelled listing image still readable by anon';
    END IF;

    RESET ROLE;
    RAISE NOTICE 'PASS Cases 3-8: All adversarial isolation, deletion, private bucket & realtime assertions passed';
END $$;

ROLLBACK;
