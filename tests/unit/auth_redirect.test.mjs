import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

// Mirror pure parsing and error formatting logic for Node unit testing
function parseAuthCallbackParams(url) {
  if (!url) return {};
  const params = {};

  const extractPairs = (segment) => {
    if (!segment) return;
    const search = new URLSearchParams(segment);
    search.forEach((value, key) => {
      if (value && !params[key]) {
        params[key] = value;
      }
    });
  };

  const hashIndex = url.indexOf("#");
  const withoutHash = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const hashPart = hashIndex >= 0 ? url.slice(hashIndex + 1) : "";

  const queryIndex = withoutHash.indexOf("?");
  const queryPart = queryIndex >= 0 ? withoutHash.slice(queryIndex + 1) : "";

  extractPairs(queryPart);
  extractPairs(hashPart);

  return {
    code: params.code,
    tokenHash: params.token_hash,
    type: params.type,
    accessToken: params.access_token,
    refreshToken: params.refresh_token,
    error: params.error,
    errorCode: params.error_code,
    errorDescription: params.error_description,
  };
}

function hasAuthCallbackPayload(parsed) {
  return Boolean(
    parsed.code ||
    parsed.tokenHash ||
    (parsed.accessToken && parsed.refreshToken) ||
    parsed.error ||
    parsed.errorCode ||
    parsed.errorDescription,
  );
}

function getAuthCallbackDedupKey(parsed) {
  if (parsed.code) return `code:${parsed.code}`;
  if (parsed.tokenHash)
    return `token_hash:${parsed.tokenHash}:${parsed.type || ""}`;
  if (parsed.accessToken) return `access_token:${parsed.accessToken}`;
  if (parsed.errorCode || parsed.error || parsed.errorDescription) {
    return `error:${parsed.errorCode || parsed.error || parsed.errorDescription}`;
  }
  return null;
}

function validateRedirectUrl(url) {
  const trimmed = (url || "").trim();
  if (!trimmed) return { valid: false };
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/\//i.test(trimmed)) return { valid: false };
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/]+/.test(trimmed)) return { valid: false };
  return { valid: true };
}

function isRateLimitError(error) {
  if (!error || typeof error !== "object") return false;
  const code = (error.code || "").toLowerCase();
  const msg = (error.message || "").toLowerCase();
  return (
    code === "over_email_send_rate_limit" ||
    error.status === 429 ||
    msg.includes("rate limit") ||
    msg.includes("security purposes")
  );
}

