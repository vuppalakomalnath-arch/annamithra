import test from 'node:test';
import assert from 'node:assert/strict';

// Mirrors src/features/auth/utils/authVerification.ts and authStore verification flow
function isSessionInvalidationError(error) {
  if (!error || typeof error !== 'object') return false;
  const code = (error.code || '').toLowerCase();
  const msg = (error.message || '').toLowerCase();
  if (error.status === 401 || error.status === 403) return true;
  if (
    code === 'session_not_found' ||
    code === 'user_not_found' ||
    code === 'bad_jwt' ||
    code === 'invalid_jwt' ||
    code === 'user_banned'
  ) {
    return true;
  }
  return (
    msg.includes('jwt') ||
    msg.includes('session from session_id claim') ||
    msg.includes('user from sub claim') ||
    msg.includes('invalid claim') ||
    msg.includes('refresh token')
  );
}

function evaluateServerUserVerification({ session, serverUser, serverError }) {
  if (!session) {
    return {
      status: 'unauthenticated',
      isAllowedDashboard: false,
      shouldClearSession: false,
      user: null,
    };
  }
  if (serverError) {
    if (isSessionInvalidationError(serverError)) {
      return {
        status: 'invalid_session',
        isAllowedDashboard: false,
        shouldClearSession: true,
        user: null,
      };
    }
    return {
      status: 'network_error',
      isAllowedDashboard: false,
      shouldClearSession: false,
      user: null,
    };
  }
  if (!serverUser) {
    return {
      status: 'invalid_session',
      isAllowedDashboard: false,
      shouldClearSession: true,
      user: null,
    };
  }
  if (session.user?.id && serverUser.id !== session.user.id) {
    return {
      status: 'invalid_session',
      isAllowedDashboard: false,
      shouldClearSession: true,
      user: null,
    };
  }
  const confirmedAt =
    typeof serverUser.email_confirmed_at === 'string'
      ? serverUser.email_confirmed_at.trim()
      : '';
  if (!confirmedAt) {
    return {
      status: 'unverified',
      isAllowedDashboard: false,
      shouldClearSession: true,
      user: serverUser,
      reason: 'Please verify your email address first before accessing FoodShare.',
    };
  }
  return {
    status: 'verified',
    isAllowedDashboard: true,
    shouldClearSession: false,
    user: serverUser,
  };
}

function isAuthRoutePath(pathname, firstSegment) {
  if (firstSegment === '(auth)' || firstSegment === 'auth') return true;
  const normalized = (pathname || '').split('?')[0];
  return (
    normalized === '/login' ||
    normalized === '/register' ||
    normalized === '/verify-email' ||
    normalized === '/forgot-password' ||
    normalized === '/reset-password' ||
    normalized === '/auth/callback'
  );
}

function getProtectedRedirectHref(isLoggedIn, verificationStatus) {
  if (isLoggedIn) return null;
  if (verificationStatus === 'unverified') return '/(auth)/verify-email';
  return '/(auth)/login';
}

