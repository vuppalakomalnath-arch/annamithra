import { Platform } from 'react-native';
import * as Linking from 'expo-linking';
import Constants, { AppOwnership } from 'expo-constants';

export type AuthRuntimeEnvironment =
  | 'web_localhost'
  | 'web_configured_host'
  | 'web_production'
  | 'expo_go_tunnel'
  | 'expo_go_lan'
  | 'standalone_build';

export interface AuthRedirectContext {
  platformOS: string;
  isDev: boolean;
  windowOrigin?: string | null;
  configuredWebUrl?: string | null;
  appOwnership?: string | null;
  executionEnvironment?: string | null;
  hasExpoGoConfig?: boolean;
  linkingUri?: string | null;
  hostUri?: string | null;
  appScheme?: string | null;
  createUrl?: (path: string) => string;
}

export interface AuthRedirectResolution {
  environment: AuthRuntimeEnvironment;
  redirectUrl: string;
  warning: string | null;
}

export interface ParsedAuthCallback {
  code?: string;
  tokenHash?: string;
  type?: string;
  accessToken?: string;
  refreshToken?: string;
  error?: string;
  errorCode?: string;
  errorDescription?: string;
}

const normalizeHttpOrigin = (raw?: string | null): string | null => {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.host) return null;
    return parsed.origin;
  } catch {
    return null;
  }
};

const normalizeScheme = (scheme?: string | string[] | null): string | null => {
  const value = Array.isArray(scheme) ? scheme[0] : scheme;
  const trimmed = (value || '').trim().replace(/:\/?\/?$/, '');
  return /^[a-zA-Z][a-zA-Z0-9+.-]*$/.test(trimmed) ? trimmed : null;
};

/**
 * Builds the Expo Go exp:// or exps:// callback URL from linkingUri or hostUri.
 */
