-- ============================================================================
-- P0 PostgreSQL Permission & Location Privacy Test Suite
-- ============================================================================
-- Non-destructive: executes inside BEGIN ... ROLLBACK and cleans up cleanly.
-- Usage: psql -v ON_ERROR_STOP=1 -f tests/sql/p0_postgres_permissions.test.sql

BEGIN;

DO $$
DECLARE
    v_donor_id UUID := 'aaaa1111-1111-4111-8111-111111111111';
    v_approved_id UUID := 'bbbb2222-2222-4222-8222-222222222222';
    v_pending_id UUID := 'cccc3333-3333-4333-8333-333333333333';
    v_unrelated_id UUID := 'dddd4444-4444-4444-8444-444444444444';
    v_legacy_listing_id UUID := 'eeee5555-5555-4555-8555-555555555555';
    v_rpc_result JSONB;
    v_new_listing_id UUID;
    v_claim_approved_id UUID := 'ffff6666-6666-4666-8666-666666666666';
    v_claim_pending_id UUID := '99997777-7777-4777-8777-777777777777';
    v_is_admin BOOLEAN;
    v_bad_priv_count INTEGER;
    v_exact_point GEOGRAPHY;
    v_approx_point GEOGRAPHY;
    v_offset_meters FLOAT8;
    v_nearby_lat FLOAT8;
    v_nearby_lng FLOAT8;
    v_row_count INTEGER;
    v_seen_addr TEXT;
