export interface ReverseGeocodeAddress {
  addressApprox: string;
  addressExact: string;
}

export interface ReverseGeocodeOptions {
  minIntervalMs?: number;
  fetchImpl?: typeof fetch;
  nowFn?: () => number;
}

const DEFAULT_MIN_INTERVAL_MS = 1100;

export function looksLikeExactStreetAddress(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return (
    /\b\d{1,5}\s+[A-Za-z]/.test(trimmed) ||
    /(?:#\s*\d+|\b(?:apt|apartment|flat|suite|ste|unit|door|house|plot)\b)/i.test(
      trimmed
    )
  );
}

export function createThrottledNominatimReverseGeocoder(
  options: ReverseGeocodeOptions = {}
) {
  const minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
  const fetchImpl = options.fetchImpl ?? fetch;
  const nowFn = options.nowFn ?? (() => Date.now());

  let lastRequestAt = 0;
  const cache = new Map<string, ReverseGeocodeAddress>();

  return async (lat: number, lng: number): Promise<ReverseGeocodeAddress | null> => {
    const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;

    const now = nowFn();
    if (lastRequestAt > 0 && now - lastRequestAt < minIntervalMs) {
      throw new Error(
        'Geocoding rate limit: please wait a second before looking up another address.'
      );
    }
    lastRequestAt = now;

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller
      ? setTimeout(() => controller.abort(), 8000)
      : null;

    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      // Browsers forbid setting User-Agent and enforce CORS preflight on non-simple headers
      if (typeof document === 'undefined') {
        headers['User-Agent'] = 'FoodShare-Annamithra/1.0';
      }

      const resp = await fetchImpl(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
          String(lat)
        )}&lon=${encodeURIComponent(String(lng))}`,
        {
          headers,
          signal: controller?.signal,
        }
      );

      if (!resp.ok) return null;
      const geo = await resp.json();
      const addr = geo?.address || {};

      const neighborhood =
        addr.suburb ||
        addr.neighbourhood ||
        addr.city_district ||
        addr.town ||
        addr.city ||
        addr.state_district ||
        'Nearby Area';
      const roadPart = addr.road || addr.pedestrian || addr.residential || '';

      const approx = roadPart
        ? `${neighborhood}, near ${roadPart}`
        : `${neighborhood}${addr.city ? `, ${addr.city}` : ''}`;

      const exact =
        [addr.house_number, roadPart, neighborhood, addr.city]
          .filter(Boolean)
          .join(', ') ||
        geo?.display_name ||
        '';

      const result = {
        addressApprox: approx,
        addressExact: exact,
      };
      cache.set(cacheKey, result);
      return result;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  };
}