export const buildExpoGoRedirectUrl = (
  linkingUri?: string | null,
  hostUri?: string | null
): string | null => {
  if (linkingUri && /^exps?:\/\//i.test(linkingUri)) {
    const base = linkingUri.replace(/\/+$/, '');
    const prefix = base.includes('/--') ? base.split('/--')[0] : base;
    if (/^exps?:\/\/[^/:?#]+/i.test(prefix)) {
      return `${prefix}/--/auth/callback`;
    }
  }

  if (hostUri) {
    const scheme = /^exps:\/\//i.test(hostUri.trim()) ? 'exps' : 'exp';
    const cleanHost = hostUri
      .trim()
      .replace(/^(exps?|https?):\/\//i, '')
      .replace(/\/+$/, '')
      .split('/--')[0];
    if (cleanHost && !cleanHost.startsWith('/')) {
      return `${scheme}://${cleanHost}/--/auth/callback`;
    }
  }

  return null;
};

/**
 * Returns true when an Expo Go redirect URL uses a private LAN IPv4 address
 * (e.g. exp://192.168.x.x:8081/--/auth/callback). Supabase rejects un-allowlisted
 * private LAN IPs and silently falls back to Site URL (foodshare://auth/callback),
 * which Expo Go cannot open.
 */
export const isLanIpRedirectUrl = (url: string): boolean => {
  const trimmed = (url || '').trim();
  const match = trimmed.match(/^exps?:\/\/([^/:?#]+)(?::\d+)?/i);
  if (!match || !match[1]) return false;
  const host = match[1];
  return (
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(host)
  );
};

/**
 * Validates a generated email redirect URL and rejects empty or broken
 * empty-authority schemes (e.g. "exp:///auth/callback" or "foodshare:///auth/callback").
 */
export const validateRedirectUrl = (url: string): { valid: boolean; reason?: string } => {
  const trimmed = (url || '').trim();
  if (!trimmed) {
    return { valid: false, reason: 'Generated email redirect URL is empty.' };
  }

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/\//i.test(trimmed)) {
    return {
      valid: false,
      reason: `Generated email redirect URL is missing a host authority: ${trimmed}`,
    };
  }

  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/]+/.test(trimmed)) {
    return {
      valid: false,
      reason: `Generated email redirect URL has an invalid format: ${trimmed}`,
    };
  }

  return { valid: true };
};

/**
 * Pure environment-aware resolver supporting:
 * 1. Web development (localhost and configured hostnames)
 * 2. Production Web (configured EXPO_PUBLIC_WEB_URL or deployed window origin)
 * 3. Expo Go — Tunnel (exp:// or exps:// with /--/auth/callback)
 * 4. Expo Go — LAN (exp://<lan-ip>:<port>/--/auth/callback)
 * 5. Standalone / custom development builds (<scheme>://auth/callback)
 */
export const resolveAuthRedirect = (
  ctx: AuthRedirectContext
): AuthRedirectResolution => {
  // 1. Web browser runtime (never confuse Metro web preview with Expo Go)
  if (ctx.platformOS === 'web') {
    const runtimeOrigin = normalizeHttpOrigin(ctx.windowOrigin);
    const envOrigin = normalizeHttpOrigin(ctx.configuredWebUrl);
    const origin = ctx.isDev
      ? runtimeOrigin || envOrigin
      : runtimeOrigin || envOrigin;

    if (!origin) {
      throw new Error(
        ctx.isDev
          ? 'Unable to determine web origin for auth redirect. Open the app via a valid http(s) origin or set EXPO_PUBLIC_WEB_URL.'
          : 'Production web redirect URL is not configured. Set EXPO_PUBLIC_WEB_URL or serve the web app from a valid http(s) origin.'
      );
    }

    const redirectUrl = `${origin}/auth/callback`;
    const check = validateRedirectUrl(redirectUrl);
    if (!check.valid) {
      throw new Error(check.reason || 'Invalid web redirect URL.');
    }

    const parsed = new URL(origin);
    const isLocalHost =
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '[::1]';

    let environment: AuthRuntimeEnvironment = 'web_production';
    if (ctx.isDev) {
      environment = isLocalHost ? 'web_localhost' : 'web_configured_host';
    }

    let warning: string | null = null;
    if (ctx.isDev && parsed.hostname === 'localhost') {
      const port = parsed.port || '8081';
      warning = `Web dev is running on localhost (${redirectUrl}). Ensure "${redirectUrl}" is allowlisted in Supabase Redirect URLs, or open http://127.0.0.1:${port} instead (otherwise Supabase may fall back to foodshare://auth/callback).`;
    }

    return { environment, redirectUrl, warning };
  }

  // 2. Expo Go native runtime (LAN or Tunnel)
  const isExpoGo =
    ctx.appOwnership === 'expo' ||
    Boolean(ctx.hasExpoGoConfig) ||
    Boolean(ctx.linkingUri && /^exps?:\/\//i.test(ctx.linkingUri));

  if (isExpoGo) {
    const expoGoUrl = buildExpoGoRedirectUrl(ctx.linkingUri, ctx.hostUri);
    if (!expoGoUrl) {
      throw new Error(
        'Unable to determine Expo Go runtime host URL (linkingUri/hostUri missing). Refusing to fall back to the standalone app scheme in Expo Go.'
      );
    }

    const check = validateRedirectUrl(expoGoUrl);
    if (!check.valid) {
      throw new Error(check.reason || 'Invalid Expo Go redirect URL.');
    }

    const isLan = isLanIpRedirectUrl(expoGoUrl);
    return {
      environment: isLan ? 'expo_go_lan' : 'expo_go_tunnel',
      redirectUrl: expoGoUrl,
      warning: isLan
        ? `Expo Go is using a LAN IP redirect (${expoGoUrl}). Supabase falls back to foodshare://auth/callback unless "${expoGoUrl}" is allowlisted or you run "npx expo start -c --tunnel ngrok".`
        : null,
    };
  }

  // 3. Standalone / custom development build
  const scheme = normalizeScheme(ctx.appScheme);
  let standaloneUrl: string | null = null;

  if (ctx.createUrl) {
    const candidate = ctx.createUrl('auth/callback');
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

  if (!standaloneUrl) {
    throw new Error(
      'Unable to determine redirect URL for standalone/custom build: no valid app scheme is configured.'
    );
  }

  const check = validateRedirectUrl(standaloneUrl);
  if (!check.valid) {
    throw new Error(check.reason || 'Invalid standalone redirect URL.');
  }

  return {
    environment: 'standalone_build',
    redirectUrl: standaloneUrl,
    warning: null,
  };
};

const getRuntimeRedirectContext = (): AuthRedirectContext => {
  const isDev =
    typeof __DEV__ !== 'undefined'
      ? __DEV__
      : process.env.NODE_ENV !== 'production';

  const windowOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : null;

  const configuredWebUrl = process.env.EXPO_PUBLIC_WEB_URL?.trim() || null;

  const rawScheme = Constants.expoConfig?.scheme;
  const appScheme = normalizeScheme(rawScheme) || 'foodshare';

  return {
    platformOS: Platform.OS,
    isDev,
    windowOrigin,
    configuredWebUrl,
    appOwnership: Constants.appOwnership ?? null,
    executionEnvironment: Constants.executionEnvironment ?? null,
    hasExpoGoConfig: Boolean(Constants.expoGoConfig),
    linkingUri: Constants.linkingUri ?? null,
    hostUri:
      Constants.expoConfig?.hostUri ??
      (Constants.expoGoConfig as { debuggerHost?: string } | null)
        ?.debuggerHost ??
      null,
    appScheme,
    createUrl: (path: string) => Linking.createURL(path),
  };
};

/**
 * Resolves the active environment and runtime-accurate auth redirect URL,
 * logging clear __DEV__ diagnostics without leaking tokens or secrets.
 */
export const getAuthRedirectInfo = (): AuthRedirectResolution => {
  const resolution = resolveAuthRedirect(getRuntimeRedirectContext());

  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    console.log(
      `[AuthRedirect] (${resolution.environment}) Generated email redirect URL:`,
      resolution.redirectUrl
    );
    if (resolution.warning) {
      console.warn('[AuthRedirect]', resolution.warning);
    }
  }

  return resolution;
};

/**
 * Generates the runtime-accurate redirect URL for Supabase email verification
 * and password recovery links across Web, Expo Go (LAN/Tunnel), and standalone builds.
 */
export const getAuthRedirectUrl = (): string => {
  return getAuthRedirectInfo().redirectUrl;
};

/**
 * Returns a development-only diagnostic warning when the current runtime
 * redirect URL may be rejected by Supabase's default allowlist (e.g. Expo Go LAN IP
 * or un-allowlisted localhost).
 */
export const getExpoGoRedirectWarning = (): string | null => {
  if (typeof __DEV__ === 'undefined' || !__DEV__) return null;
  try {
    return resolveAuthRedirect(getRuntimeRedirectContext()).warning;
  } catch (err: any) {
    return err?.message || 'Unable to generate a valid auth redirect URL.';
  }
};

/**
 * Parses Supabase auth parameters from both URL query strings (?...)
 * and URL hash fragments (#...), preserving PKCE codes, OTP token hashes,
 * implicit tokens, and error details.
 */
export const parseAuthCallbackParams = (url: string): ParsedAuthCallback => {
  if (!url) return {};

  const params: Record<string, string> = {};

  const extractPairs = (segment: string) => {
    if (!segment) return;
    const search = new URLSearchParams(segment);
    search.forEach((value, key) => {
      if (value && !params[key]) {
        params[key] = value;
      }
    });
  };

  const hashIndex = url.indexOf('#');
  const withoutHash = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const hashPart = hashIndex >= 0 ? url.slice(hashIndex + 1) : '';

  const queryIndex = withoutHash.indexOf('?');
  const queryPart = queryIndex >= 0 ? withoutHash.slice(queryIndex + 1) : '';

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
};

/**
 * Returns a canonical deduplication key based on the auth credential or error payload
 * so the same single-use PKCE code or token is never processed twice across URL sources.
 */
export const getAuthCallbackDedupKey = (parsed: ParsedAuthCallback): string | null => {
  if (parsed.code) return `code:${parsed.code}`;
  if (parsed.tokenHash) return `token_hash:${parsed.tokenHash}:${parsed.type || ''}`;
  if (parsed.accessToken) return `access_token:${parsed.accessToken}`;
  if (parsed.errorCode || parsed.error || parsed.errorDescription) {
    return `error:${parsed.errorCode || parsed.error || parsed.errorDescription}`;
  }
  return null;
};

/**
 * Determines whether a parsed callback URL carries any Supabase auth payload or error.
 */
export const hasAuthCallbackPayload = (parsed: ParsedAuthCallback): boolean => {
  return Boolean(
    parsed.code ||
      parsed.tokenHash ||
      (parsed.accessToken && parsed.refreshToken) ||
      parsed.error ||
      parsed.errorCode ||
      parsed.errorDescription
  );
};

/**
 * Checks whether an auth error indicates an unconfirmed email address.
 */
export const isUnconfirmedEmailError = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; message?: string };
  const msg = (err.message || '').toLowerCase();
  return err.code === 'email_not_confirmed' || msg.includes('email not confirmed');
};

/**
 * Checks whether an auth error is a Supabase email rate-limit (HTTP 429) error.
 */
export const isRateLimitError = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; status?: number; message?: string };
  const code = (err.code || '').toLowerCase();
  const msg = (err.message || '').toLowerCase();
  return (
    code === 'over_email_send_rate_limit' ||
    err.status === 429 ||
    msg.includes('rate limit') ||
    msg.includes('security purposes')
  );
};

