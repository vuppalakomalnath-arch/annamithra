import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const suffix = Date.now();
const networkName = `foodshare_final_verify_${suffix}`;
const pgContainer = `foodshare-final-pg-${suffix}`;
const pgrstContainer = `foodshare-final-pgrst-${suffix}`;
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
  console.log('1. Starting ephemeral Supabase Postgres 17 + PostGIS container (FINAL VERIFY)...');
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
    'Supabase Postgres ready',
    60000
  );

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

  console.log('2. Applying ALL 10 migrations cleanly in exact production order...');
  const preLegacyMigrations = [
    '20261123000001_initial_schema.sql',
    '20261123000002_postgis_and_rpc.sql',
    '20261123000003_atomic_claims_and_reservations.sql',
    '20261123000004_rls_security_policies.sql',
    '20261128000001_defer_profile_until_verified.sql',
    '20261128000002_fix_rls_recursion.sql',
  ];
  for (const file of preLegacyMigrations) {
    psql(fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8'), {
      user: 'supabase_admin',
    });
  }

  // Match cloud default grants prior to hardening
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
  const recv1Id = '22222222-2222-4222-8222-222222222222';
  const recv2Id = '33333333-3333-4333-8333-333333333333';
  const strangerId = '44444444-4444-4444-8444-444444444444';
  const adminId = '66666666-6666-4666-8666-666666666666';

  psql(`
    INSERT INTO auth.users (id, email, email_confirmed_at, last_sign_in_at, raw_user_meta_data)
    VALUES
      ('${donorId}', 'donor@test.local', now(), now(), '{"full_name":"Donor","user_type":"individual"}'),
      ('${recv1Id}', 'recv1@test.local', now(), now(), '{"full_name":"Recv1","user_type":"individual"}'),
      ('${recv2Id}', 'recv2@test.local', now(), now(), '{"full_name":"Recv2","user_type":"individual"}'),
      ('${strangerId}', 'stranger@test.local', now(), now(), '{"full_name":"Stranger","user_type":"individual"}'),
      ('${adminId}', 'admin@test.local', now(), now(), '{"full_name":"Admin","user_type":"organization"}')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, full_name, user_type, phone, is_admin)
    VALUES
      ('${donorId}', 'Donor', 'individual', '+15550000001', false),
      ('${recv1Id}', 'Recv1', 'individual', '+15550000002', false),
      ('${recv2Id}', 'Recv2', 'individual', '+15550000003', false),
      ('${strangerId}', 'Stranger', 'individual', '+15550000004', false),
      ('${adminId}', 'Admin', 'organization', '+15550000005', false)
    ON CONFLICT (id) DO UPDATE SET
      full_name = EXCLUDED.full_name,
      user_type = EXCLUDED.user_type,
      phone = EXCLUDED.phone;
  `);

  for (const file of [
    '20261128000003_p0_admin_and_location_security.sql',
    '20261129000001_security_hardening_p1_p3.sql',
    '20261129000002_final_verification_hardening.sql',
    '20261129000003_account_deletion_and_remote_parity.sql',
  ]) {
    psql(fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8'), {
      user: 'supabase_admin',
    });
  }

  console.log('3. Running all 3 PostgreSQL permission & adversarial test suites...');
  for (const sqlTest of [
    'tests/sql/p0_postgres_permissions.test.sql',
    'tests/sql/p1_p3_postgres_permissions.test.sql',
    'tests/sql/final_adversarial_security.test.sql',
  ]) {
    psql(fs.readFileSync(path.join(root, sqlTest), 'utf8'), { user: 'supabase_admin' });
    console.log(`   PASS: ${sqlTest}`);
  }

  console.log('4. Starting PostgREST v12 & executing 10 adversarial HTTP attack cases...');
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
  const recv1Jwt = signJwt({ role: 'authenticated', aud: 'authenticated', sub: recv1Id, email: 'recv1@test.local' });
  const recv2Jwt = signJwt({ role: 'authenticated', aud: 'authenticated', sub: recv2Id, email: 'recv2@test.local' });
  const strangerJwt = signJwt({ role: 'authenticated', aud: 'authenticated', sub: strangerId, email: 'stranger@test.local' });
  const adminJwt = signJwt({ role: 'authenticated', aud: 'authenticated', sub: adminId, email: 'admin@test.local' });
  const serviceJwt = signJwt({ role: 'service_role', aud: 'authenticated' });

  // Promote admin via service_role only
  const promoteRes = await pgrst('/rpc/admin_set_profile_admin_status', {
    method: 'POST',
    token: serviceJwt,
    body: { p_target_user_id: adminId, p_is_admin: true },
  });
  assert.equal(promoteRes.ok, true);

  // Attack Case 1: Admin enumeration & phone scraping rejected for anon & authenticated
  for (const ep of [
    '/profiles?select=*',
    '/profiles?select=id,is_admin',
    '/profiles?is_admin=eq.true&select=id',
    '/profiles?select=id,phone',
  ]) {
    const anonTry = await pgrst(ep, { token: anonJwt });
    assert.equal(anonTry.ok, false, `anon must not access ${ep}`);
    const authTry = await pgrst(ep, { token: strangerJwt });
    assert.equal(authTry.ok, false, `authenticated must not access ${ep}`);
  }
  console.log('   PASS Attack Case 1: profiles admin enumeration & phone scraping blocked');

  // Attack Case 2: Safe public profile read + private own-profile RPC + profile upsert
  const pubProfile = await pgrst(
    `/profiles?id=eq.${donorId}&select=id,full_name,avatar_url,user_type,bio,created_at,updated_at`,
    { token: strangerJwt }
  );
  assert.equal(pubProfile.ok, true);
  assert.equal(pubProfile.json.length, 1);
  assert.equal('is_admin' in pubProfile.json[0], false);
  assert.equal('phone' in pubProfile.json[0], false);

  const ownPriv = await pgrst('/rpc/get_my_private_profile', {
    method: 'POST',
    token: adminJwt,
    body: {},
  });
  assert.equal(ownPriv.ok, true);
  assert.equal(ownPriv.json[0].id, adminId);
  assert.equal(ownPriv.json[0].is_admin, true);
  assert.equal(ownPriv.json[0].phone, '+15550000005');
  console.log('   PASS Attack Case 2: public profile columns & self private RPC behave cleanly');

  // Attack Case 3: Privilege escalation & non-admin moderation blocked
  const selfAdmin = await pgrst(`/profiles?id=eq.${strangerId}`, {
    method: 'PATCH',
    token: strangerJwt,
    body: { is_admin: true },
  });
  assert.equal(selfAdmin.ok, false);
  const authPromote = await pgrst('/rpc/admin_set_profile_admin_status', {
    method: 'POST',
    token: strangerJwt,
    body: { p_target_user_id: strangerId, p_is_admin: true },
  });
  assert.equal(authPromote.ok, false);
  console.log('   PASS Attack Case 3: admin privilege escalation blocked');

  // Create listing with quantity = 2 for location/claim/race/block/report tests
  const createRes = await pgrst('/rpc/create_food_listing', {
    method: 'POST',
    token: donorJwt,
    body: {
      p_title: 'Race & Block Test Meal',
      p_description: 'Healthy home-cooked lentil soup and rice.',
      p_food_type: 'vegan',
      p_total_quantity: 2,
      p_unit: 'portions',
      p_preparation_time: new Date(Date.now() - 1800000).toISOString(),
      p_safe_pickup_deadline: new Date(Date.now() + 7200000).toISOString(),
      p_storage_instructions: 'Keep refrigerated until reheating.',
      p_allergens: [],
      p_address_approx: 'Public Area',
      p_address_exact: 'Secret Door 99B',
      p_latitude: 17.441234,
      p_longitude: 78.391234,
      p_images: ['https://example.supabase.co/storage/v1/object/public/food-listing-images/m.jpg'],
    },
  });
  assert.equal(createRes.ok, true);
  const listingId = createRes.json.id;

  // Attack Case 4: Stranger cannot access private location, OTP, or counterpart phone
  const strangerPrivLoc = await pgrst(`/food_listing_private_locations?listing_id=eq.${listingId}`, {
    token: strangerJwt,
  });
  assert.equal(strangerPrivLoc.ok, true);
  assert.equal(strangerPrivLoc.json.length, 0);
  console.log('   PASS Attack Case 4: exact location hidden from unauthorized users');

  // Attack Case 8 (Race condition / over-claiming) + Claim lifecycle
  const req1 = await pgrst('/rpc/request_food_claim', {
    method: 'POST',
    token: recv1Jwt,
    body: { p_listing_id: listingId, p_quantity: 2 },
  });
  const req2 = await pgrst('/rpc/request_food_claim', {
    method: 'POST',
    token: recv2Jwt,
    body: { p_listing_id: listingId, p_quantity: 2 },
  });
  assert.equal(req1.ok, true);
  assert.equal(req2.ok, true);
  const claim1Id = req1.json;
  const claim2Id = req2.json;

  // Launch concurrent approvals -> strictly 1 may succeed!
  const [app1, app2] = await Promise.all([
    pgrst('/rpc/approve_food_claim', { method: 'POST', token: donorJwt, body: { p_claim_id: claim1Id } }),
    pgrst('/rpc/approve_food_claim', { method: 'POST', token: donorJwt, body: { p_claim_id: claim2Id } }),
  ]);
  const successCount = [app1, app2].filter((r) => r.ok).length;
  assert.equal(successCount, 1, `Concurrent approval over-claimed! Results: ${JSON.stringify([app1, app2])}`);
  const approvedClaimId = app1.ok ? claim1Id : claim2Id;
  const approvedRecvJwt = app1.ok ? recv1Jwt : recv2Jwt;
  const approvedRecvId = app1.ok ? recv1Id : recv2Id;
  console.log('   PASS Attack Case 5: concurrent claim approvals cannot over-claim inventory');

  // Verify counterpart phone works ONLY while unblocked & approved
  const donorPhoneCheck = await pgrst('/rpc/get_claim_counterpart_phone', {
    method: 'POST',
    token: approvedRecvJwt,
    body: { p_claim_id: approvedClaimId },
  });
  assert.equal(donorPhoneCheck.ok, true);
  assert.equal(donorPhoneCheck.json, '+15550000001');

  const strangerPhoneCheck = await pgrst('/rpc/get_claim_counterpart_phone', {
    method: 'POST',
    token: strangerJwt,
    body: { p_claim_id: approvedClaimId },
  });
  assert.equal(strangerPhoneCheck.json, null);

  // Attack Case 6: User blocks enforcement over HTTP
  const sendMsgOk = await pgrst('/messages', {
    method: 'POST',
    token: approvedRecvJwt,
    body: { claim_id: approvedClaimId, sender_id: approvedRecvId, content: 'Hello donor!' },
  });
  assert.equal(sendMsgOk.ok, true);

  const blockRes = await pgrst('/user_blocks', {
    method: 'POST',
    token: donorJwt,
    body: { blocker_id: donorId, blocked_id: approvedRecvId },
  });
  assert.equal(blockRes.ok, true);

  const blockedReadMsgs = await pgrst(`/messages?claim_id=eq.${approvedClaimId}`, { token: approvedRecvJwt });
  assert.equal(blockedReadMsgs.ok, true);
  assert.equal(blockedReadMsgs.json.length, 0);

  const blockedSendMsg = await pgrst('/messages', {
    method: 'POST',
    token: approvedRecvJwt,
    body: { claim_id: approvedClaimId, sender_id: approvedRecvId, content: 'Harass' },
  });
  assert.equal(blockedSendMsg.ok, false);

  const blockedPhoneCheck = await pgrst('/rpc/get_claim_counterpart_phone', {
    method: 'POST',
    token: approvedRecvJwt,
    body: { p_claim_id: approvedClaimId },
  });
  assert.equal(blockedPhoneCheck.json, null);
  console.log('   PASS Attack Case 6: active user block cuts off messages, chat insert & phone lookup');

  // Attack Case 7: Report evidence preservation & direct notification/claim mutation block
  const spoofNotif = await pgrst('/notifications', {
    method: 'POST',
    token: strangerJwt,
    body: { user_id: recv1Id, title: 'Spoof', body: 'Fake', type: 'claim_approved' },
  });
  assert.equal(spoofNotif.ok, false);

  const directClaim = await pgrst('/claims', {
    method: 'POST',
    token: strangerJwt,
    body: { listing_id: listingId, receiver_id: strangerId, requested_quantity: 1 },
  });
  assert.equal(directClaim.ok, false);

  const createListing2 = await pgrst('/rpc/create_food_listing', {
    method: 'POST',
    token: donorJwt,
    body: {
      p_title: 'Reported Evidence Dish',
      p_description: 'Fresh soup reported by safety reviewer.',
      p_food_type: 'vegetarian',
      p_total_quantity: 2,
      p_unit: 'portions',
      p_preparation_time: new Date(Date.now() - 1800000).toISOString(),
      p_safe_pickup_deadline: new Date(Date.now() + 7200000).toISOString(),
      p_storage_instructions: 'Refrigerate promptly.',
      p_allergens: [],
      p_address_approx: 'North Block',
      p_address_exact: 'Secret 12A',
      p_latitude: 17.449,
      p_longitude: 78.399,
      p_images: [],
    },
  });
  assert.equal(createListing2.ok, true);
  const listing2Id = createListing2.json.id;

  const repRes = await pgrst('/reports', {
    method: 'POST',
    token: strangerJwt,
    extraHeaders: { Prefer: 'return=representation' },
    body: { reporter_id: strangerId, reported_listing_id: listing2Id, reason: 'Suspicious expiration date' },
  });
  assert.equal(repRes.ok, true);

  // Donor attempting to delete listing with pending report cannot delete it
  await pgrst(`/food_listings?id=eq.${listing2Id}`, { method: 'DELETE', token: donorJwt });
  const stillThere = await pgrst(`/food_listings?id=eq.${listing2Id}&select=id`, { token: donorJwt });
  assert.equal(stillThere.json.length, 1);

  const delReport = await pgrst(`/reports?id=eq.${repRes.json[0].id}`, { method: 'DELETE', token: donorJwt });
  assert.equal(delReport.ok, false);
  console.log('   PASS Attack Case 7: notifications, claims & report evidence protected against tampering/deletion');

  // Attack Case 8: Malformed UUID & unauthenticated failures return clean 4xx (not 5xx)
  const badUuid = await pgrst('/food_listings?id=eq.not-a-valid-uuid', { token: anonJwt });
  assert.equal(badUuid.status >= 400 && badUuid.status < 500, true, `Expected 4xx for bad UUID, got ${badUuid.status}`);

  const anonOtp = await pgrst('/rpc/get_claim_handover_otp', {
    method: 'POST',
    token: anonJwt,
    body: { p_claim_id: approvedClaimId },
  });
  assert.equal(anonOtp.ok, false);

  // Pre-flight check & account deletion blocked when user holds approved claim (donor)
  const canDelDonor = await pgrst('/rpc/can_delete_my_account', {
    method: 'POST',
    token: donorJwt,
    body: {},
  });
  assert.equal(canDelDonor.ok, true);
  assert.equal(canDelDonor.json.allowed, false);

  const blockedDeleteDonor = await pgrst('/rpc/delete_my_account', {
    method: 'POST',
    token: donorJwt,
    body: {},
  });
  assert.equal(blockedDeleteDonor.ok, false);

  // Pre-flight check & account deletion succeed cleanly for user without approved claims
  const canDelStranger = await pgrst('/rpc/can_delete_my_account', {
    method: 'POST',
    token: strangerJwt,
    body: {},
  });
  assert.equal(canDelStranger.ok, true);
  assert.equal(canDelStranger.json.allowed, true);

  const unapprovedDeleteRecv = await pgrst('/rpc/delete_my_account', {
    method: 'POST',
    token: strangerJwt,
    body: {},
  });
  assert.equal(unapprovedDeleteRecv.ok, true);
  assert.equal(unapprovedDeleteRecv.json, true);
  console.log('   PASS Attack Cases 8-10: error handling, pre-flight & approved-claim deletion guard & self account deletion verified');

  console.log('ALL FINAL ADVERSARIAL POSTGRES & POSTGREST CHECKS PASSED.');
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