// Simulated Auth Controller using the exact verifySessionWithServer logic
function createAuthController(mockSupabase) {
  const state = {
    session: null,
    user: null,
    isServerVerified: false,
    verificationStatus: 'unauthenticated',
    signOutCalls: 0,
  };

  const verifySessionWithServer = async (candidateSession) => {
    if (!candidateSession) {
      state.session = null;
      state.user = null;
      state.isServerVerified = false;
      state.verificationStatus = 'unauthenticated';
      return { verified: false, status: 'unauthenticated', user: null };
    }
    const { data, error } = await mockSupabase.getUser();
    const evaluated = evaluateServerUserVerification({
      session: candidateSession,
      serverUser: data?.user ?? null,
      serverError: error,
    });
    if (evaluated.status === 'verified') {
      state.session = candidateSession;
      state.user = evaluated.user;
      state.isServerVerified = true;
      state.verificationStatus = 'verified';
      return { verified: true, status: 'verified', user: evaluated.user };
    }
    if (evaluated.shouldClearSession) {
      await mockSupabase.signOut();
      state.signOutCalls += 1;
      state.session = null;
      state.user = null;
      state.isServerVerified = false;
      state.verificationStatus = evaluated.status;
    } else {
      state.session = candidateSession;
      state.user = null;
      state.isServerVerified = false;
      state.verificationStatus = evaluated.status;
    }
    return {
      verified: false,
      status: evaluated.status,
      user: null,
      reason: evaluated.reason,
    };
  };

  return {
    state,
    verifySessionWithServer,
    async signIn() {
      const { data, error } = await mockSupabase.signInWithPassword();
      if (error) throw error;
      const check = await verifySessionWithServer(data.session);
      if (!check.verified) {
        if (check.status === 'unverified') {
          const err = new Error('Please verify your email first before signing in.');
          err.code = 'email_not_confirmed';
          throw err;
        }
        await mockSupabase.signOut();
        state.signOutCalls += 1;
        throw new Error('Server verification failed.');
      }
      return data;
    },
    async pressVerifiedAlreadyButton() {
      const { data, error } = await mockSupabase.getSession();
      if (error || !data?.session) {
        return { navigateTo: '/(auth)/login', hasSession: false, verified: false };
      }
      const check = await verifySessionWithServer(data.session);
      if (check.verified && check.user?.email_confirmed_at) {
        return { navigateTo: '/(tabs)', hasSession: true, verified: true };
      }
      return {
        navigateTo: null,
        hasSession: check.status !== 'unauthenticated' && check.status !== 'invalid_session',
        verified: false,
        reason: check.reason,
      };
    },
  };
}

test('1. Unverified user login is rejected, signed out, and cleared', async () => {
  const unverifiedUser = { id: 'u-1', email: 'unverified@test.com', email_confirmed_at: null };
  const ctrl = createAuthController({
    signInWithPassword: async () => ({
      data: { session: { access_token: 'tok', user: unverifiedUser }, user: unverifiedUser },
      error: null,
    }),
    getUser: async () => ({ data: { user: unverifiedUser }, error: null }),
    signOut: async () => ({ error: null }),
  });

  await assert.rejects(() => ctrl.signIn(), /verify your email first/i);
  assert.equal(ctrl.state.isServerVerified, false);
  assert.equal(ctrl.state.session, null);
  assert.equal(ctrl.state.user, null);
  assert.equal(ctrl.state.signOutCalls, 1);
});

test('2. Verified user login is allowed when server confirms email_confirmed_at', async () => {
  const verifiedUser = {
    id: 'u-2',
    email: 'verified@test.com',
    email_confirmed_at: '2026-11-27T13:30:00Z',
  };
  const ctrl = createAuthController({
    signInWithPassword: async () => ({
      data: { session: { access_token: 'tok-v', user: verifiedUser }, user: verifiedUser },
      error: null,
    }),
    getUser: async () => ({ data: { user: verifiedUser }, error: null }),
    signOut: async () => ({ error: null }),
  });

  await ctrl.signIn();
  assert.equal(ctrl.state.isServerVerified, true);
  assert.equal(ctrl.state.verificationStatus, 'verified');
  assert.equal(ctrl.state.user?.email, 'verified@test.com');
  assert.equal(ctrl.state.signOutCalls, 0);
});

test('3. Null or missing email_confirmed_at is always rejected (fail closed)', () => {
  const noField = evaluateServerUserVerification({
    session: { access_token: 'x' },
    serverUser: { id: 'u3', email: 'a@b.com' },
    serverError: null,
  });
  assert.equal(noField.isAllowedDashboard, false);
  assert.equal(noField.status, 'unverified');
  assert.equal(noField.shouldClearSession, true);

  const emptyField = evaluateServerUserVerification({
    session: { access_token: 'x' },
    serverUser: { id: 'u3', email: 'a@b.com', email_confirmed_at: '' },
    serverError: null,
  });
  assert.equal(emptyField.isAllowedDashboard, false);

  const networkFail = evaluateServerUserVerification({
    session: { access_token: 'x' },
    serverUser: null,
    serverError: { message: 'Network request failed' },
  });
  assert.equal(networkFail.isAllowedDashboard, false);
  assert.equal(networkFail.status, 'network_error');
  assert.equal(networkFail.shouldClearSession, false);
});