BEGIN
    -- ------------------------------------------------------------------------
    -- Setup test auth users & verified profiles (under DB admin role)
    -- ------------------------------------------------------------------------
    INSERT INTO auth.users (id, email, email_confirmed_at, last_sign_in_at, raw_user_meta_data)
    VALUES
        (v_donor_id, 'p0-donor@example.test', now(), now(), '{"full_name":"Donor Test","user_type":"individual"}'),
        (v_approved_id, 'p0-approved@example.test', now(), now(), '{"full_name":"Approved Receiver","user_type":"individual"}'),
        (v_pending_id, 'p0-pending@example.test', now(), now(), '{"full_name":"Pending Receiver","user_type":"individual"}'),
        (v_unrelated_id, 'p0-unrelated@example.test', now(), now(), '{"full_name":"Unrelated User","user_type":"individual"}')
    ON CONFLICT (id) DO UPDATE SET
        email_confirmed_at = now(),
        last_sign_in_at = now();

    INSERT INTO public.profiles (id, full_name, user_type, is_admin)
    VALUES
        (v_donor_id, 'Donor Test', 'individual', false),
        (v_approved_id, 'Approved Receiver', 'individual', false),
        (v_pending_id, 'Pending Receiver', 'individual', false),
        (v_unrelated_id, 'Unrelated User', 'individual', false)
    ON CONFLICT (id) DO UPDATE SET is_admin = false;

    -- Insert a pre-existing legacy row where approximate_location previously matched exact_location
    INSERT INTO public.food_listings (
        id, donor_id, title, description, food_type,
        total_quantity, available_quantity, reserved_quantity, unit,
        preparation_time, safe_pickup_deadline, storage_instructions,
        allergens, approximate_location, exact_location, address_approx, address_exact, status
    )
    VALUES (
        v_legacy_listing_id, v_donor_id, 'Legacy Row', 'Legacy test description', 'vegetarian',
        5, 5, 0, 'portions',
        now() - interval '1 hour', now() + interval '5 hours', 'Keep chilled',
        '{}',
        ST_SetSRID(ST_MakePoint(78.430318, 17.497313), 4326)::geography,
        ST_SetSRID(ST_MakePoint(78.430318, 17.497313), 4326)::geography,
        'Kukatpally Area', 'House 99 Private Lane', 'active'
    );

    INSERT INTO public.food_listing_private_locations (listing_id, donor_id, address_exact, exact_location)
    VALUES (
        v_legacy_listing_id, v_donor_id, 'House 99 Private Lane',
        ST_SetSRID(ST_MakePoint(78.430318, 17.497313), 4326)::geography
    )
    ON CONFLICT (listing_id) DO NOTHING;

    -- ------------------------------------------------------------------------
    -- F-01 CHECK 1: Verify function & column privileges in catalog metadata
    -- ------------------------------------------------------------------------
    IF has_function_privilege('anon', 'public.admin_set_profile_admin_status(uuid, boolean)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL F-01: anon must NOT have EXECUTE on admin_set_profile_admin_status';
    END IF;
    IF has_function_privilege('authenticated', 'public.admin_set_profile_admin_status(uuid, boolean)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL F-01: authenticated must NOT have EXECUTE on admin_set_profile_admin_status';
    END IF;
    IF NOT has_function_privilege('service_role', 'public.admin_set_profile_admin_status(uuid, boolean)', 'EXECUTE') THEN
        RAISE EXCEPTION 'FAIL F-01: service_role MUST have EXECUTE on admin_set_profile_admin_status';
    END IF;

    SELECT COUNT(*) INTO v_bad_priv_count
    FROM information_schema.column_privileges
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'is_admin'
      AND grantee IN ('PUBLIC', 'anon', 'authenticated')
      AND privilege_type IN ('INSERT', 'UPDATE');

    IF v_bad_priv_count > 0 THEN
        RAISE EXCEPTION 'FAIL F-01: is_admin on profiles still has % INSERT/UPDATE grant(s)', v_bad_priv_count;
    END IF;
    RAISE NOTICE 'PASS F-01.1: function & column privilege metadata locked down';

    -- ------------------------------------------------------------------------
    -- F-01 CHECK 2: Authenticated user cannot execute RPC or modify is_admin
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;

    BEGIN
        PERFORM public.admin_set_profile_admin_status(v_donor_id, true);
        RAISE EXCEPTION 'FAIL F-01: authenticated caller should not be allowed to execute admin_set_profile_admin_status';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    BEGIN
        EXECUTE format('UPDATE public.profiles SET is_admin = true WHERE id = %L', v_donor_id);
        RAISE EXCEPTION 'FAIL F-01: authenticated caller should not be allowed to UPDATE profiles.is_admin';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    BEGIN
        INSERT INTO public.profiles (id, full_name, user_type, is_admin)
        VALUES ('99998888-8888-4888-8888-888888888888', 'Escalated', 'individual', true);
        RAISE EXCEPTION 'FAIL F-01: authenticated caller should not be allowed to INSERT is_admin=true';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    -- Normal profile edit still works
    UPDATE public.profiles SET bio = 'Verified donor bio' WHERE id = v_donor_id;

    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    RAISE NOTICE 'PASS F-01.2: authenticated escalation blocked and normal profile update preserved';

    -- ------------------------------------------------------------------------
    -- F-01 CHECK 3: anon cannot execute admin_set_profile_admin_status
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claim.role', 'anon', true);
    SET LOCAL ROLE anon;

    BEGIN
        PERFORM public.admin_set_profile_admin_status(v_donor_id, true);
        RAISE EXCEPTION 'FAIL F-01: anon must not execute admin_set_profile_admin_status';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', '', true);

    -- ------------------------------------------------------------------------
    -- F-01 CHECK 4: SECURITY INVOKER trigger blocks authenticated JWT even under postgres
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);

    BEGIN
        UPDATE public.profiles SET is_admin = true WHERE id = v_donor_id;
        RAISE EXCEPTION 'FAIL F-01: trigger failed to block authenticated JWT claim under postgres';
    EXCEPTION WHEN insufficient_privilege THEN
        NULL;
    END;

    PERFORM set_config('request.jwt.claim.role', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    RAISE NOTICE 'PASS F-01.3: trigger blocks JWT authenticated context even under postgres';

    -- ------------------------------------------------------------------------
    -- F-01 CHECK 5: service_role AND authorized DB admin CAN grant & revoke admin
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claim.role', 'service_role', true);
    SET LOCAL ROLE service_role;

    IF NOT public.admin_set_profile_admin_status(v_donor_id, true) THEN
        RAISE EXCEPTION 'FAIL F-01: service_role admin grant returned false';
    END IF;
    RESET ROLE;

    SELECT is_admin INTO v_is_admin FROM public.profiles WHERE id = v_donor_id;
    IF NOT v_is_admin THEN
        RAISE EXCEPTION 'FAIL F-01: expected is_admin = true after service_role RPC';
    END IF;

    SET LOCAL ROLE service_role;
    IF NOT public.admin_set_profile_admin_status(v_donor_id, false) THEN
        RAISE EXCEPTION 'FAIL F-01: service_role admin revoke returned false';
    END IF;
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', '', true);

    -- Authorized DB admin (no caller JWT)
    IF NOT public.admin_set_profile_admin_status(v_donor_id, true) THEN
        RAISE EXCEPTION 'FAIL F-01: postgres admin grant returned false';
    END IF;
    IF NOT public.admin_set_profile_admin_status(v_donor_id, false) THEN
        RAISE EXCEPTION 'FAIL F-01: postgres admin revoke returned false';
    END IF;
    RAISE NOTICE 'PASS F-01.4: service_role and authorized DB administrator can execute admin_set_profile_admin_status';

    -- ------------------------------------------------------------------------
    -- F-05 CHECK 1: Table & column grants on public.food_listings
    -- ------------------------------------------------------------------------
    SELECT COUNT(*) INTO v_bad_priv_count
    FROM information_schema.table_privileges
    WHERE table_schema = 'public'
      AND table_name = 'food_listings'
      AND grantee IN ('PUBLIC', 'anon', 'authenticated')
      AND privilege_type IN ('SELECT', 'INSERT', 'UPDATE');

    IF v_bad_priv_count > 0 THEN
        RAISE EXCEPTION 'FAIL F-05: found % table-level SELECT/INSERT/UPDATE grant(s) on public.food_listings', v_bad_priv_count;
    END IF;

    SELECT COUNT(*) INTO v_bad_priv_count
    FROM information_schema.column_privileges
    WHERE table_schema = 'public'
      AND table_name = 'food_listings'
      AND column_name IN ('address_exact', 'exact_location')
      AND grantee IN ('PUBLIC', 'anon', 'authenticated')
      AND privilege_type IN ('SELECT', 'INSERT', 'UPDATE');

    IF v_bad_priv_count > 0 THEN
        RAISE EXCEPTION 'FAIL F-05: found % column-level grant(s) on address_exact/exact_location', v_bad_priv_count;
    END IF;
    RAISE NOTICE 'PASS F-05.1: zero table-level or private column-level grants for PUBLIC/anon/authenticated';

    -- ------------------------------------------------------------------------
    -- F-05 CHECK 2: Direct SQL SELECT/INSERT/UPDATE on private columns fails for anon & authenticated
    -- ------------------------------------------------------------------------
    SET LOCAL ROLE anon;
    BEGIN
        EXECUTE 'SELECT address_exact FROM public.food_listings LIMIT 1';
        RAISE EXCEPTION 'FAIL F-05: anon must not SELECT address_exact';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        EXECUTE 'SELECT exact_location FROM public.food_listings LIMIT 1';
        RAISE EXCEPTION 'FAIL F-05: anon must not SELECT exact_location';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        EXECUTE 'SELECT address_exact FROM public.food_listing_private_locations LIMIT 1';
        RAISE EXCEPTION 'FAIL F-05: anon must not SELECT food_listing_private_locations';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RESET ROLE;

    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_unrelated_id::text, true);
    SET LOCAL ROLE authenticated;

    BEGIN
        EXECUTE 'SELECT address_exact FROM public.food_listings LIMIT 1';
        RAISE EXCEPTION 'FAIL F-05: authenticated must not SELECT legacy address_exact';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        EXECUTE 'SELECT exact_location FROM public.food_listings LIMIT 1';
        RAISE EXCEPTION 'FAIL F-05: authenticated must not SELECT legacy exact_location';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        EXECUTE format('UPDATE public.food_listings SET address_exact = %L WHERE id = %L', 'Hack', v_legacy_listing_id);
        RAISE EXCEPTION 'FAIL F-05: authenticated must not UPDATE legacy address_exact';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    RAISE NOTICE 'PASS F-05.2: direct queries and mutations on private columns rejected for anon & authenticated';

    -- ------------------------------------------------------------------------
    -- F-05 CHECK 3: create_food_listing jitter & public-only response
    -- ------------------------------------------------------------------------
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;

    v_rpc_result := public.create_food_listing(
        'Test Biryani',
        'Fresh lunch surplus',
        'vegetarian',
        6,
        'plates',
        now() - interval '30 minutes',
        now() + interval '4 hours',
        'Keep warm',
        ARRAY['dairy'],
        'Kukatpally Metro',
        'Flat 402 Secret Building, Road 7',
        17.497313,
        78.430318,
        '{}'
    );

    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);

    IF v_rpc_result ? 'address_exact' OR v_rpc_result ? 'exact_location' THEN
        RAISE EXCEPTION 'FAIL F-05: create_food_listing leaked private location keys in JSON response';
    END IF;

    v_new_listing_id := (v_rpc_result->>'id')::uuid;
    SELECT approximate_location INTO v_approx_point FROM public.food_listings WHERE id = v_new_listing_id;
    SELECT exact_location INTO v_exact_point FROM public.food_listing_private_locations WHERE listing_id = v_new_listing_id;

    IF ST_Equals(v_approx_point::geometry, v_exact_point::geometry) THEN
        RAISE EXCEPTION 'FAIL F-05: approximate_location must NOT equal exact_location';
    END IF;

    v_offset_meters := ST_Distance(v_approx_point, v_exact_point);
    IF v_offset_meters < 195.0 OR v_offset_meters > 460.0 THEN
        RAISE EXCEPTION 'FAIL F-05: unexpected jitter offset %m (expected ~200m-450m)', v_offset_meters;
    END IF;

    -- Discovery RPC must expose approximate coordinates only
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_unrelated_id::text, true);
    SET LOCAL ROLE authenticated;

    SELECT latitude, longitude
    INTO v_nearby_lat, v_nearby_lng
    FROM public.get_nearby_food_listings(17.497313, 78.430318, 5000, NULL, NULL)
    WHERE id = v_new_listing_id;

    RESET ROLE;
    PERFORM set_config('request.jwt.claim.role', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);

    IF ABS(v_nearby_lat - 17.497313) < 0.0001 AND ABS(v_nearby_lng - 78.430318) < 0.0001 THEN
        RAISE EXCEPTION 'FAIL F-05: get_nearby_food_listings returned exact coordinates';
    END IF;
    RAISE NOTICE 'PASS F-05.3: create_food_listing & get_nearby_food_listings keep approximate offset (%m)', ROUND(v_offset_meters::numeric, 2);

    -- ------------------------------------------------------------------------
    -- F-05 CHECK 4: RLS enforces private location visibility by role/claim status
    -- ------------------------------------------------------------------------
    INSERT INTO public.claims (id, listing_id, receiver_id, requested_quantity, status)
    VALUES
        (v_claim_approved_id, v_new_listing_id, v_approved_id, 1, 'approved'),
        (v_claim_pending_id, v_new_listing_id, v_pending_id, 1, 'pending');

    -- Unrelated user: 0 rows
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    PERFORM set_config('request.jwt.claim.sub', v_unrelated_id::text, true);
    SET LOCAL ROLE authenticated;
    SELECT COUNT(*) INTO v_row_count FROM public.food_listing_private_locations WHERE listing_id = v_new_listing_id;
    RESET ROLE;
    IF v_row_count <> 0 THEN
        RAISE EXCEPTION 'FAIL F-05: unrelated user saw % private location rows', v_row_count;
    END IF;

    -- Pending receiver: 0 rows
    PERFORM set_config('request.jwt.claim.sub', v_pending_id::text, true);
    SET LOCAL ROLE authenticated;
    SELECT COUNT(*) INTO v_row_count FROM public.food_listing_private_locations WHERE listing_id = v_new_listing_id;
    RESET ROLE;
    IF v_row_count <> 0 THEN
        RAISE EXCEPTION 'FAIL F-05: pending receiver saw % private location rows', v_row_count;
    END IF;

    -- Approved receiver: 1 row
    PERFORM set_config('request.jwt.claim.sub', v_approved_id::text, true);
    SET LOCAL ROLE authenticated;
    SELECT address_exact INTO v_seen_addr FROM public.food_listing_private_locations WHERE listing_id = v_new_listing_id;
    RESET ROLE;
    IF v_seen_addr IS DISTINCT FROM 'Flat 402 Secret Building, Road 7' THEN
        RAISE EXCEPTION 'FAIL F-05: approved receiver could not read exact address';
    END IF;

    -- Donor: 1 row
    PERFORM set_config('request.jwt.claim.sub', v_donor_id::text, true);
    SET LOCAL ROLE authenticated;
    SELECT address_exact INTO v_seen_addr FROM public.food_listing_private_locations WHERE listing_id = v_new_listing_id;
    RESET ROLE;
    IF v_seen_addr IS DISTINCT FROM 'Flat 402 Secret Building, Road 7' THEN
        RAISE EXCEPTION 'FAIL F-05: donor could not read own exact address';
    END IF;

    PERFORM set_config('request.jwt.claim.role', '', true);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    RAISE NOTICE 'PASS F-05.4: private location RLS restricts exact address strictly to donor and approved receivers';
END $$;

ROLLBACK;