function extractRateLimitCooldownSeconds(error, fallbackSeconds = 60) {
  if (!error || typeof error !== "object") return fallbackSeconds;
  const msg = (error.message || "").toLowerCase();
  const match = msg.match(/after\s+(\d+)\s+seconds?/i);
  if (match && match[1]) {
    const parsed = parseInt(match[1], 10);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  return fallbackSeconds;
}

function isUnconfirmedEmailError(error) {
  if (!error || typeof error !== "object") return false;
  const msg = (error.message || "").toLowerCase();
  return (
    error.code === "email_not_confirmed" || msg.includes("email not confirmed")
  );
}

function formatAuthErrorMessage(error) {
  if (!error) return "An unexpected authentication error occurred.";
  const err = typeof error === "string" ? { message: error } : error;
  const code = (err.code || "").toLowerCase();
  const msg = (err.message || "").toLowerCase();

  if (code === "email_not_confirmed" || msg.includes("email not confirmed")) {
    return "Your email address is not verified yet. Please open the verification link sent to your inbox or request a new one.";
  }
  if (
    code === "over_email_send_rate_limit" ||
    err.status === 429 ||
    msg.includes("rate limit")
  ) {
    return "Too many email requests were made in a short time. Please wait 60 seconds before requesting another email.";
  }
  if (code === "otp_expired" || msg.includes("expired")) {
    return "This email link has expired. Please request a new verification or password reset email.";
  }
  if (
    code === "same_password" ||
    msg.includes("different from the old password")
  ) {
    return "Your new password must be different from your current password.";
  }
  if (msg.includes("smtp") || msg.includes("error sending")) {
    return `${err.message || "Email delivery failed"} (Mail server SMTP connection error). Please check Supabase Auth SMTP settings (e.g. Port 587 for smtp.gmail.com) and try again.`;
  }
  return err.message || "Authentication failed. Please try again.";
}

const resetPasswordSchema = z
  .object({
    password: z.string().min(6),
    confirmPassword: z.string().min(6),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

test("Auth Callback Parser: extracts PKCE authorization code from Expo Go and custom scheme URLs", () => {
  const expoGoUrl =
    "exp://192.168.29.68:8081/--/auth/callback?code=abc123-pkce-code";
  const parsedExpo = parseAuthCallbackParams(expoGoUrl);
  assert.equal(parsedExpo.code, "abc123-pkce-code");
  assert.equal(hasAuthCallbackPayload(parsedExpo), true);

  const customSchemeUrl = "foodshare://auth/callback?code=xyz789-pkce-code";
  const parsedCustom = parseAuthCallbackParams(customSchemeUrl);
  assert.equal(parsedCustom.code, "xyz789-pkce-code");
  assert.equal(hasAuthCallbackPayload(parsedCustom), true);
});

test("Auth Callback Parser: extracts token_hash OTP and implicit hash tokens", () => {
  const otpUrl = "foodshare://auth/callback?token_hash=hash_999&type=signup";
  const parsedOtp = parseAuthCallbackParams(otpUrl);
  assert.equal(parsedOtp.tokenHash, "hash_999");
  assert.equal(parsedOtp.type, "signup");
  assert.equal(hasAuthCallbackPayload(parsedOtp), true);

  const implicitRecoveryUrl =
    "exp://192.168.29.68:8081/--/auth/callback#access_token=jwt_access&refresh_token=jwt_refresh&type=recovery";
  const parsedImplicit = parseAuthCallbackParams(implicitRecoveryUrl);
  assert.equal(parsedImplicit.accessToken, "jwt_access");
  assert.equal(parsedImplicit.refreshToken, "jwt_refresh");
  assert.equal(parsedImplicit.type, "recovery");
  assert.equal(hasAuthCallbackPayload(parsedImplicit), true);
});

test("Auth Callback Parser: extracts expired and invalid link errors from query or hash", () => {
  const expiredUrl =
    "foodshare://auth/callback#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired";
  const parsedErr = parseAuthCallbackParams(expiredUrl);
  assert.equal(parsedErr.error, "access_denied");
  assert.equal(parsedErr.errorCode, "otp_expired");
  assert.equal(hasAuthCallbackPayload(parsedErr), true);
  assert.match(
    formatAuthErrorMessage({
      code: parsedErr.errorCode,
      message: parsedErr.errorDescription,
    }),
    /expired/i,
  );
});

test("Auth Verification Gate: blocks unverified user sessions and formats errors cleanly", () => {
  const unverifiedSession = {
    user: { id: "u1", email: "a@b.com", email_confirmed_at: null },
  };
  const verifiedSession = {
    user: {
      id: "u1",
      email: "a@b.com",
      email_confirmed_at: "2026-11-27T10:00:00Z",
    },
  };

  const isLoggedIn = (session) =>
    Boolean(session?.user && session?.user?.email_confirmed_at);
  assert.equal(isLoggedIn(null), false);
  assert.equal(isLoggedIn(unverifiedSession), false);
  assert.equal(isLoggedIn(verifiedSession), true);

  assert.equal(
    isUnconfirmedEmailError({ message: "Email not confirmed" }),
    true,
  );
  assert.equal(isUnconfirmedEmailError({ code: "email_not_confirmed" }), true);
  assert.equal(
    isUnconfirmedEmailError({ message: "Invalid login credentials" }),
    false,
  );

  assert.match(
    formatAuthErrorMessage({ status: 429, message: "rate limit" }),
    /60 seconds/,
  );
  assert.match(formatAuthErrorMessage({ code: "same_password" }), /different/);
  assert.match(
    formatAuthErrorMessage({
      status: 500,
      message: "Error sending recovery email",
    }),
    /SMTP/i,
  );
});

test("Reset Password Schema: validates matching 6+ char passwords", () => {
  assert.equal(
    resetPasswordSchema.safeParse({
      password: "NewPass123!",
      confirmPassword: "NewPass123!",
    }).success,
    true,
  );
  assert.equal(
    resetPasswordSchema.safeParse({
      password: "NewPass123!",
      confirmPassword: "Different!",
    }).success,
    false,
  );
  assert.equal(
    resetPasswordSchema.safeParse({ password: "123", confirmPassword: "123" })
      .success,
    false,
  );
});

test("Auth Callback Deduplication: produces identical key across Expo Go and custom scheme URLs for same code", () => {
  const fromExpo = parseAuthCallbackParams(
    "exp://192.168.29.68:8081/--/auth/callback?code=same-pkce-code",
  );
  const fromReconstructed = parseAuthCallbackParams(
    "foodshare://auth/callback?code=same-pkce-code",
  );
  assert.equal(getAuthCallbackDedupKey(fromExpo), "code:same-pkce-code");
  assert.equal(
    getAuthCallbackDedupKey(fromExpo),
    getAuthCallbackDedupKey(fromReconstructed),
  );
});

test("Redirect URL Validator: accepts valid Expo Go / scheme URLs and rejects empty-host URLs", () => {
  assert.equal(
    validateRedirectUrl("exp://192.168.29.68:8081/--/auth/callback").valid,
    true,
  );
  assert.equal(validateRedirectUrl("foodshare://auth/callback").valid, true);
  assert.equal(
    validateRedirectUrl("http://localhost:8081/auth/callback").valid,
    true,
  );
  assert.equal(validateRedirectUrl("").valid, false);
  assert.equal(validateRedirectUrl("exp:///auth/callback").valid, false);
});

test("Rate Limit Helper: detects 429/over_email_send_rate_limit and extracts seconds", () => {
  const err429 = {
    status: 429,
    code: "over_email_send_rate_limit",
    message:
      "For security purposes, you can only request this after 45 seconds.",
  };
  assert.equal(isRateLimitError(err429), true);
  assert.equal(extractRateLimitCooldownSeconds(err429), 45);
  assert.equal(
    extractRateLimitCooldownSeconds({
      status: 429,
      message: "Too many requests",
    }),
    60,
  );
});

test("Expo Go Redirect URL Builder: dynamically builds exp:// callback URL for any port or tunnel host", () => {
  const buildExpoGoRedirectUrl = (linkingUri, hostUri) => {
    if (linkingUri && /^exps?:\/\//i.test(linkingUri)) {
      const base = linkingUri.replace(/\/+$/, "");
      const prefix = base.includes("/--") ? base.split("/--")[0] : base;
      return `${prefix}/--/auth/callback`;
    }
    if (hostUri) {
      const cleanHost = hostUri.replace(/^exps?:\/\//i, "").replace(/\/+$/, "");
      return `exp://${cleanHost}/--/auth/callback`;
    }
    return null;
  };

  assert.equal(
    buildExpoGoRedirectUrl(
      "exp://example-tunnel-8081.exp.direct/--/",
      "example-tunnel-8081.exp.direct",
    ),
    "exp://example-tunnel-8081.exp.direct/--/auth/callback",
  );
  assert.equal(
    buildExpoGoRedirectUrl(
      "exp://192.168.1.20:8081/--/verify-email",
      "192.168.1.20:8081",
    ),
    "exp://192.168.1.20:8081/--/auth/callback",
  );
  assert.equal(
    buildExpoGoRedirectUrl(null, "example-tunnel-8081.exp.direct"),
    "exp://example-tunnel-8081.exp.direct/--/auth/callback",
  );
  assert.equal(buildExpoGoRedirectUrl("foodshare://", null), null);
});

test("LAN IP Detector & Gmail Wrapper Check: flags private LAN IPs while accepting tunnel/localhost and parses Supabase redirect_to inside Gmail wrapper", () => {
  const isLanIpRedirectUrl = (url) => {
    const trimmed = (url || "").trim();
    const match = trimmed.match(/^exps?:\/\/([^/:?#]+)(?::\d+)?/i);
    if (!match || !match[1]) return false;
    const host = match[1];
    return (
      /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) ||
      /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(host)
    );
  };

  assert.equal(isLanIpRedirectUrl("exp://192.168.29.68:8081/--/auth/callback"), true);
  assert.equal(isLanIpRedirectUrl("exp://10.0.0.12:8081/--/auth/callback"), true);
  assert.equal(isLanIpRedirectUrl("exp://172.16.4.2:8081/--/auth/callback"), true);
  assert.equal(isLanIpRedirectUrl("exp://example-tunnel-8081.exp.direct/--/auth/callback"), false);
  assert.equal(isLanIpRedirectUrl("exp://localhost:8081/--/auth/callback"), false);
  assert.equal(isLanIpRedirectUrl("foodshare://auth/callback"), false);

  const gmailWrappedUrl =
    "https://www.google.com/url?q=" +
    encodeURIComponent(
      "https://exxkobaplttxxjoommoo.supabase.co/auth/v1/verify?token=pkce_abc&type=signup&redirect_to=exp://example-tunnel-8081.exp.direct/--/auth/callback",
    ) +
    "&source=gmail";
  const wrapper = new URL(gmailWrappedUrl);
  const innerSupabaseUrl = new URL(wrapper.searchParams.get("q"));
  assert.equal(
    innerSupabaseUrl.origin + innerSupabaseUrl.pathname,
    "https://exxkobaplttxxjoommoo.supabase.co/auth/v1/verify",
  );
  assert.equal(
    innerSupabaseUrl.searchParams.get("redirect_to"),
    "exp://example-tunnel-8081.exp.direct/--/auth/callback",
  );
});

// Mirror resolveAuthRedirect from src/features/auth/utils/authRedirect.ts for cross-env validation
function resolveAuthRedirect(ctx) {
  const normalizeHttpOrigin = (raw) => {
    const trimmed = (raw || "").trim();
    if (!trimmed) return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
      if (!parsed.host) return null;
      return parsed.origin;
    } catch {
      return null;
    }
  };

  const normalizeScheme = (scheme) => {
    const value = Array.isArray(scheme) ? scheme[0] : scheme;
    const trimmed = (value || "").trim().replace(/:\/?\/?$/, "");
    return /^[a-zA-Z][a-zA-Z0-9+.-]*$/.test(trimmed) ? trimmed : null;
  };

  const buildExpoGoRedirectUrl = (linkingUri, hostUri) => {
    if (linkingUri && /^exps?:\/\//i.test(linkingUri)) {
      const base = linkingUri.replace(/\/+$/, "");
      const prefix = base.includes("/--") ? base.split("/--")[0] : base;
      if (/^exps?:\/\/[^/:?#]+/i.test(prefix)) {
        return `${prefix}/--/auth/callback`;
      }
    }
    if (hostUri) {
      const scheme = /^exps:\/\//i.test(hostUri.trim()) ? "exps" : "exp";
      const cleanHost = hostUri
        .trim()
        .replace(/^(exps?|https?):\/\//i, "")
        .replace(/\/+$/, "")
        .split("/--")[0];
      if (cleanHost && !cleanHost.startsWith("/")) {
        return `${scheme}://${cleanHost}/--/auth/callback`;
      }
    }
    return null;
  };

  const isLanIpRedirectUrl = (url) => {
    const match = (url || "").trim().match(/^exps?:\/\/([^/:?#]+)(?::\d+)?/i);
    if (!match || !match[1]) return false;
    const host = match[1];
    return (
      /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) ||
      /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(host)
    );
  };

  if (ctx.platformOS === "web") {
    const origin =
      normalizeHttpOrigin(ctx.windowOrigin) ||
      normalizeHttpOrigin(ctx.configuredWebUrl);
    if (!origin) {
      throw new Error(
        ctx.isDev
          ? "Unable to determine web origin for auth redirect."
          : "Production web redirect URL is not configured.",
      );
    }
    const redirectUrl = `${origin}/auth/callback`;
    const parsed = new URL(origin);
    const isLocalHost =
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "[::1]";
    let environment = "web_production";
    if (ctx.isDev) {
      environment = isLocalHost ? "web_localhost" : "web_configured_host";
    }
    const warning =
      ctx.isDev && parsed.hostname === "localhost"
        ? `Web dev localhost warning for ${redirectUrl}`
        : null;
    return { environment, redirectUrl, warning };
  }

  const isExpoGo =
    ctx.appOwnership === "expo" ||
    Boolean(ctx.hasExpoGoConfig) ||
    Boolean(ctx.linkingUri && /^exps?:\/\//i.test(ctx.linkingUri));

  if (isExpoGo) {
    const expoGoUrl = buildExpoGoRedirectUrl(ctx.linkingUri, ctx.hostUri);
    if (!expoGoUrl || !validateRedirectUrl(expoGoUrl).valid) {
      throw new Error(
        "Unable to determine Expo Go runtime host URL (linkingUri/hostUri missing). Refusing to fall back to the standalone app scheme in Expo Go.",
      );
    }
    const isLan = isLanIpRedirectUrl(expoGoUrl);
    return {
      environment: isLan ? "expo_go_lan" : "expo_go_tunnel",
      redirectUrl: expoGoUrl,
      warning: isLan ? `LAN IP warning for ${expoGoUrl}` : null,
    };
  }

  const scheme = normalizeScheme(ctx.appScheme);
  let standaloneUrl = null;
  if (ctx.createUrl) {
    const candidate = ctx.createUrl("auth/callback");
    if (
      candidate &&
      !/^exps?:\/\//i.test(candidate) &&
      validateRedirectUrl(candidate).valid
    ) {
      standaloneUrl = candidate;
    }
  }
  if (!standaloneUrl && scheme) {
    standaloneUrl = `${scheme}://auth/callback`;
  }
  if (!standaloneUrl || !validateRedirectUrl(standaloneUrl).valid) {
    throw new Error("No valid standalone redirect URL configured.");
  }
  return {
    environment: "standalone_build",
    redirectUrl: standaloneUrl,
    warning: null,
  };
}

test("Multi-Environment Redirect Resolver: supports Web localhost, configured hostname, production web, Expo Go LAN/Tunnel, and Standalone", () => {
  // 1. Web localhost & 127.0.0.1 (including Metro web preview where linkingUri/hostUri look native)
  const webLocal = resolveAuthRedirect({
    platformOS: "web",
    isDev: true,
    windowOrigin: "http://localhost:8081",
    hasExpoGoConfig: true,
    linkingUri: "exp://192.168.1.10:8081/--/",
  });
  assert.equal(webLocal.environment, "web_localhost");
  assert.equal(webLocal.redirectUrl, "http://localhost:8081/auth/callback");
  assert.ok(webLocal.warning);

  const webLoopback = resolveAuthRedirect({
    platformOS: "web",
    isDev: true,
    windowOrigin: "http://127.0.0.1:8081",
  });
  assert.equal(webLoopback.environment, "web_localhost");
  assert.equal(webLoopback.redirectUrl, "http://127.0.0.1:8081/auth/callback");
  assert.equal(webLoopback.warning, null);

  // 2. Web configured hostname
  const webHost = resolveAuthRedirect({
    platformOS: "web",
    isDev: true,
    windowOrigin: "http://foodshare.local:8081",
  });
  assert.equal(webHost.environment, "web_configured_host");
  assert.equal(webHost.redirectUrl, "http://foodshare.local:8081/auth/callback");

  // 3. Expo Go LAN (uses /--/auth/callback and never falls back to foodshare://)
  const expoLan = resolveAuthRedirect({
    platformOS: "android",
    isDev: true,
    appOwnership: "expo",
    linkingUri: "exp://192.168.1.42:8081/--/",
    hostUri: "192.168.1.42:8081",
    appScheme: "foodshare",
  });
  assert.equal(expoLan.environment, "expo_go_lan");
  assert.equal(expoLan.redirectUrl, "exp://192.168.1.42:8081/--/auth/callback");
  assert.ok(expoLan.warning);

  // 4. Expo Go Tunnel (exp:// and exps:// with /--/auth/callback)
  const expoTunnel = resolveAuthRedirect({
    platformOS: "ios",
    isDev: true,
    appOwnership: "expo",
    linkingUri: "exp://demo-app-8081.exp.direct/--/",
    hostUri: "demo-app-8081.exp.direct",
    appScheme: "foodshare",
  });
  assert.equal(expoTunnel.environment, "expo_go_tunnel");
  assert.equal(expoTunnel.redirectUrl, "exp://demo-app-8081.exp.direct/--/auth/callback");
  assert.equal(expoTunnel.warning, null);

  const expsTunnel = resolveAuthRedirect({
    platformOS: "android",
    isDev: true,
    hasExpoGoConfig: true,
    linkingUri: "exps://secure-tunnel.exp.direct/--/",
    appScheme: "foodshare",
  });
  assert.equal(expsTunnel.environment, "expo_go_tunnel");
  assert.equal(expsTunnel.redirectUrl, "exps://secure-tunnel.exp.direct/--/auth/callback");

  // 5. Standalone / custom dev build
  const standalone = resolveAuthRedirect({
    platformOS: "android",
    isDev: false,
    appOwnership: null,
    hasExpoGoConfig: false,
    appScheme: "foodshare",
    createUrl: () => "foodshare://auth/callback",
  });
  assert.equal(standalone.environment, "standalone_build");
  assert.equal(standalone.redirectUrl, "foodshare://auth/callback");
  assert.equal(standalone.warning, null);

  // 6. Production Web
  const prodWeb = resolveAuthRedirect({
    platformOS: "web",
    isDev: false,
    windowOrigin: null,
    configuredWebUrl: "https://foodshare.example.org/",
  });
  assert.equal(prodWeb.environment, "web_production");
  assert.equal(prodWeb.redirectUrl, "https://foodshare.example.org/auth/callback");
});

test("Multi-Environment Resolver Failure Cases: rejects missing/malformed runtime values and never falls back to google.com or foodshare:// in Web/Expo Go", () => {
  // Missing web origin in production without EXPO_PUBLIC_WEB_URL throws instead of inventing domain
  assert.throws(
    () =>
      resolveAuthRedirect({
        platformOS: "web",
        isDev: false,
        windowOrigin: null,
        configuredWebUrl: "",
      }),
    /not configured/i,
  );

  // Missing Expo Go hostUri/linkingUri refuses fallback to foodshare://
  assert.throws(
    () =>
      resolveAuthRedirect({
        platformOS: "android",
        isDev: true,
        appOwnership: "expo",
        linkingUri: "foodshare://",
        hostUri: null,
        appScheme: "foodshare",
      }),
    /Refusing to fall back/i,
  );

  // Missing scheme in standalone throws cleanly
  assert.throws(
    () =>
      resolveAuthRedirect({
        platformOS: "ios",
        isDev: false,
        appScheme: "",
        createUrl: () => "foodshare:///auth/callback",
      }),
    /No valid standalone/i,
  );
});

test("Source Integrity: signup, resend, and resetPassword share getAuthRedirectUrl and callback supports web window.location", () => {
  const root = process.cwd();
  const useAuthSrc = fs.readFileSync(
    path.join(root, "src/features/auth/hooks/useAuth.ts"),
    "utf8",
  );
  const redirectSrc = fs.readFileSync(
    path.join(root, "src/features/auth/utils/authRedirect.ts"),
    "utf8",
  );
  const callbackSrc = fs.readFileSync(
    path.join(root, "app/auth/callback.tsx"),
    "utf8",
  );

  assert.match(useAuthSrc, /signUp[\s\S]*emailRedirectTo:\s*redirectTo/);
  assert.match(useAuthSrc, /resendVerificationEmail[\s\S]*emailRedirectTo:\s*getAuthRedirectUrl\(\)/);
  assert.match(useAuthSrc, /requestPasswordReset[\s\S]*redirectTo:\s*getAuthRedirectUrl\(\)/);
  assert.match(redirectSrc, /platformOS:\s*Platform\.OS/);
  assert.match(redirectSrc, /ctx\.platformOS\s*===\s*'web'/);
  assert.doesNotMatch(redirectSrc, /google\.com/i);
  assert.match(callbackSrc, /window\.location\?\.href/);
});