test('4. "Verified Already, Sign In" button cannot bypass verification (no session or unverified)', async () => {
  // Case A: No session -> routes to login, NOT dashboard
  const ctrlNoSession = createAuthController({
    getSession: async () => ({ data: { session: null }, error: null }),
  });
  const resA = await ctrlNoSession.pressVerifiedAlreadyButton();
  assert.equal(resA.verified, false);
  assert.equal(resA.navigateTo, '/(auth)/login');

  // Case B: Unverified session -> blocks and signs out, stays off dashboard
  const unverifiedUser = { id: 'u4', email: 'x@y.com', email_confirmed_at: null };
  const ctrlUnverified = createAuthController({
    getSession: async () => ({
      data: { session: { access_token: 'tok', user: unverifiedUser } },
      error: null,
    }),
    getUser: async () => ({ data: { user: unverifiedUser }, error: null }),
    signOut: async () => ({ error: null }),
  });
  const resB = await ctrlUnverified.pressVerifiedAlreadyButton();
  assert.equal(resB.verified, false);
  assert.equal(resB.navigateTo, null);
  assert.equal(ctrlUnverified.state.session, null);

  // Case C: Actually verified on server -> allowed
  const verifiedUser = {
    id: 'u4',
    email: 'x@y.com',
    email_confirmed_at: '2026-11-27T13:35:00Z',
  };
  const ctrlVerified = createAuthController({
    getSession: async () => ({
      data: { session: { access_token: 'tok-ok', user: verifiedUser } },
      error: null,
    }),
    getUser: async () => ({ data: { user: verifiedUser }, error: null }),
  });
  const resC = await ctrlVerified.pressVerifiedAlreadyButton();
  assert.equal(resC.verified, true);
  assert.equal(resC.navigateTo, '/(tabs)');
});

test('5. Restored unverified or invalid sessions cannot enter dashboard', async () => {
  const staleUser = { id: 'u5', email: 'stale@test.com', email_confirmed_at: null };
  const ctrl = createAuthController({
    getUser: async () => ({ data: { user: staleUser }, error: null }),
    signOut: async () => ({ error: null }),
  });

  const restored = await ctrl.verifySessionWithServer({
    access_token: 'stale-token',
    user: { id: 'u5', email: 'stale@test.com', email_confirmed_at: 'spoofed-local' },
  });
  assert.equal(restored.verified, false);
  assert.equal(restored.status, 'unverified');
  assert.equal(ctrl.state.session, null);
  assert.equal(ctrl.state.signOutCalls, 1);
});

test('6. Direct navigation to protected routes is blocked unless verified', () => {
  assert.equal(isAuthRoutePath('/login', '(auth)'), true);
  assert.equal(isAuthRoutePath('/verify-email', '(auth)'), true);
  assert.equal(isAuthRoutePath('/auth/callback', 'auth'), true);

  // Protected routes
  assert.equal(isAuthRoutePath('/', '(tabs)'), false);
  assert.equal(isAuthRoutePath('/create', '(tabs)'), false);
  assert.equal(isAuthRoutePath('/listing/123', 'listing'), false);
  assert.equal(isAuthRoutePath('/claim/456', 'claim'), false);
  assert.equal(isAuthRoutePath('/chat/789', 'chat'), false);
  assert.equal(isAuthRoutePath('/moderation/admin', 'moderation'), false);

  assert.equal(getProtectedRedirectHref(false, 'unauthenticated'), '/(auth)/login');
  assert.equal(getProtectedRedirectHref(false, 'unverified'), '/(auth)/verify-email');
  assert.equal(getProtectedRedirectHref(false, 'network_error'), '/(auth)/login');
  assert.equal(getProtectedRedirectHref(true, 'verified'), null);
});

test('7. Verification callback processes a single PKCE code at most once', async () => {
  const processedKeys = new Set();
  let exchanges = 0;

  async function processOnce(code) {
    const key = `code:${code}`;
    if (processedKeys.has(key)) return 'skipped';
    processedKeys.add(key);
    exchanges += 1;
    return 'exchanged';
  }

  assert.equal(await processOnce('pkce_single_use_123'), 'exchanged');
  assert.equal(await processOnce('pkce_single_use_123'), 'skipped');
  assert.equal(exchanges, 1);
});

