import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getProtectedRedirectHref } from '../../src/features/auth/utils/authVerification.ts';
import { validateImageUploadInput } from '../../src/utils/uploadValidation.ts';
import { isSafeHttpsUrl, validateSafeHttpsUrlList } from '../../src/utils/urlValidation.ts';
import { toSafeErrorMessage } from '../../src/utils/safeError.ts';

const root = process.cwd();

test('F-02: Password-recovery-only sessions cannot access protected routes', () => {
  assert.equal(getProtectedRedirectHref(true, 'verified', true), '/(auth)/reset-password');
  assert.equal(getProtectedRedirectHref(false, 'unverified', true), '/(auth)/reset-password');
  assert.equal(getProtectedRedirectHref(true, 'verified', false), null);
  assert.equal(getProtectedRedirectHref(false, 'unverified', false), '/(auth)/verify-email');
  assert.equal(getProtectedRedirectHref(false, 'unauthenticated', false), '/(auth)/login');

  const useAuthSrc = fs.readFileSync(path.join(root, 'src/features/auth/hooks/useAuth.ts'), 'utf8');
  assert.match(useAuthSrc, /isLoggedIn = Boolean\(session\?\.user && isEmailVerified && !pendingRecovery\)/);

  for (const routeFile of [
    'app/(tabs)/_layout.tsx',
    'app/listing/[id].tsx',
    'app/claim/[id].tsx',
    'app/chat/[id].tsx',
    'app/moderation/admin.tsx',
    'app/moderation/report.tsx',
  ]) {
    const src = fs.readFileSync(path.join(root, routeFile), 'utf8');
    assert.match(src, /pendingRecovery/, `${routeFile} must pass pendingRecovery to guard`);
  }
});

test('F-03: Demo credentials and quick-login helpers removed from login screen', () => {
  const loginSrc = fs.readFileSync(path.join(root, 'app/(auth)/login.tsx'), 'utf8');
  assert.equal(loginSrc.includes('FoodShare123!'), false);
  assert.equal(loginSrc.includes('fillQuickAccount'), false);
  assert.equal(loginSrc.includes('Quick Test Credentials'), false);
  assert.equal(loginSrc.includes('donor@foodshare.local'), false);
});

test('F-04: Account enumeration prevented on signup and forgot-password', () => {
  const authRedirectSrc = fs.readFileSync(
    path.join(root, 'src/features/auth/utils/authRedirect.ts'),
    'utf8'
  );
  assert.equal(authRedirectSrc.includes('An account with this email already exists.'), false);

  const registerSrc = fs.readFileSync(path.join(root, 'app/(auth)/register.tsx'), 'utf8');
  assert.equal(registerSrc.includes('Account Already Exists'), false);

  const forgotSrc = fs.readFileSync(path.join(root, 'app/(auth)/forgot-password.tsx'), 'utf8');
  assert.match(forgotSrc, /If an account is associated with/i);
});

test('F-08: Handover UI removes unverified donor bypass, allows OTP entry, and polls active claim status', () => {
  const claimScreenSrc = fs.readFileSync(path.join(root, 'app/claim/[id].tsx'), 'utf8');
  assert.equal(claimScreenSrc.includes('Confirm Handover Directly'), false);
  assert.equal(claimScreenSrc.includes('editable={Boolean(claim.receiver_confirmed_at)}'), false);
  assert.match(claimScreenSrc, /receiver_confirmed_at/);
  assert.match(claimScreenSrc, /Confirm Pickup/);

  const useClaimsSrc = fs.readFileSync(path.join(root, 'src/features/claims/hooks/useClaims.ts'), 'utf8');
  assert.match(useClaimsSrc, /PUBLIC_CLAIM_COLUMNS/);
  assert.match(useClaimsSrc, /get_claim_handover_otp/);
  assert.match(useClaimsSrc, /refetchInterval/);
});

test('F-10 & F-13: Image upload & HTTPS URL validation reject SVG, non-HTTPS, traversal, and oversized files', () => {
  const validUserId = '11111111-1111-4111-8111-111111111111';

  const ok = validateImageUploadInput({
    userId: validUserId,
    mimeType: 'image/jpeg',
    sizeBytes: 1024 * 500,
    uri: 'file:///photo.jpg',
  });
  assert.equal(ok.ext, 'jpg');
  assert.equal(ok.contentType, 'image/jpeg');

  assert.throws(
    () =>
      validateImageUploadInput({
        userId: validUserId,
        mimeType: 'image/svg+xml',
        sizeBytes: 500,
      }),
    /JPEG, PNG, and WebP/i
  );

  assert.throws(
    () =>
      validateImageUploadInput({
        userId: validUserId,
        mimeType: 'image/png',
        sizeBytes: 6 * 1024 * 1024,
      }),
    /5 MB/i
  );

  assert.throws(
    () =>
      validateImageUploadInput({
        userId: '../other-user',
        mimeType: 'image/png',
        sizeBytes: 500,
      }),
    /Invalid user identifier/i
  );

  assert.equal(isSafeHttpsUrl('https://example.supabase.co/storage/v1/object/public/a/b.jpg'), true);
  assert.equal(isSafeHttpsUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpsUrl('http://insecure.example.com/a.jpg'), false);
  assert.equal(isSafeHttpsUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(validateSafeHttpsUrlList(['https://cdn.example.com/a.png']), true);
  assert.equal(validateSafeHttpsUrlList(['https://cdn.example.com/a.png', 'javascript:x']), false);
});

test('F-15: Web security headers configuration includes CSP, X-Frame-Options, and nosniff', () => {
  const vercelRaw = fs.readFileSync(path.join(root, 'vercel.json'), 'utf8');
  const vercelCfg = JSON.parse(vercelRaw);
  const headers = vercelCfg.headers[0].headers;
  const headerMap = Object.fromEntries(headers.map((h) => [h.key, h.value]));

  assert.equal(headerMap['X-Content-Type-Options'], 'nosniff');
  assert.equal(headerMap['X-Frame-Options'], 'DENY');
  assert.match(headerMap['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.match(headerMap['Content-Security-Policy'], /object-src 'none'/);
  assert.match(headerMap['Content-Security-Policy'], /tile\.openstreetmap\.fr/);

  const netlifyHeaders = fs.readFileSync(path.join(root, 'public/_headers'), 'utf8');
  assert.match(netlifyHeaders, /X-Frame-Options: DENY/);
});

test('F-16: Sensitive PII logs removed and database internals redacted in safeError', () => {
  const useAuthSrc = fs.readFileSync(path.join(root, 'src/features/auth/hooks/useAuth.ts'), 'utf8');
  const authStoreSrc = fs.readFileSync(path.join(root, 'src/stores/authStore.ts'), 'utf8');
  assert.equal(useAuthSrc.includes('email: data.user?.email'), false);
  assert.equal(authStoreSrc.includes('email: userData?.user?.email'), false);

  assert.equal(
    toSafeErrorMessage(new Error('duplicate key value violates unique constraint "claims_pkey"'), 'Fallback'),
    'Fallback'
  );
  assert.equal(
    toSafeErrorMessage(new Error('column "handover_otp" of relation "claims" does not exist'), 'Fallback'),
    'Fallback'
  );
  assert.equal(
    toSafeErrorMessage(new Error('Rate limit exceeded for send_message. Please wait before trying again.'), 'Fallback'),
    'Rate limit exceeded for send_message. Please wait before trying again.'
  );
});

test('Phase 1: supabase/config.toml keeps local Data API enabled', () => {
  const configToml = fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');
  assert.match(configToml, /\[api\]\s+enabled = true/);
});
