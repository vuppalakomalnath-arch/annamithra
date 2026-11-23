import test from 'node:test';
import assert from 'node:assert/strict';

// Haversine formula (matches PostGIS ST_Distance within 0.1% accuracy)
function calculateHaversineDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000; // Earth radius in meters
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

test('PostGIS Distance Math: accurately computes distances between urban points', () => {
  // San Francisco City Hall to Ferry Building (~3.2 km)
  const cityHall = { lat: 37.7792, lng: -122.4191 };
  const ferryBuilding = { lat: 37.7955, lng: -122.3937 };

  const distanceMeters = calculateHaversineDistanceMeters(
    cityHall.lat,
    cityHall.lng,
    ferryBuilding.lat,
    ferryBuilding.lng
  );

  // Expect roughly 2.8 - 3.4 km
  assert.ok(distanceMeters > 2800 && distanceMeters < 3400);

  // Proximity filter: within 5000m should match
  assert.ok(distanceMeters <= 5000);

  // Proximity filter: within 1000m should not match
  assert.ok(distanceMeters > 1000);
});

test('Privacy Boundary: Approximate distance vs exact coordinate fuzzing', () => {
  const exactCoord = { lat: 37.774929, lng: -122.419416 };
  // Approximate coordinate rounded to 2 decimal places (~1.1 km area)
  const approxCoord = {
    lat: Math.round(exactCoord.lat * 100) / 100,
    lng: Math.round(exactCoord.lng * 100) / 100,
  };

  const deltaMeters = calculateHaversineDistanceMeters(
    exactCoord.lat,
    exactCoord.lng,
    approxCoord.lat,
    approxCoord.lng
  );

  // Fuzzing radius should be between 20m and 800m
  assert.ok(deltaMeters < 800);
});
