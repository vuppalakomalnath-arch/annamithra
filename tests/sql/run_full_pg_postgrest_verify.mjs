import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const suffix = Date.now();
const networkName = `foodshare_full_verify_${suffix}`;
const pgContainer = `foodshare-full-pg-${suffix}`;
const pgrstContainer = `foodshare-full-pgrst-${suffix}`;
const dbPass = 'local_ephemeral_pg_pw_2026';
const jwtSecret = 'local_ephemeral_jwt_secret_at_least_32_chars_long';
const pgrstPort = 54398;

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    ...opts,
  });
}

function psql(sql, { user = 'postgres' } = {}) {
  return run(
    'docker',
    ['exec', '-i', pgContainer, 'psql', '-U', user, '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'],
    { input: sql }
  );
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
  console.log('1. Starting ephemeral Supabase Postgres 17 + PostGIS container...');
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
      if (ok !== '1') throw new Error('Postgres daemon not accepting queries');
      return true;
    },
    'Supabase Postgres ready after initdb',
    60000
  );

  // Match realistic Supabase storage & auth tables without overwriting native auth.uid()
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

    CREATE TABLE IF NOT EXISTS storage.buckets (
      id TEXT PRIMARY KEY,
      name TEXT,
      public BOOLEAN DEFAULT false,
      file_size_limit BIGINT,
      allowed_mime_types TEXT[]
    );
    ALTER TABLE storage.buckets ADD COLUMN IF NOT EXISTS file_size_limit BIGINT;
    ALTER TABLE storage.buckets ADD COLUMN IF NOT EXISTS allowed_mime_types TEXT[];

    CREATE TABLE IF NOT EXISTS storage.objects (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      bucket_id TEXT,
      name TEXT,
      owner UUID,
      metadata JSONB
    );
    ALTER TABLE storage.objects ADD COLUMN IF NOT EXISTS owner UUID;
    ALTER TABLE storage.objects ADD COLUMN IF NOT EXISTS metadata JSONB;
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

    ALTER ROLE authenticator WITH LOGIN PASSWORD '${dbPass}';
    GRANT anon, authenticated, service_role TO authenticator;
    GRANT USAGE ON SCHEMA auth, storage, extensions TO anon, authenticated, service_role;
    GRANT ALL ON TABLE storage.objects TO authenticated;
    GRANT SELECT ON TABLE storage.objects TO anon;
    GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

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

  console.log('2. Applying ALL migrations cleanly in exact production order...');
  const migrations = [
    '20261123000001_initial_schema.sql',
    '20261123000002_postgis_and_rpc.sql',
    '20261123000003_atomic_claims_and_reservations.sql',
    '20261123000004_rls_security_policies.sql',
    '20261128000001_defer_profile_until_verified.sql',
    '20261128000002_fix_rls_recursion.sql',
  ];
  for (const file of migrations) {
    psql(fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8'), {
      user: 'supabase_admin',
    });
  }

  // Simulate cloud Supabase default public schema grants prior to P0/P1-P3 hardening
  psql(
    `
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
    GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated, service_role;
  `,
    { user: 'supabase_admin' }
  );

  const donorId = '11111111-1111-4111-8111-111111111111';
  const approvedId = '22222222-2222-4222-8222-222222222222';
  const pendingId = '33333333-3333-4333-8333-333333333333';
  const unrelatedId = '44444444-4444-4444-8444-444444444444';
  const adminId = '66666666-6666-4666-8666-666666666666';
  const legacyListingId = '55555555-5555-4555-8555-555555555555';

  // Seed legacy data before applying P0 & P1-P3 migrations (tests real migration backfill)
  psql(`
    INSERT INTO auth.users (id, email, email_confirmed_at, last_sign_in_at, raw_user_meta_data)
    VALUES
      ('${donorId}', 'donor@test.local', now(), now(), '{"full_name":"Donor","user_type":"individual"}'),
      ('${approvedId}', 'approved@test.local', now(), now(), '{"full_name":"Approved","user_type":"individual"}'),
      ('${pendingId}', 'pending@test.local', now(), now(), '{"full_name":"Pending","user_type":"individual"}'),
      ('${unrelatedId}', 'unrelated@test.local', now(), now(), '{"full_name":"Unrelated","user_type":"individual"}'),
      ('${adminId}', 'admin@test.local', now(), now(), '{"full_name":"Admin","user_type":"organization"}')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, full_name, user_type, is_admin)
    VALUES
      ('${donorId}', 'Donor', 'individual', false),
      ('${approvedId}', 'Approved', 'individual', false),
      ('${pendingId}', 'Pending', 'individual', false),
      ('${unrelatedId}', 'Unrelated', 'individual', false),
      ('${adminId}', 'Admin', 'organization', false)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.food_listings (
      id, donor_id, title, description, food_type,
      total_quantity, available_quantity, reserved_quantity, unit,
      preparation_time, safe_pickup_deadline, storage_instructions,
      allergens, approximate_location, exact_location, address_approx, address_exact, status
    ) VALUES (
      '${legacyListingId}', '${donorId}', 'Legacy Unjittered Curry', 'Fresh home cooked curry meal', 'vegetarian',
      4, 4, 0, 'portions',
      now() - interval '1 hour', now() + interval '6 hours', 'Keep refrigerated',
      '{}',
      ST_SetSRID(ST_MakePoint(78.430318, 17.497313), 4326)::geography,
      ST_SetSRID(ST_MakePoint(78.430318, 17.497313), 4326)::geography,
      'Near Metro Station', 'Secret Legacy Apt 7B', 'active'
    );
  `);

  for (const file of [
    '20261128000003_p0_admin_and_location_security.sql',
    '20261129000001_security_hardening_p1_p3.sql',
  ]) {
    psql(fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8'), {
      user: 'supabase_admin',
    });
  }
  console.log('All migrations including P0 and P1-P3 applied cleanly.');

  console.log('3. Running PostgreSQL SQL permission & behavioral test suites (P0 + P1-P3)...');
  psql(fs.readFileSync(path.join(root, 'tests/sql/p0_postgres_permissions.test.sql'), 'utf8'), {
    user: 'supabase_admin',
  });
  psql(fs.readFileSync(path.join(root, 'tests/sql/p1_p3_postgres_permissions.test.sql'), 'utf8'), {
    user: 'supabase_admin',
  });
  console.log('Both PostgreSQL permission test suites passed.');

  console.log('4. Starting ephemeral PostgREST v12 container & running full HTTP integration checks...');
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
  const unrelatedJwt = signJwt({ role: 'authenticated', aud: 'authenticated', sub: unrelatedId, email: 'unrelated@test.local' });
  const adminJwt = signJwt({ role: 'authenticated', aud: 'authenticated', sub: adminId, email: 'admin@test.local' });
  const serviceJwt = signJwt({ role: 'service_role', aud: 'authenticated' });

  // Promote adminId strictly via service_role RPC
  const promoteRes = await pgrst('/rpc/admin_set_profile_admin_status', {
    method: 'POST',
    token: serviceJwt,
    body: { p_target_user_id: adminId, p_is_admin: true },
  });
  assert.equal(promoteRes.ok, true);

  // Create two listings from same exact location via RPC -> verify deterministic obfuscation
  const makeListingBody = (title) => ({
    p_title: title,
    p_description: 'Freshly prepared nutritious home meal for neighbors.',
    p_food_type: 'vegan',
    p_total_quantity: 5,
    p_unit: 'boxes',
    p_preparation_time: new Date(Date.now() - 3600000).toISOString(),
    p_safe_pickup_deadline: new Date(Date.now() + 7200000).toISOString(),
    p_storage_instructions: 'Keep refrigerated below 4C',
    p_allergens: [],
    p_address_approx: 'Public Block B',
    p_address_exact: 'Apt 12B Private Tower',
    p_latitude: 17.497313,
    p_longitude: 78.430318,
    p_images: ['https://example.supabase.co/storage/v1/object/public/food-listing-images/sample.jpg'],
  });

  const c1 = await pgrst('/rpc/create_food_listing', { method: 'POST', token: donorJwt, body: makeListingBody('Dish Alpha') });
  const c2 = await pgrst('/rpc/create_food_listing', { method: 'POST', token: donorJwt, body: makeListingBody('Dish Beta') });
  assert.equal(c1.ok, true, `create_food_listing 1 failed: ${JSON.stringify(c1)}`);
  assert.equal(c2.ok, true, `create_food_listing 2 failed: ${JSON.stringify(c2)}`);

  const nearby = await pgrst('/rpc/get_nearby_food_listings', {
    method: 'POST',
    token: anonJwt,
    body: { p_lat: 17.497313, p_lng: 78.430318, p_radius_meters: 5000 },
  });
  assert.equal(nearby.ok, true);
  const row1 = nearby.json.find((r) => r.id === c1.json.id);
  const row2 = nearby.json.find((r) => r.id === c2.json.id);
  assert.ok(row1 && row2);
  assert.equal(row1.latitude, row2.latitude, 'Repeated donor listings must share identical deterministic approximate latitude');
  assert.equal(row1.longitude, row2.longitude, 'Repeated donor listings must share identical deterministic approximate longitude');
  assert.notEqual(row1.latitude, 17.497313);

  // Inventory & status tampering via PATCH /food_listings must fail
  const tamperInv = await pgrst(`/food_listings?id=eq.${c1.json.id}`, {
    method: 'PATCH',
    token: donorJwt,
    body: { available_quantity: 500 },
  });
  assert.equal(tamperInv.ok, false);

  const tamperStatus = await pgrst(`/food_listings?id=eq.${c1.json.id}`, {
    method: 'PATCH',
    token: donorJwt,
    body: { status: 'cancelled' },
  });
  assert.equal(tamperStatus.ok, false);

  // Safe descriptive edit succeeds
  const safeEdit = await pgrst(`/food_listings?id=eq.${c1.json.id}`, {
    method: 'PATCH',
    token: donorJwt,
    body: { title: 'Dish Alpha Updated' },
  });
  assert.equal(safeEdit.ok, true);

  // Claim + Approve + OTP visibility & receiver-before-donor handover via PostgREST
  const reqClaim = await pgrst('/rpc/request_food_claim', {
    method: 'POST',
    token: approvedJwt,
    body: { p_listing_id: c1.json.id, p_quantity: 2 },
  });
  assert.equal(reqClaim.ok, true);
  const claimId = reqClaim.json;

  const appClaim = await pgrst('/rpc/approve_food_claim', {
    method: 'POST',
    token: donorJwt,
    body: { p_claim_id: claimId },
  });
  assert.equal(appClaim.ok, true);

  // Donor CANNOT read handover_otp column directly or via RPC
  const donorSelectOtp = await pgrst(`/claims?id=eq.${claimId}&select=id,handover_otp`, { token: donorJwt });
  assert.equal(donorSelectOtp.ok, false);
  const donorOtpRpc = await pgrst('/rpc/get_claim_handover_otp', {
    method: 'POST',
    token: donorJwt,
    body: { p_claim_id: claimId },
  });
  assert.equal(donorOtpRpc.ok, true);
  assert.equal(donorOtpRpc.json, null);

  // Receiver gets valid 6-digit OTP via RPC
  const recvOtpRpc = await pgrst('/rpc/get_claim_handover_otp', {
    method: 'POST',
    token: approvedJwt,
    body: { p_claim_id: claimId },
  });
  assert.equal(recvOtpRpc.ok, true);
  assert.match(recvOtpRpc.json, /^\d{6}$/);

  // Donor cannot finalize before receiver confirms
  const prematureDonor = await pgrst('/rpc/confirm_dual_handover', {
    method: 'POST',
    token: donorJwt,
    body: { p_claim_id: claimId, p_role: 'donor', p_otp: recvOtpRpc.json },
  });
  assert.equal(prematureDonor.ok, false);

  // Receiver confirms -> Donor verifies wrong OTP (persists attempt) -> Donor verifies right OTP
  const recvConfirm = await pgrst('/rpc/confirm_dual_handover', {
    method: 'POST',
    token: approvedJwt,
    body: { p_claim_id: claimId, p_role: 'receiver' },
  });
  assert.equal(recvConfirm.ok, true);
  assert.equal(recvConfirm.json.is_completed, false);

  const wrongOtp = await pgrst('/rpc/confirm_dual_handover', {
    method: 'POST',
    token: donorJwt,
    body: { p_claim_id: claimId, p_role: 'donor', p_otp: '000000' },
  });
  assert.equal(wrongOtp.ok, true);
  assert.equal(wrongOtp.json.status, 'invalid_otp');
  assert.equal(wrongOtp.json.attempts_remaining, 4);

  const goodOtp = await pgrst('/rpc/confirm_dual_handover', {
    method: 'POST',
    token: donorJwt,
    body: { p_claim_id: claimId, p_role: 'donor', p_otp: recvOtpRpc.json },
  });
  assert.equal(goodOtp.ok, true);
  assert.equal(goodOtp.json.is_completed, true);

  // Cancel listing without approved claims works via cancel_food_listing RPC
  const cancelBeta = await pgrst('/rpc/cancel_food_listing', {
    method: 'POST',
    token: donorJwt,
    body: { p_listing_id: c2.json.id },
  });
  assert.equal(cancelBeta.ok, true);
  assert.equal(cancelBeta.json.status, 'cancelled');

  // Reports & Admin moderation via PostgREST
  const createReport = await pgrst('/reports', {
    method: 'POST',
    token: unrelatedJwt,
    extraHeaders: { Prefer: 'return=representation' },
    body: { reporter_id: unrelatedId, reported_listing_id: c1.json.id, reason: 'Allergen check', status: 'resolved' },
  });
  assert.equal(createReport.ok, true);
  assert.equal(createReport.json[0].status, 'pending');
  const reportId = createReport.json[0].id;

  const nonAdminResolve = await pgrst('/rpc/resolve_safety_report', {
    method: 'POST',
    token: unrelatedJwt,
    body: { p_report_id: reportId, p_status: 'resolved' },
  });
  assert.equal(nonAdminResolve.ok, false);

  const adminResolve = await pgrst('/rpc/resolve_safety_report', {
    method: 'POST',
    token: adminJwt,
    body: { p_report_id: reportId, p_status: 'resolved' },
  });
  assert.equal(adminResolve.ok, true);
  assert.equal(adminResolve.json.status, 'resolved');
  assert.equal(adminResolve.json.resolved_by, adminId);

  console.log('ALL FULL P0 + P1-P3 POSTGRES & POSTGREST CHECKS PASSED.');
} finally {
  for (const c of [pgrstContainer, pgContainer]) {
    try {
      run('docker', ['rm', '-f', c]);
    } catch {}
  }
  try {
    run('docker', ['network', 'rm', networkName]);
  } catch {}
}
