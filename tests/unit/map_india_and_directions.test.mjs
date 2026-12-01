import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  INDIA_DEFAULT_COORDS,
  INDIA_OVERVIEW_ZOOM,
  LOCAL_DISCOVERY_ZOOM,
  buildSafeLeafletHtml,
  calculateDistanceMeters,
  formatDistanceLabel,
  getListingFoodEmoji,
  isValidLatLng,
  parseValidMapSelectMessage,
  parseValidMapViewportMessage,
  sanitizeMapMarkers,
} from '../../src/features/discovery/utils/mapSecurity.ts';
import {
  buildExternalDirectionsUrls,
  getDirectionsCandidatesForPlatform,
  parsePostgisPoint,
} from '../../src/features/claims/utils/directionsCore.ts';

const root = process.cwd();

function walkTs(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTs(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function encodeEwkbPointHex(lat, lng, littleEndian = true, includeSrid = true) {
  const bufLen = includeSrid ? 25 : 21;
  const buf = new ArrayBuffer(bufLen);
  const view = new DataView(buf);
  view.setUint8(0, littleEndian ? 1 : 0);
  view.setUint32(1, includeSrid ? 0x20000001 : 1, littleEndian);
  let offset = 5;
  if (includeSrid) {
    view.setUint32(5, 4326, littleEndian);
    offset = 9;
  }
  view.setFloat64(offset, lng, littleEndian);
  view.setFloat64(offset + 8, lat, littleEndian);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

test('Part A.1: Unintended France tile server and San Francisco defaults are removed from app & src', () => {
  for (const dir of ['app', 'src']) {
    for (const file of walkTs(path.join(root, dir))) {
      const content = fs.readFileSync(file, 'utf8');
      assert.equal(
        content.includes('37.7749'),
        false,
        `Found hardcoded San Francisco latitude in ${file}`
      );
      assert.equal(
        content.includes('-122.4194'),
        false,
        `Found hardcoded San Francisco longitude in ${file}`
      );
      assert.equal(
        content.includes('openstreetmap.fr'),
        false,
        `Found OpenStreetMap France tile URL in ${file}`
      );
    }
  }
});

test('Part A.2: Map uses India-centered overview fallback without GPS and OpenFreeMap + CARTO fallback tiles', () => {
  assert.deepEqual(INDIA_DEFAULT_COORDS, { latitude: 20.5937, longitude: 78.9629 });
  assert.equal(INDIA_OVERVIEW_ZOOM, 5);
  assert.equal(LOCAL_DISCOVERY_ZOOM, 14);

  const htmlNoGps = buildSafeLeafletHtml(INDIA_DEFAULT_COORDS, [], { hasGpsFix: false });
  assert.match(htmlNoGps, /https:\/\/tiles\.openfreemap\.org\/styles\/liberty/);
  assert.match(htmlNoGps, /https:\/\/\{s\}\.basemaps\.cartocdn\.com\/rastertiles\/voyager/);
  assert.match(htmlNoGps, /OpenFreeMap/);
  assert.match(htmlNoGps, /OpenStreetMap contributors/);
  assert.match(htmlNoGps, /markerClusterGroup/);
  assert.match(htmlNoGps, /"center":\[20\.5937,78\.9629\]/);
  assert.match(htmlNoGps, /"zoom":5/);
  assert.match(htmlNoGps, /"hasGpsFix":false/);

  const htmlWithGps = buildSafeLeafletHtml(
    { latitude: 17.4401, longitude: 78.3489 },
    [],
    { hasGpsFix: true }
  );
  assert.match(htmlWithGps, /"center":\[17\.4401,78\.3489\]/);
  assert.match(htmlWithGps, /"zoom":14/);
  assert.match(htmlWithGps, /"hasGpsFix":true/);
});

test('Part A.3: Food emoji mapping supports Indian food items and safe category fallbacks', () => {
  assert.equal(getListingFoodEmoji('non_vegetarian', 'Hyderabadi Chicken Biryani'), '🍚');
  assert.equal(getListingFoodEmoji('vegetarian', 'Veg Thali & Dal Meals'), '🍱');
  assert.equal(getListingFoodEmoji('vegan', 'Fresh Alphonso Mangoes & Apples'), '🍎');
  assert.equal(getListingFoodEmoji('vegan', 'Farm Fresh Sabzi Vegetables'), '🥦');
  assert.equal(getListingFoodEmoji('vegetarian', 'Whole Wheat Roti & Bakery Buns'), '🍞');
  assert.equal(getListingFoodEmoji('vegetarian', 'Evening Samosa & Chaat Snacks'), '🥪');
  assert.equal(getListingFoodEmoji('vegetarian', 'Fresh Milk & Paneer Packets'), '🥛');
  assert.equal(getListingFoodEmoji('vegetarian', 'Sealed Dry Ration Packets'), '🥫');
  assert.equal(getListingFoodEmoji('unknown_other', 'Surprise Community Box'), '🍽️');
});

test('Part A.4: sanitizeMapMarkers deduplicates, filters inactive listings, and hides GPS distance when GPS fix is absent', () => {
  const validId = '11111111-1111-4111-8111-111111111111';
  const inactiveId = '22222222-2222-4222-8222-222222222222';
  const emptyQtyId = '33333333-3333-4333-8333-333333333333';

  const baseListings = [
    {
      id: validId,
      latitude: 12.9716,
      longitude: 77.5946,
      title: 'Masala Dosa & Idli',
      available_quantity: 4,
      unit: 'plates',
      food_type: 'vegetarian',
      status: 'active',
      address_approx: 'Indiranagar, Bengaluru',
    },
    {
      id: validId, // duplicate
      latitude: 12.9716,
      longitude: 77.5946,
      title: 'Duplicate',
      available_quantity: 4,
      unit: 'plates',
      food_type: 'vegetarian',
      status: 'active',
      address_approx: 'Indiranagar',
    },
    {
      id: inactiveId,
      latitude: 12.9716,
      longitude: 77.5946,
      title: 'Expired Item',
      available_quantity: 2,
      unit: 'plates',
      food_type: 'vegetarian',
      status: 'cancelled',
      address_approx: 'Koramangala',
    },
    {
      id: emptyQtyId,
      latitude: 12.9716,
      longitude: 77.5946,
      title: 'Zero Left',
      available_quantity: 0,
      unit: 'plates',
      food_type: 'vegetarian',
      status: 'active',
      address_approx: 'HSR Layout',
    },
  ];

  const withoutGps = sanitizeMapMarkers(baseListings, INDIA_DEFAULT_COORDS, false);
  assert.equal(withoutGps.length, 1);
  assert.equal(withoutGps[0].emoji, '🍚');
  assert.equal(withoutGps[0].distanceLabel, '');

  const withGps = sanitizeMapMarkers(
    baseListings,
    { latitude: 12.9784, longitude: 77.6408 },
    true
  );
  assert.equal(withGps.length, 1);
  assert.match(withGps[0].distanceLabel, /km away|m away/);

  assert.equal(parseValidMapSelectMessage(JSON.stringify({ type: 'SELECT', id: validId })), validId);
  assert.deepEqual(
    parseValidMapViewportMessage({
      type: 'VIEWPORT',
      latitude: 19.076,
      longitude: 72.8777,
      zoom: 13,
    }),
    { latitude: 19.076, longitude: 72.8777, zoom: 13 }
  );
  assert.equal(
    parseValidMapViewportMessage({ type: 'VIEWPORT', latitude: 95, longitude: 72, zoom: 13 }),
    null
  );
});

test('Part A.5: Distance math & coordinate bounds validation', () => {
  assert.equal(isValidLatLng(17.385, 78.4867), true);
  assert.equal(isValidLatLng(91, 78.4867), false);
  assert.equal(isValidLatLng(17.385, 181), false);
  assert.equal(isValidLatLng(NaN, 78.4867), false);

  const d = calculateDistanceMeters(
    { latitude: 17.385, longitude: 78.4867 },
    { latitude: 17.4401, longitude: 78.3489 }
  );
  assert.ok(d > 14000 && d < 17000);
  assert.equal(formatDistanceLabel(640), '640 m away');
  assert.equal(formatDistanceLabel(2450), '2.5 km away');
});

test('Part B.1: parsePostgisPoint decodes PostGIS EWKB, WKB, GeoJSON, and WKT without falling back to invalid data', () => {
  const hydLat = 17.497313;
  const hydLng = 78.430318;

  const ewkbLe = encodeEwkbPointHex(hydLat, hydLng, true, true);
  const decodedLe = parsePostgisPoint(ewkbLe);
  assert.ok(decodedLe);
  assert.ok(Math.abs(decodedLe.latitude - hydLat) < 1e-6);
  assert.ok(Math.abs(decodedLe.longitude - hydLng) < 1e-6);

  const ewkbBe = encodeEwkbPointHex(12.9716, 77.5946, false, true);
  const decodedBe = parsePostgisPoint(ewkbBe);
  assert.ok(decodedBe);
  assert.ok(Math.abs(decodedBe.latitude - 12.9716) < 1e-6);
  assert.ok(Math.abs(decodedBe.longitude - 77.5946) < 1e-6);

  const wkbNoSrid = encodeEwkbPointHex(28.6139, 77.209, true, false);
  const decodedWkb = parsePostgisPoint(wkbNoSrid);
  assert.ok(decodedWkb);
  assert.ok(Math.abs(decodedWkb.latitude - 28.6139) < 1e-6);
  assert.ok(Math.abs(decodedWkb.longitude - 77.209) < 1e-6);

  assert.deepEqual(
    parsePostgisPoint({ type: 'Point', coordinates: [77.5946, 12.9716] }),
    { latitude: 12.9716, longitude: 77.5946 }
  );
  assert.deepEqual(parsePostgisPoint('SRID=4326;POINT(72.8777 19.0760)'), {
    latitude: 19.076,
    longitude: 72.8777,
  });

  // Invalid or out-of-range coordinates fail closed
  assert.equal(parsePostgisPoint(encodeEwkbPointHex(95, 77.5, true, true)), null);
  assert.equal(parsePostgisPoint('not-a-point'), null);
  assert.equal(parsePostgisPoint(null), null);
});

test('Part B.2: External directions URLs require no API keys and preserve platform preference/fallbacks', () => {
  const coords = { latitude: 17.440123, longitude: 78.348912 };
  const urls = buildExternalDirectionsUrls(coords);
  assert.equal(
    urls.googleMapsUrl,
    'https://www.google.com/maps/dir/?api=1&destination=17.440123,78.348912'
  );
  assert.equal(urls.androidGeoUrl, 'geo:17.440123,78.348912?q=17.440123,78.348912');
  assert.equal(urls.appleMapsUrl, 'https://maps.apple.com/?daddr=17.440123,78.348912');
  assert.equal(/key=/i.test(urls.googleMapsUrl), false);

  assert.deepEqual(getDirectionsCandidatesForPlatform(coords, 'android'), [
    urls.googleMapsUrl,
    urls.androidGeoUrl,
  ]);
  assert.deepEqual(getDirectionsCandidatesForPlatform(coords, 'ios'), [
    urls.appleMapsUrl,
    urls.googleMapsUrl,
  ]);
  assert.deepEqual(getDirectionsCandidatesForPlatform(coords, 'web'), [
    urls.googleMapsUrl,
  ]);

  assert.throws(() => buildExternalDirectionsUrls({ latitude: 120, longitude: 78 }));
});

test('Part B.3: Get Directions enforces approved receiver ownership, expiry check, and private table source', () => {
  const directionsSrc = fs.readFileSync(
    path.join(root, 'src/features/claims/utils/pickupDirections.ts'),
    'utf8'
  );
  assert.match(directionsSrc, /claimRow\.receiver_id !== currentUserId/);
  assert.match(directionsSrc, /claimRow\.status !== 'approved'/);
  assert.match(directionsSrc, /safe_pickup_deadline/);
  assert.match(directionsSrc, /\.from\('food_listing_private_locations'\)/);
  assert.equal(directionsSrc.includes('approximate_location'), false);

  const claimScreenSrc = fs.readFileSync(path.join(root, 'app/claim/[id].tsx'), 'utf8');
  assert.match(claimScreenSrc, /canGetDirections\s*=[\s\S]*isReceiver[\s\S]*!isDonor[\s\S]*isApproved/);
  assert.match(claimScreenSrc, /title="Get Directions"/);
});
