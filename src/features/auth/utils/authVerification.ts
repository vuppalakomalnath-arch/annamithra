import type { Session, User } from "@supabase/supabase-js";

export type ServerVerificationStatus =
  | "unauthenticated"
  | "verified"
  | "unverified"
  | "invalid_session"
  | "network_error";

export interface EvaluatedAuthState {
  status: ServerVerificationStatus;
  isAllowedDashboard: boolean;
  shouldClearSession: boolean;
  user: User | null;
  reason?: string;
}

/**
 * Determines whether a Supabase auth error indicates an invalid, revoked,
 * or expired session rather than a transient network error.
 */
export const isSessionInvalidationError = (error: unknown): boolean => {
  if (!error || typeof error !== "object") return false;
  const err = error as { status?: number; code?: string; message?: string };
  const code = (err.code || "").toLowerCase();
  const msg = (err.message || "").toLowerCase();

  if (err.status === 401 || err.status === 403) return true;
  if (
    code === "session_not_found" ||
    code === "user_not_found" ||
    code === "bad_jwt" ||
    code === "invalid_jwt" ||
    code === "user_banned"
  ) {
    return true;
  }

  return (
    msg.includes("jwt") ||
    msg.includes("session from session_id claim") ||
    msg.includes("user from sub claim") ||
    msg.includes("invalid claim") ||
    msg.includes("refresh token")
  );
};

/**
 * Pure fail-closed evaluator for Supabase `getUser()` server responses.
 * Never grants dashboard access unless the server explicitly returns a user
 * with a non-empty `email_confirmed_at` timestamp.
 */
export const evaluateServerUserVerification = (params: {
  session: Session | null;
  serverUser: User | null;
  serverError: unknown;
}): EvaluatedAuthState => {
  const { session, serverUser, serverError } = params;

  if (!session) {
    return {
      status: "unauthenticated",
      isAllowedDashboard: false,
      shouldClearSession: false,
      user: null,
    };
  }

  if (serverError) {
    if (isSessionInvalidationError(serverError)) {
      return {
        status: "invalid_session",
        isAllowedDashboard: false,
        shouldClearSession: true,
        user: null,
        reason: "Your session is no longer valid. Please sign in again.",
      };
    }

    // Fail closed on network/server errors without destroying a potentially valid token
    return {
      status: "network_error",
      isAllowedDashboard: false,
      shouldClearSession: false,
      user: null,
      reason:
        "Unable to confirm email verification status with the server. Check your connection and try again.",
    };
  }

  if (!serverUser) {
    return {
      status: "invalid_session",
      isAllowedDashboard: false,
      shouldClearSession: true,
      user: null,
      reason: "Authenticated user record could not be verified.",
    };
  }

  if (session.user?.id && serverUser.id !== session.user.id) {
    return {
      status: "invalid_session",
      isAllowedDashboard: false,
      shouldClearSession: true,
      user: null,
      reason: "Authenticated session user mismatch. Please sign in again.",
    };
  }

  const confirmedAt =
    typeof serverUser.email_confirmed_at === "string"
      ? serverUser.email_confirmed_at.trim()
      : "";

  if (!confirmedAt) {
    return {
      status: "unverified",
      isAllowedDashboard: false,
      shouldClearSession: true,
      user: serverUser,
      reason:
        "Please verify your email address first before accessing FoodShare.",
    };
  }

  return {
    status: "verified",
    isAllowedDashboard: true,
    shouldClearSession: false,
    user: serverUser,
  };
};

/**
 * Determines whether a route path is part of the public auth/verification flow.
 */
export const isAuthRoutePath = (
  pathname: string,
  firstSegment?: string,
): boolean => {
  if (firstSegment === "(auth)" || firstSegment === "auth") {
    return true;
  }
  const normalized = (pathname || "").split("?")[0];
  return (
    normalized === "/login" ||
    normalized === "/register" ||
    normalized === "/verify-email" ||
    normalized === "/forgot-password" ||
    normalized === "/reset-password" ||
    normalized === "/auth/callback"
  );
};

/**
 * Returns the redirect href for unauthenticated, unverified, or password-recovery-only
 * access to protected routes, or null when the user has a full verified session.
 */
export const getProtectedRedirectHref = (
  isLoggedIn: boolean,
  verificationStatus: ServerVerificationStatus,
  pendingRecovery = false,
):
  | "/(auth)/verify-email"
  | "/(auth)/login"
  | "/(auth)/reset-password"
  | null => {
  if (pendingRecovery) {
    return "/(auth)/reset-password";
  }
  if (isLoggedIn) return null;
  if (verificationStatus === "unverified") {
    return "/(auth)/verify-email";
  }
  return "/(auth)/login";
};
