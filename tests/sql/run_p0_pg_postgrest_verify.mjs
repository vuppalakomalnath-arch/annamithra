import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const networkName = `foodshare_pg_verify_${Date.now()}`;
const pgContainer = `foodshare-pg-${Date.now()}`;
const pgrstContainer = `foodshare-pgrst-${Date.now()}`;
const dbPass = 'local_ephemeral_pg_pw_2026';
const jwtSecret = 'local_ephemeral_jwt_secret_at_least_32_chars_long';
const pgrstPort = 54399;

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    ...opts,
  });
}

function psql(sql, { user = 'postgres' } = {}) {
  const args = [
    'exec',
    '-i',
    pgContainer,
    'psql',
    '-U',
    user,
    '-d',
    'postgres',
    '-v',
    'ON_ERROR_STOP=1',
  ];
  return run('docker', args, { input: sql });
}

function signJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({
      iss: 'supabase',
      iat: Math.floor(Date.now() / 1000) - 10,
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...payload,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', jwtSecret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

async function waitFor(fn, label, timeoutMs = 45000) {
  const start = Date.now();
  let lastErr;
  while (Date.now() - start < timeoutMs) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 750));
    }
  }
  throw new Error(`Timed out waiting for ${label}: ${lastErr?.message || lastErr}`);
}