/**
 * Extracts cooldown seconds from Supabase rate-limit errors (e.g. "after 45 seconds"),
 * defaulting to fallbackSeconds when not specified.
 */
export const extractRateLimitCooldownSeconds = (
  error: unknown,
  fallbackSeconds = 60
): number => {
  if (!error || typeof error !== 'object') return fallbackSeconds;
  const msg = ((error as { message?: string }).message || '').toLowerCase();
  const match = msg.match(/after\s+(\d+)\s+seconds?/i);
  if (match && match[1]) {
    const parsed = parseInt(match[1], 10);
    if (!isNaN(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return fallbackSeconds;
};

/**
 * Maps Supabase Auth / SMTP errors into clear, actionable messages for users.
 */
export const formatAuthErrorMessage = (error: unknown): string => {
  if (!error) return 'An unexpected authentication error occurred.';

  const err =
    typeof error === 'string'
      ? { message: error, code: undefined, status: undefined }
      : (error as { message?: string; code?: string; status?: number });

  const code = (err.code || '').toLowerCase();
  const msg = (err.message || '').toLowerCase();

  if (code === 'email_not_confirmed' || msg.includes('email not confirmed')) {
    return 'Your email address is not verified yet. Please open the verification link sent to your inbox or request a new one.';
  }

  if (isRateLimitError(err)) {
    const seconds = extractRateLimitCooldownSeconds(err, 60);
    return `Too many email requests were made in a short time. Please wait ${seconds} seconds before requesting another email.`;
  }

  if (code === 'otp_expired' || msg.includes('expired')) {
    return 'This email link has expired. Please request a new verification or password reset email.';
  }

  if (
    code === 'invalid_credentials' ||
    msg.includes('invalid login credentials')
  ) {
    return 'Incorrect email or password. Please double-check your credentials and try again.';
  }

  if (code === 'user_already_exists' || msg.includes('already registered')) {
    return 'If this email address is eligible, check your inbox for confirmation instructions or try signing in.';
  }

  if (code === 'same_password' || msg.includes('different from the old password')) {
    return 'Your new password must be different from your current password.';
  }

  if (msg.includes('smtp') || msg.includes('error sending')) {
    return `${err.message || 'Email delivery failed'} (Mail server SMTP connection error). Please check Supabase Auth SMTP settings (e.g. Port 587 for smtp.gmail.com) and try again.`;
  }

  return err.message || 'Authentication failed. Please try again.';
};