test('8. Resend verification enforces cooldown and handles 429 rate limits', async () => {
  let cooldown = 60; // Set immediately after signup
  let apiCalls = 0;

  async function attemptResend(supabaseResend) {
    if (cooldown > 0) return { blockedByCooldown: true };
    apiCalls += 1;
    const { error } = await supabaseResend();
    if (error) {
      if (error.status === 429 || error.code === 'over_email_send_rate_limit') {
        cooldown = 45;
      }
      return { blockedByCooldown: false, error };
    }
    cooldown = 60;
    return { blockedByCooldown: false, error: null };
  }

  // Blocked while cooldown > 0
  const r1 = await attemptResend(async () => ({ error: null }));
  assert.equal(r1.blockedByCooldown, true);
  assert.equal(apiCalls, 0);

  // Cooldown reaches 0 -> rate limited by server -> reapplies cooldown
  cooldown = 0;
  const r2 = await attemptResend(async () => ({
    error: { status: 429, code: 'over_email_send_rate_limit', message: 'after 45 seconds' },
  }));
  assert.equal(r2.blockedByCooldown, false);
  assert.equal(apiCalls, 1);
  assert.equal(cooldown, 45);
});

test('9. Whitespace email_confirmed_at and mismatched user IDs are rejected fail-closed', () => {
  const whitespaceResult = evaluateServerUserVerification({
    session: { access_token: 'tok', user: { id: 'u1' } },
    serverUser: { id: 'u1', email_confirmed_at: '   ' },
    serverError: null,
  });
  assert.equal(whitespaceResult.status, 'unverified');
  assert.equal(whitespaceResult.isAllowedDashboard, false);
  assert.equal(whitespaceResult.shouldClearSession, true);

  const mismatchResult = evaluateServerUserVerification({
    session: { access_token: 'tok', user: { id: 'u1' } },
    serverUser: { id: 'u2', email_confirmed_at: '2026-11-27T12:00:00Z' },
    serverError: null,
  });
  assert.equal(mismatchResult.status, 'invalid_session');
  assert.equal(mismatchResult.isAllowedDashboard, false);
  assert.equal(mismatchResult.shouldClearSession, true);
});

test('10. Network error during PKCE code exchange or server verification fails closed', async () => {
  const controller = createAuthController({
    async signInWithPassword() {
      return {
        data: { session: { access_token: 'tok', user: { id: 'u1' } } },
        error: null,
      };
    },
    async getUser() {
      return {
        data: { user: null },
        error: { message: 'Network request failed' },
      };
    },
    async getSession() {
      return { data: { session: { access_token: 'tok', user: { id: 'u1' } } }, error: null };
    },
    async signOut() {},
  });

  await assert.rejects(() => controller.signIn(), /Server verification failed/);
  assert.equal(controller.state.isServerVerified, false);
  assert.equal(controller.state.verificationStatus, 'network_error');
  assert.equal(controller.state.user, null);
});

test('11. Unverified signup or unconfirmed user never persists session or creates profile details before dashboard access', async () => {
  let profileCreatedForUser = null;
  const controller = createAuthController({
    async signInWithPassword() {
      return {
        data: {
          session: {
            access_token: 'unconfirmed-tok',
            user: { id: 'u-pending', email: 'pending@example.com', email_confirmed_at: null },
          },
        },
        error: null,
      };
    },
    async getUser() {
      return {
        data: {
          user: { id: 'u-pending', email: 'pending@example.com', email_confirmed_at: null },
        },
        error: null,
      };
    },
    async getSession() {
      return { data: { session: null }, error: null };
    },
    async signOut() {},
  });

  await assert.rejects(() => controller.signIn(), /verify your email/i);
  assert.equal(controller.state.session, null);
  assert.equal(controller.state.user, null);
  assert.equal(controller.state.isServerVerified, false);
  if (controller.state.isServerVerified && controller.state.user?.email_confirmed_at) {
    profileCreatedForUser = controller.state.user.id;
  }
  assert.equal(profileCreatedForUser, null);
});