async function pgrst(endpoint, { method = 'GET', token, body, extraHeaders = {} } = {}) {
  const headers = { 'Content-Type': 'application/json', ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`http://127.0.0.1:${pgrstPort}${endpoint}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, ok: res.ok, json };
}

try {
  console.log('1. Starting ephemeral Supabase Postgres 17 + PostGIS network & container...');
  run('docker', ['network', 'create', networkName]);
  run('docker', [
    'run',
    '-d',
    '--rm',
    '--name',
    pgContainer,
    '--network',
    networkName,
    '-e',
    `POSTGRES_PASSWORD=${dbPass}`,
    'public.ecr.aws/supabase/postgres:17.12.0.000',
  ]);

  await waitFor(
    () => {
      const logs = run('docker', ['logs', pgContainer]);
      if (!logs.includes('PostgreSQL init process complete; ready for start up')) {
        throw new Error('initdb process still running');
      }
      const ok = run('docker', [
        'exec',
        pgContainer,
        'psql',
        '-U',
        'supabase_admin',
        '-d',
        'postgres',
        '-tAc',
        'SELECT 1;',
      ]).trim();
      if (ok !== '1') throw new Error('Postgres main daemon not accepting queries yet');
      return true;
    },
    'Supabase Postgres ready after initdb',
    60000
  );

  // Ensure minimal auth.users, auth.uid(), storage tables & authenticator role exist
  psql(
    `
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        CREATE PUBLICATION supabase_realtime;
      END IF;
    END $$;

    CREATE TABLE IF NOT EXISTS auth.users (
      id UUID PRIMARY KEY,
      email TEXT,
      email_confirmed_at TIMESTAMPTZ,
      last_sign_in_at TIMESTAMPTZ,
      raw_user_meta_data JSONB
    );
    ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS email_confirmed_at TIMESTAMPTZ;
    ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS last_sign_in_at TIMESTAMPTZ;
    ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS raw_user_meta_data JSONB;

    -- Do NOT overwrite auth.uid() — verify migrations against the native
    -- Supabase auth.uid() function shipped in supabase/postgres:17.12.0.000.
    CREATE TABLE IF NOT EXISTS storage.buckets (id TEXT PRIMARY KEY, name TEXT, public BOOLEAN DEFAULT false);
    CREATE TABLE IF NOT EXISTS storage.objects (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id TEXT, name TEXT);

    ALTER ROLE authenticator WITH LOGIN PASSWORD '${dbPass}';
    GRANT anon, authenticated, service_role TO authenticator;
    GRANT USAGE ON SCHEMA auth, storage, extensions TO anon, authenticated, service_role;
    GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

    -- PostgREST v12 sets request.jwt.claims (JSON) rather than legacy
    -- request.jwt.claim.* GUCs. Supabase's API layer populates claim GUCs
    -- before executing queries; register a test-only pre-request hook in
    -- extensions so native auth.uid() runs unmodified.
    CREATE OR REPLACE FUNCTION extensions.postgrest_pre_request()
    RETURNS void AS $$
    DECLARE
      v_claims json := current_setting('request.jwt.claims', true)::json;
    BEGIN
      IF v_claims IS NOT NULL THEN
        PERFORM set_config('request.jwt.claim.sub', COALESCE(v_claims->>'sub', ''), true);
        PERFORM set_config('request.jwt.claim.role', COALESCE(v_claims->>'role', ''), true);
        PERFORM set_config('request.jwt.claim.email', COALESCE(v_claims->>'email', ''), true);
      END IF;
    END;
    $$ LANGUAGE plpgsql;

    GRANT EXECUTE ON FUNCTION extensions.postgrest_pre_request() TO anon, authenticated, service_role;
  `,
    { user: 'supabase_admin' }
  );

  console.log('2. Applying migrations 01..20261128000002 + inspecting pre-P0 grants + seed row...');
  const preMigrations = [
    '20261123000001_initial_schema.sql',
    '20261123000002_postgis_and_rpc.sql',
    '20261123000003_atomic_claims_and_reservations.sql',
    '20261123000004_rls_security_policies.sql',
    '20261128000001_defer_profile_until_verified.sql',
    '20261128000002_fix_rls_recursion.sql',
  ];
  for (const file of preMigrations) {
    const sql = fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8');
    psql(sql, { user: 'supabase_admin' });
  }

  // Simulate Supabase default schema privileges on public before P0 migration
  psql(
    `
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated, service_role;
  `,
    { user: 'supabase_admin' }
  );

  const preTablePrivs = psql(`
    SELECT grantee, privilege_type
    FROM information_schema.table_privileges
    WHERE table_schema = 'public' AND table_name = 'food_listings'
      AND grantee IN ('PUBLIC', 'anon', 'authenticated')
    ORDER BY grantee, privilege_type;
  `);
  console.log('Pre-P0 table_privileges on public.food_listings:\n' + preTablePrivs.trim());

  // Seed sample auth + profile + legacy listing row (with exact=approx to test re-jittering)
  const donorId = '11111111-1111-4111-8111-111111111111';
  const approvedId = '22222222-2222-4222-8222-222222222222';
  const pendingId = '33333333-3333-4333-8333-333333333333';
  const unrelatedId = '44444444-4444-4444-8444-444444444444';
  const legacyListingId = '55555555-5555-4555-8555-555555555555';

  psql(`
    INSERT INTO auth.users (id, email, email_confirmed_at, last_sign_in_at, raw_user_meta_data)
    VALUES
      ('${donorId}', 'donor@test.local', now(), now(), '{"full_name":"Donor","user_type":"individual"}'),
      ('${approvedId}', 'approved@test.local', now(), now(), '{"full_name":"Approved","user_type":"individual"}'),
      ('${pendingId}', 'pending@test.local', now(), now(), '{"full_name":"Pending","user_type":"individual"}'),
      ('${unrelatedId}', 'unrelated@test.local', now(), now(), '{"full_name":"Unrelated","user_type":"individual"}')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, full_name, user_type, is_admin, created_at, updated_at)
    VALUES
      ('${donorId}', 'Donor', 'individual', false, now(), now()),
      ('${approvedId}', 'Approved', 'individual', false, now(), now()),
      ('${pendingId}', 'Pending', 'individual', false, now(), now()),
      ('${unrelatedId}', 'Unrelated', 'individual', false, now(), now())
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.food_listings (
      id, donor_id, title, description, food_type,
      total_quantity, available_quantity, reserved_quantity, unit,
      preparation_time, safe_pickup_deadline, storage_instructions,
      allergens, approximate_location, exact_location, address_approx, address_exact, status
    ) VALUES (
      '${legacyListingId}', '${donorId}', 'Legacy Unjittered Curry', 'Fresh home meal', 'vegetarian',
      4, 4, 0, 'portions',
      now() - interval '1 hour', now() + interval '6 hours', 'Keep refrigerated',
      '{}',
      ST_SetSRID(ST_MakePoint(78.430318, 17.497313), 4326)::geography,
      ST_SetSRID(ST_MakePoint(78.430318, 17.497313), 4326)::geography,
      'Near Metro Station', 'Secret Legacy Apt 7B', 'active'
    );
  `);

  console.log('3. Applying P0 migration 20261128000003_p0_admin_and_location_security.sql...');
  const p0Sql = fs.readFileSync(
    path.join(root, 'supabase/migrations/20261128000003_p0_admin_and_location_security.sql'),
    'utf8'
  );
  const p0Result = execFileSync(
    'docker',
    ['exec', '-i', pgContainer, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'],
    { input: p0Sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
  );
  console.log('P0 migration applied cleanly.', p0Result ? `(${p0Result.trim()})` : '');

  const postTablePrivs = psql(`
    SELECT grantee, privilege_type
    FROM information_schema.table_privileges
    WHERE table_schema = 'public' AND table_name = 'food_listings'
      AND grantee IN ('PUBLIC', 'anon', 'authenticated')
    ORDER BY grantee, privilege_type;
  `);
  const postPrivateColPrivs = psql(`
    SELECT grantee, column_name, privilege_type
    FROM information_schema.column_privileges
    WHERE table_schema = 'public' AND table_name = 'food_listings'
      AND column_name IN ('address_exact', 'exact_location')
      AND grantee IN ('PUBLIC', 'anon', 'authenticated')
    ORDER BY grantee, column_name, privilege_type;
  `);
  console.log('Post-P0 table_privileges on public.food_listings:\n' + (postTablePrivs.trim() || '(none except DELETE for authenticated)'));
  console.log('Post-P0 private column_privileges:\n' + (postPrivateColPrivs.trim() || '(none)'));

  console.log('4. Running PostgreSQL SQL permission test suite tests/sql/p0_postgres_permissions.test.sql...');
  const testSql = fs.readFileSync(
    path.join(root, 'tests/sql/p0_postgres_permissions.test.sql'),
    'utf8'
  );
  psql(testSql, { user: 'supabase_admin' });
  console.log('PostgreSQL permission test suite passed.');

  console.log('5. Starting ephemeral PostgREST container & running HTTP API permission checks...');
  run('docker', [
    'run',
    '-d',
    '--rm',
    '--name',
    pgrstContainer,
    '--network',
    networkName,
    '-p',
    `127.0.0.1:${pgrstPort}:3000`,
    '-e',
    `PGRST_DB_URI=postgres://authenticator:${dbPass}@${pgContainer}:5432/postgres`,
    '-e',
    'PGRST_DB_SCHEMAS=public',
    '-e',
    'PGRST_DB_ANON_ROLE=anon',
    '-e',
    `PGRST_JWT_SECRET=${jwtSecret}`,
    '-e',
    'PGRST_DB_PRE_REQUEST=extensions.postgrest_pre_request',
    'postgrest/postgrest:v12.2.3',
  ]);

  await waitFor(async () => {
    const res = await fetch(`http://127.0.0.1:${pgrstPort}/`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  }, 'PostgREST ready');

  const anonJwt = signJwt({ role: 'anon', aud: 'anon' });
  const donorJwt = signJwt({ role: 'authenticated', aud: 'authenticated', sub: donorId, email: 'donor@test.local' });
  const approvedJwt = signJwt({ role: 'authenticated', aud: 'authenticated', sub: approvedId, email: 'approved@test.local' });
  const pendingJwt = signJwt({ role: 'authenticated', aud: 'authenticated', sub: pendingId, email: 'pending@test.local' });
  const unrelatedJwt = signJwt({ role: 'authenticated', aud: 'authenticated', sub: unrelatedId, email: 'unrelated@test.local' });
  const serviceJwt = signJwt({ role: 'service_role', aud: 'authenticated' });

  // A. PostgREST food_listings column & wildcard denial for anon & authenticated
  const anonSelectExact = await pgrst('/food_listings?select=id,address_exact', { token: anonJwt });
  assert.equal(anonSelectExact.ok, false, `Expected anon select=address_exact to fail, got ${anonSelectExact.status}`);

  const authSelectExact = await pgrst('/food_listings?select=id,exact_location', { token: unrelatedJwt });
  assert.equal(authSelectExact.ok, false, `Expected auth select=exact_location to fail, got ${authSelectExact.status}`);

  // Wildcard select=* fails in PostgREST because column-level SELECT excludes private columns
  const anonSelectStar = await pgrst('/food_listings?select=*', { token: anonJwt });
  assert.equal(anonSelectStar.ok, false, `Expected select=* to be denied by column grants, got ${anonSelectStar.status}`);

  // Explicit public column list (matching PUBLIC_LISTING_COLUMNS) succeeds
  const anonSelectPublic = await pgrst(
    '/food_listings?select=id,donor_id,title,description,food_type,total_quantity,available_quantity,reserved_quantity,unit,preparation_time,safe_pickup_deadline,storage_instructions,allergens,approximate_location,address_approx,images,status,created_at,updated_at',
    { token: anonJwt }
  );
  assert.equal(anonSelectPublic.ok, true, `Expected public explicit select to succeed, got ${anonSelectPublic.status}: ${JSON.stringify(anonSelectPublic)}`);
  assert.equal(anonSelectPublic.json.length, 1);
  assert.equal('address_exact' in anonSelectPublic.json[0], false, 'address_exact must not appear');
  assert.equal('exact_location' in anonSelectPublic.json[0], false, 'exact_location must not appear');

  const authInsertListing = await pgrst('/food_listings', {
    method: 'POST',
    token: donorJwt,
    body: { donor_id: donorId, title: 'Bypass', address_exact: 'Bypass' },
  });
  assert.equal(authInsertListing.ok, false, `Expected direct POST /food_listings to fail, got ${authInsertListing.status}`);

  const authPatchExact = await pgrst(`/food_listings?id=eq.${legacyListingId}`, {
    method: 'PATCH',
    token: donorJwt,
    body: { address_exact: 'Modified Secret' },
  });
  assert.equal(authPatchExact.ok, false, `Expected direct PATCH address_exact to fail, got ${authPatchExact.status}`);

  const authPatchExactLoc = await pgrst(`/food_listings?id=eq.${legacyListingId}`, {
    method: 'PATCH',
    token: donorJwt,
    body: { exact_location: 'POINT(78.4 17.5)' },
  });
  assert.equal(authPatchExactLoc.ok, false, `Expected direct PATCH exact_location to fail, got ${authPatchExactLoc.status}`);

  // Unauthenticated anon call to create_food_listing must be denied
  const anonCreateRes = await pgrst('/rpc/create_food_listing', {
    method: 'POST',
    token: anonJwt,
    body: {
      p_title: 'Anon Bypass',
      p_description: 'Should fail',
      p_food_type: 'vegan',
      p_total_quantity: 1,
      p_unit: 'box',
      p_preparation_time: new Date(Date.now() - 3600000).toISOString(),
      p_safe_pickup_deadline: new Date(Date.now() + 7200000).toISOString(),
      p_storage_instructions: 'Refrigerate',
      p_allergens: [],
      p_address_approx: 'Public',
      p_address_exact: 'Private',
      p_latitude: 17.497313,
      p_longitude: 78.430318,
      p_images: [],
    },
  });
  assert.equal(anonCreateRes.ok, false, `Expected anon create_food_listing RPC to fail, got ${anonCreateRes.status}`);

  // B. Create a listing via PostgREST RPC + verify jitter & claim-gated exact address
  const createRes = await pgrst('/rpc/create_food_listing', {
    method: 'POST',
    token: donorJwt,
    body: {
      p_title: 'PostgREST Jitter Check',
      p_description: 'Created via HTTP RPC',
      p_food_type: 'vegan',
      p_total_quantity: 5,
      p_unit: 'boxes',
      p_preparation_time: new Date(Date.now() - 3600000).toISOString(),
      p_safe_pickup_deadline: new Date(Date.now() + 7200000).toISOString(),
      p_storage_instructions: 'Refrigerate',
      p_allergens: [],
      p_address_approx: 'Public Block B',
      p_address_exact: 'Apt 12B Private Tower',
      p_latitude: 17.497313,
      p_longitude: 78.430318,
      p_images: [],
    },
  });
  assert.equal(createRes.ok, true, `create_food_listing RPC failed: ${JSON.stringify(createRes)}`);
  assert.equal(createRes.json.donor_id, donorId, 'donor_id must match authenticated JWT sub via native auth.uid()');
  assert.equal('address_exact' in createRes.json, false);
  assert.equal('exact_location' in createRes.json, false);
  const createdListingId = createRes.json.id;

  const nearbyRes = await pgrst('/rpc/get_nearby_food_listings', {
    method: 'POST',
    token: anonJwt,
    body: { p_lat: 17.497313, p_lng: 78.430318, p_radius_meters: 5000 },
  });
  assert.equal(nearbyRes.ok, true);
  assert.equal(nearbyRes.json.length, 2, 'Expected both legacy (re-jittered) and newly created listing');
  for (const row of nearbyRes.json) {
    assert.equal('address_exact' in row, false);
    assert.equal('exact_location' in row, false);
    const sameAsExact =
      Math.abs(row.latitude - 17.497313) < 0.0001 && Math.abs(row.longitude - 78.430318) < 0.0001;
    assert.equal(sameAsExact, false, `Listing ${row.id} exposed exact coordinates via discovery RPC`);
  }

  // Create pending + approved claims via RPC
  const pendingClaimRes = await pgrst('/rpc/request_food_claim', {
    method: 'POST',
    token: pendingJwt,
    body: { p_listing_id: createdListingId, p_quantity: 1 },
  });
  assert.equal(pendingClaimRes.ok, true);

  const approvedClaimRes = await pgrst('/rpc/request_food_claim', {
    method: 'POST',
    token: approvedJwt,
    body: { p_listing_id: createdListingId, p_quantity: 1 },
  });
  assert.equal(approvedClaimRes.ok, true);

  const approveAction = await pgrst('/rpc/approve_food_claim', {
    method: 'POST',
    token: donorJwt,
    body: { p_claim_id: approvedClaimRes.json },
  });
  assert.equal(approveAction.ok, true);

  // Private location queries through PostgREST
  const privAnon = await pgrst(`/food_listing_private_locations?listing_id=eq.${createdListingId}`, { token: anonJwt });
  assert.equal(privAnon.ok, false, 'anon must be denied from food_listing_private_locations');

  const privPending = await pgrst(`/food_listing_private_locations?listing_id=eq.${createdListingId}`, { token: pendingJwt });
  assert.equal(privPending.ok, true);
  assert.deepEqual(privPending.json, [], 'Pending claimant must receive []');

  const privUnrelated = await pgrst(`/food_listing_private_locations?listing_id=eq.${createdListingId}`, { token: unrelatedJwt });
  assert.equal(privUnrelated.ok, true);
  assert.deepEqual(privUnrelated.json, [], 'Unrelated authenticated user must receive []');

  const privApproved = await pgrst(`/food_listing_private_locations?listing_id=eq.${createdListingId}`, { token: approvedJwt });
  assert.equal(privApproved.ok, true);
  assert.equal(privApproved.json.length, 1);
  assert.equal(privApproved.json[0].address_exact, 'Apt 12B Private Tower');

  const privDonor = await pgrst(`/food_listing_private_locations?listing_id=eq.${createdListingId}`, { token: donorJwt });
  assert.equal(privDonor.ok, true);
  assert.equal(privDonor.json.length, 1);
  assert.equal(privDonor.json[0].address_exact, 'Apt 12B Private Tower');

  // C. Admin privilege escalation & service_role RPC via PostgREST
  const anonAdminRpc = await pgrst('/rpc/admin_set_profile_admin_status', {
    method: 'POST',
    token: anonJwt,
    body: { p_target_user_id: unrelatedId, p_is_admin: true },
  });
  assert.equal(anonAdminRpc.ok, false);

  const authAdminRpc = await pgrst('/rpc/admin_set_profile_admin_status', {
    method: 'POST',
    token: unrelatedJwt,
    body: { p_target_user_id: unrelatedId, p_is_admin: true },
  });
  assert.equal(authAdminRpc.ok, false);

  // Normal profile edit via PostgREST PATCH and upsert via POST preserve profile editing/initialization
  const normalProfilePatch = await pgrst(`/profiles?id=eq.${unrelatedId}`, {
    method: 'PATCH',
    token: unrelatedJwt,
    body: { bio: 'Normal PostgREST update works' },
  });
  assert.equal(normalProfilePatch.ok, true, `Normal PATCH /profiles failed: ${JSON.stringify(normalProfilePatch)}`);

  const normalProfileUpsert = await pgrst('/profiles?on_conflict=id', {
    method: 'POST',
    token: unrelatedJwt,
    extraHeaders: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: {
      id: unrelatedId,
      full_name: 'Unrelated Verified',
      user_type: 'individual',
      avatar_url: null,
      phone: null,
    },
  });
  assert.equal(normalProfileUpsert.ok, true, `Normal UPSERT /profiles failed: ${JSON.stringify(normalProfileUpsert)}`);

  const authPatchAdmin = await pgrst(`/profiles?id=eq.${unrelatedId}`, {
    method: 'PATCH',
    token: unrelatedJwt,
    body: { is_admin: true },
  });
  assert.equal(authPatchAdmin.ok, false);

  const authPostAdmin = await pgrst('/profiles', {
    method: 'POST',
    token: unrelatedJwt,
    body: { id: unrelatedId, full_name: 'Escalated', user_type: 'individual', is_admin: true },
  });
  assert.equal(authPostAdmin.ok, false);

  const authUpsertAdmin = await pgrst('/profiles?on_conflict=id', {
    method: 'POST',
    token: unrelatedJwt,
    extraHeaders: { Prefer: 'resolution=merge-duplicates' },
    body: { id: unrelatedId, full_name: 'Escalated', user_type: 'individual', is_admin: true },
  });
  assert.equal(authUpsertAdmin.ok, false);

  const serviceAdminGrant = await pgrst('/rpc/admin_set_profile_admin_status', {
    method: 'POST',
    token: serviceJwt,
    body: { p_target_user_id: unrelatedId, p_is_admin: true },
  });
  assert.equal(serviceAdminGrant.ok, true, `service_role RPC failed: ${JSON.stringify(serviceAdminGrant)}`);
  assert.equal(serviceAdminGrant.json, true);

  const serviceAdminRevoke = await pgrst('/rpc/admin_set_profile_admin_status', {
    method: 'POST',
    token: serviceJwt,
    body: { p_target_user_id: unrelatedId, p_is_admin: false },
  });
  assert.equal(serviceAdminRevoke.ok, true);
  assert.equal(serviceAdminRevoke.json, true);

  console.log(
    `ALL POSTGREST & POSTGRES PERMISSION CHECKS PASSED:
- anon GET /food_listings?select=id,address_exact -> HTTP ${anonSelectExact.status}
- auth GET /food_listings?select=id,exact_location -> HTTP ${authSelectExact.status}
- anon GET /food_listings?select=* -> HTTP ${anonSelectStar.status} (denied due to column-level SELECT exclusion)
- anon GET /food_listings?select=<PUBLIC_LISTING_COLUMNS> -> HTTP ${anonSelectPublic.status} (public columns only)
- donor POST /food_listings -> HTTP ${authInsertListing.status}
- donor PATCH /food_listings (address_exact) -> HTTP ${authPatchExact.status}
- anon GET /food_listing_private_locations -> HTTP ${privAnon.status}
- pending/unrelated GET /food_listing_private_locations -> HTTP ${privPending.status} ([])
- approved/donor GET /food_listing_private_locations -> HTTP ${privApproved.status} (1 row)
- authenticated PATCH /profiles (bio) -> HTTP ${normalProfilePatch.status}
- authenticated UPSERT /profiles -> HTTP ${normalProfileUpsert.status}
- authenticated POST /profiles (is_admin=true) -> HTTP ${authPostAdmin.status}
- authenticated PATCH /profiles (is_admin=true) -> HTTP ${authPatchAdmin.status}
- anon/auth POST /rpc/admin_set_profile_admin_status -> HTTP ${anonAdminRpc.status}/${authAdminRpc.status}
- service_role POST /rpc/admin_set_profile_admin_status -> HTTP ${serviceAdminGrant.status} (true)`
  );
} finally {
  for (const c of [pgrstContainer, pgContainer]) {
    try {
      run('docker', ['rm', '-f', c]);
    } catch {
      // ignore if never created
    }
  }
  try {
    run('docker', ['network', 'rm', networkName]);
  } catch {
    // ignore
  }
}
