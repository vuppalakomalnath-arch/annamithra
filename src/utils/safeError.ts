const SAFE_MESSAGE_PATTERNS = [
  /rate limit exceeded/i,
  /invalid handover verification code/i,
  /too many (?:failed|invalid)/i,
  /handover verification (?:locked|code has expired)/i,
  /receiver must confirm pickup/i,
  /only the (?:food )?donor can/i,
  /only the claimant can/i,
  /you already have an active request/i,
  /donors cannot claim their own/i,
  /insufficient quantity/i,
  /requested quantity .* exceeds/i,
  /safe pickup deadline/i,
  /food listing is no longer active/i,
  /cannot cancel a listing with approved/i,
  /please complete or cancel active approved claims/i,
  /unable to clean up uploaded files/i,
  /please sign in/i,
  /please verify your email/i,
  /authentication required/i,
  /must be between \d+ and \d+ characters/i,
  /must be \d+ characters or fewer/i,
  /maximum of \d+ images/i,
  /only (?:valid )?https urls are permitted/i,
  /only jpeg, png, and webp/i,
  /image size must be/i,
  /permission .* denied/i,
  /you cannot report yourself/i,
  /report must reference/i,
  /claim not found/i,
  /listing not found/i,
  /report not found/i,
];

const INTERNAL_LEAK_PATTERNS = [
  /postgres/i,
  /relation "/i,
  /column "/i,
  /violates .* constraint/i,
  /syntax error at/i,
  /pgrst\d+/i,
  /sqlstate/i,
  /schema "/i,
  /function .* does not exist/i,
  /duplicate key value/i,
];

/**
 * Returns a user-safe error message without exposing internal database schemas,
 * constraints, SQL state, or stack details.
 */
export const toSafeErrorMessage = (
  error: unknown,
  fallback = 'Something went wrong. Please try again.'
): string => {
  const raw =
    typeof error === 'string'
      ? error
      : error && typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message || '')
      : '';

  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  if (INTERNAL_LEAK_PATTERNS.some((pattern) => pattern.test(trimmed))) {
    return fallback;
  }

  if (SAFE_MESSAGE_PATTERNS.some((pattern) => pattern.test(trimmed))) {
    return trimmed;
  }

  if (trimmed.length <= 160 && !trimmed.includes('\n')) {
    return trimmed;
  }

  return fallback;
};
