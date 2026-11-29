const MAX_URL_LENGTH = 2048;

/**
 * Validates that a stored external asset/image URL uses strictly HTTPS,
 * contains no whitespace or control characters, and stays within bounds.
 */
export const isSafeHttpsUrl = (rawUrl: string): boolean => {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH || /\s/.test(trimmed)) {
    return false;
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
};

export const validateSafeHttpsUrlList = (urls: string[]): boolean => {
  return Array.isArray(urls) && urls.every((url) => isSafeHttpsUrl(url));
};
