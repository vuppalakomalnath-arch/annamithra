export interface LatLngPoint {
  latitude: number;
  longitude: number;
}

export interface DirectionsUrls {
  googleMapsUrl: string;
  androidGeoUrl: string;
  appleMapsUrl: string;
}

function isFiniteCoordPair(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Decodes a PostGIS point returned by PostgREST (EWKB/WKB hex, GeoJSON, WKT, or LatLng object).
 * Returns null if invalid or unparseable; never falls back to approximate coordinates.
 */
export function parsePostgisPoint(raw: unknown): LatLngPoint | null {
  if (!raw) return null;

  if (typeof raw === 'object') {
    const obj = raw as {
      type?: unknown;
      coordinates?: unknown;
      latitude?: unknown;
      longitude?: unknown;
      lat?: unknown;
      lng?: unknown;
    };

    if (
      obj.type === 'Point' &&
      Array.isArray(obj.coordinates) &&
      obj.coordinates.length >= 2
    ) {
      const lng = Number(obj.coordinates[0]);
      const lat = Number(obj.coordinates[1]);
      return isFiniteCoordPair(lat, lng) ? { latitude: lat, longitude: lng } : null;
    }

    if (obj.latitude !== undefined && obj.longitude !== undefined) {
      const lat = Number(obj.latitude);
      const lng = Number(obj.longitude);
      return isFiniteCoordPair(lat, lng) ? { latitude: lat, longitude: lng } : null;
    }

    if (obj.lat !== undefined && obj.lng !== undefined) {
      const lat = Number(obj.lat);
      const lng = Number(obj.lng);
      return isFiniteCoordPair(lat, lng) ? { latitude: lat, longitude: lng } : null;
    }

    return null;
  }

  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('{')) {
    try {
      return parsePostgisPoint(JSON.parse(trimmed));
    } catch {
      return null;
    }
  }

  const wktMatch = /^(?:SRID=\d+;)?POINT\s*\(\s*([-+]?\d+(?:\.\d+)?)\s+([-+]?\d+(?:\.\d+)?)\s*\)$/i.exec(
    trimmed
  );
  if (wktMatch) {
    const lng = Number(wktMatch[1]);
    const lat = Number(wktMatch[2]);
    return isFiniteCoordPair(lat, lng) ? { latitude: lat, longitude: lng } : null;
  }

  if (/^[0-9a-f]+$/i.test(trimmed) && trimmed.length >= 42 && trimmed.length % 2 === 0) {
    try {
      const bytes = new Uint8Array(trimmed.length / 2);
      for (let i = 0; i < bytes.length; i += 1) {
        bytes[i] = parseInt(trimmed.slice(i * 2, i * 2 + 2), 16);
      }

      const view = new DataView(bytes.buffer);
      const littleEndian = view.getUint8(0) === 1;
      if (!littleEndian && view.getUint8(0) !== 0) return null;

      const rawType = view.getUint32(1, littleEndian);
      const hasSrid = (rawType & 0x20000000) !== 0;
      const baseType = rawType & 0xff;
      if (baseType !== 1) return null;

      const coordOffset = hasSrid ? 9 : 5;
      if (bytes.length < coordOffset + 16) return null;

      const lng = view.getFloat64(coordOffset, littleEndian);
      const lat = view.getFloat64(coordOffset + 8, littleEndian);
      return isFiniteCoordPair(lat, lng) ? { latitude: lat, longitude: lng } : null;
    } catch {
      return null;
    }
  }

  return null;
}

export function buildExternalDirectionsUrls(coords: LatLngPoint): DirectionsUrls {
  if (!isFiniteCoordPair(coords.latitude, coords.longitude)) {
    throw new Error('Invalid destination coordinates.');
  }

  const dest = `${coords.latitude},${coords.longitude}`;
  return {
    googleMapsUrl: `https://www.google.com/maps/dir/?api=1&destination=${dest}`,
    androidGeoUrl: `geo:${dest}?q=${dest}`,
    appleMapsUrl: `https://maps.apple.com/?daddr=${dest}`,
  };
}

export function getDirectionsCandidatesForPlatform(
  coords: LatLngPoint,
  platformOS: string
): string[] {
  const urls = buildExternalDirectionsUrls(coords);
  if (platformOS === 'ios') {
    return [urls.appleMapsUrl, urls.googleMapsUrl];
  }
  if (platformOS === 'android') {
    return [urls.googleMapsUrl, urls.androidGeoUrl];
  }
  return [urls.googleMapsUrl];
}
