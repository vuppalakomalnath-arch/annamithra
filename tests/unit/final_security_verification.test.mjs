import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  stripImageMetadata,
  hasSensitiveImageMetadata,
} from '../../src/utils/imageMetadata.ts';
import { createChunkedSecureStorageAdapter } from '../../src/lib/chunkedStorage.ts';
import {
  createThrottledNominatimReverseGeocoder,
  looksLikeExactStreetAddress,
} from '../../src/utils/geocoding.ts';
import { parseSupabaseStorageRef } from '../../src/utils/storageUrlParser.ts';
import { SignedUrlCacheStore } from '../../src/utils/signedUrlCache.ts';
import { purgeUserStorageObjects } from '../../src/lib/accountCleanup.ts';

const root = process.cwd();

function walkTs(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTs(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test('Final Security: Zero hardcoded demo passwords or persona switchers anywhere in app/src', () => {
  for (const dir of ['app', 'src']) {
    for (const file of walkTs(path.join(root, dir))) {
      const content = fs.readFileSync(file, 'utf8');
      assert.equal(
        content.includes('FoodShare123!'),
        false,
        `Found hardcoded demo password in ${file}`
      );
      assert.equal(
        content.includes('Quick Testing Switcher'),
        false,
        `Found quick testing switcher in ${file}`
      );
      assert.equal(
        content.includes('donor@foodshare.local'),
        false,
        `Found hardcoded demo email in ${file}`
      );
      assert.equal(
        content.includes('receiver@foodshare.local'),
        false,
        `Found hardcoded demo email in ${file}`
      );
    }
  }
});

test('Final Security: Profile queries avoid select(*) and retrieve private fields via get_my_private_profile RPC', () => {
  const authStoreSrc = fs.readFileSync(path.join(root, 'src/stores/authStore.ts'), 'utf8');
  assert.match(authStoreSrc, /PUBLIC_PROFILE_COLUMNS/);
  assert.equal(authStoreSrc.includes(".from('profiles')\n        .select('*')"), false);
  assert.match(authStoreSrc, /get_my_private_profile/);
  assert.match(authStoreSrc, /useDraftListingStore\.getState\(\)\.clearDraft\(\)/);

  const useAuthSrc = fs.readFileSync(path.join(root, 'src/features/auth/hooks/useAuth.ts'), 'utf8');
  assert.match(useAuthSrc, /PUBLIC_PROFILE_COLUMNS/);
  assert.match(useAuthSrc, /get_my_private_profile/);
});

test('Final Security: Listing & claim hooks do not scrape profiles.phone directly', () => {
  const useListingsSrc = fs.readFileSync(
    path.join(root, 'src/features/listings/hooks/useListings.ts'),
    'utf8'
  );
  assert.equal(
    /profiles:donor_id\([^)]*phone/.test(useListingsSrc),
    false,
    'useListings must not embed donor phone number'
  );

  const useClaimsSrc = fs.readFileSync(
    path.join(root, 'src/features/claims/hooks/useClaims.ts'),
    'utf8'
  );
  assert.equal(
    /receiver:receiver_id\([^)]*phone/.test(useClaimsSrc),
    false,
    'useClaims must not embed receiver phone directly'
  );
  assert.equal(
    /profiles:donor_id\([^)]*phone/.test(useClaimsSrc),
    false,
    'useClaims must not embed donor phone directly'
  );
  assert.match(useClaimsSrc, /get_claim_counterpart_phone/);
});

test('Final Security: auth callback scrubs URL tokens on error and activity/profile alerts use safeError', () => {
  const callbackSrc = fs.readFileSync(path.join(root, 'app/auth/callback.tsx'), 'utf8');
  assert.match(callbackSrc, /scrubWebAuthParams/);
  assert.ok(
    callbackSrc.split('scrubWebAuthParams()').length >= 3,
    'scrubWebAuthParams must run in both outcome and catch paths'
  );

  const profileSrc = fs.readFileSync(path.join(root, 'app/(tabs)/profile.tsx'), 'utf8');
  assert.match(profileSrc, /toSafeErrorMessage/);

  const activitySrc = fs.readFileSync(path.join(root, 'app/(tabs)/activity.tsx'), 'utf8');
  assert.match(activitySrc, /toSafeErrorMessage/);
  assert.equal(activitySrc.includes('e.message'), false);
});

test('Final Security: Self-service account deletion implemented and Android avoids unused microphone permission', () => {
  const useAuthSrc = fs.readFileSync(path.join(root, 'src/features/auth/hooks/useAuth.ts'), 'utf8');
  assert.match(useAuthSrc, /deleteAccount/);
  assert.match(useAuthSrc, /delete_my_account/);

  const profileSrc = fs.readFileSync(path.join(root, 'app/(tabs)/profile.tsx'), 'utf8');
  assert.match(profileSrc, /Delete Account/);
  assert.match(profileSrc, /deleteAccount/);

  const appJson = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
  assert.equal(appJson.expo.ios.bundleIdentifier, 'com.annamithra.foodshare');
  assert.equal(appJson.expo.android.package, 'com.annamithra.foodshare');
  assert.ok(appJson.expo.ios.infoPlist.NSLocationWhenInUseUsageDescription);
  assert.ok(appJson.expo.ios.infoPlist.NSPhotoLibraryUsageDescription);
  const pickerPlugin = appJson.expo.plugins.find(
    (p) => Array.isArray(p) && p[0] === 'expo-image-picker'
  );
  assert.equal(pickerPlugin[1].microphonePermission, false);
});

test('Final Security: Image metadata stripper removes GPS/EXIF APP1 from JPEG, eXIf/tEXt from PNG, EXIF/XMP from WebP', () => {
  // Synthetic JPEG: SOI (FF D8) + APP0 JFIF (FF E0 len=4) + APP1 EXIF GPS (FF E1 len=8) + SOS (FF DA) + EOI (FF D9)
  const jpegWithExif = new Uint8Array([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46,
    0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x47, 0x50,
    0xff, 0xda, 0x00, 0x04, 0x01, 0x02,
    0xff, 0xd9,
  ]);
  assert.equal(hasSensitiveImageMetadata(jpegWithExif, 'image/jpeg'), true);
  const cleanJpeg = stripImageMetadata(jpegWithExif, 'image/jpeg');
  assert.equal(hasSensitiveImageMetadata(cleanJpeg, 'image/jpeg'), false);
  assert.equal(cleanJpeg[0], 0xff);
  assert.equal(cleanJpeg[1], 0xd8);
  assert.equal(cleanJpeg[cleanJpeg.length - 1], 0xd9);

  // Synthetic PNG: sig + IHDR (0 data) + eXIf (4 bytes) + tEXt (4 bytes) + IEND (0 data)
  const pngWithMeta = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x00, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x00, // IHDR
    0x00, 0x00, 0x00, 0x04, 0x65, 0x58, 0x49, 0x66, 0x47, 0x50, 0x53, 0x00, 0x00, 0x00, 0x00, 0x00, // eXIf
    0x00, 0x00, 0x00, 0x02, 0x74, 0x45, 0x58, 0x74, 0x68, 0x69, 0x00, 0x00, 0x00, 0x00, // tEXt
    0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0x00, 0x00, 0x00, 0x00, // IEND
  ]);
  assert.equal(hasSensitiveImageMetadata(pngWithMeta, 'image/png'), true);
  const cleanPng = stripImageMetadata(pngWithMeta, 'image/png');
  assert.equal(hasSensitiveImageMetadata(cleanPng, 'image/png'), false);

  // Synthetic WebP: RIFF + size + WEBP + VP8X (10 bytes, flags bit 0x0c) + EXIF (4 bytes)
  const webpWithExif = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 34, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
    0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0, 0x0c, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0x45, 0x58, 0x49, 0x46, 4, 0, 0, 0, 0x47, 0x50, 0x53, 0x00,
  ]);
  assert.equal(hasSensitiveImageMetadata(webpWithExif, 'image/webp'), true);
  const cleanWebp = stripImageMetadata(webpWithExif, 'image/webp');
  assert.equal(hasSensitiveImageMetadata(cleanWebp, 'image/webp'), false);
  // VP8X EXIF/XMP flags cleared
  assert.equal(cleanWebp[20] & 0x0c, 0);
});

test('Final Security: Chunked SecureStore adapter handles >2KB sessions, legacy AsyncStorage migration, and cleanup', async () => {
  const secureMap = new Map();
  const legacyMap = new Map([['sb-auth-token', 'legacy-unencrypted-session']]);
  const makeBackend = (map) => ({
    async getItem(k) { return map.has(k) ? map.get(k) : null; },
    async setItem(k, v) { map.set(k, v); },
    async removeItem(k) { map.delete(k); },
  });

  const adapter = createChunkedSecureStorageAdapter(makeBackend(secureMap), makeBackend(legacyMap), 1000);

  // Legacy migration moves value into SecureStore & deletes unencrypted AsyncStorage key
  assert.equal(await adapter.getItem('sb-auth-token'), 'legacy-unencrypted-session');
  assert.equal(legacyMap.has('sb-auth-token'), false);
  assert.equal(secureMap.get('sb-auth-token'), 'legacy-unencrypted-session');

  // >2KB payload splits cleanly across chunks and restores accurately
  const largeSession = JSON.stringify({ access_token: 'x'.repeat(2500), refresh_token: 'y'.repeat(1200) });
  await adapter.setItem('sb-auth-token', largeSession);
  assert.equal(secureMap.get('sb-auth-token__chunks'), '4');
  assert.equal(await adapter.getItem('sb-auth-token'), largeSession);

  // removeItem wipes every chunk + metadata
  await adapter.removeItem('sb-auth-token');
  assert.equal(secureMap.size, 0);
  assert.equal(await adapter.getItem('sb-auth-token'), null);
});

test('Final Security: Throttled Nominatim client, public street heuristic, and storage URL parser', async () => {
  assert.equal(looksLikeExactStreetAddress('1420 Main St, Apt 4'), true);
  assert.equal(looksLikeExactStreetAddress('Flat 12B, Jubilee Hills'), true);
  assert.equal(looksLikeExactStreetAddress('Sunset District, near 19th Ave'), false);

  assert.deepEqual(
    parseSupabaseStorageRef('https://xyz.supabase.co/storage/v1/object/authenticated/food-listing-images/u1/pic.jpg'),
    { bucket: 'food-listing-images', path: 'u1/pic.jpg' }
  );
  assert.deepEqual(
    parseSupabaseStorageRef('https://xyz.supabase.co/storage/v1/object/public/avatars/u1/av.png?w=200'),
    { bucket: 'avatars', path: 'u1/av.png' }
  );
  assert.equal(parseSupabaseStorageRef('https://images.unsplash.com/photo-123'), null);
  assert.equal(parseSupabaseStorageRef('https://xyz.supabase.co/storage/v1/object/public/avatars/../etc'), null);

  let fakeNow = 1000;
  let fetchCalls = 0;
  const reverse = createThrottledNominatimReverseGeocoder({
    minIntervalMs: 1100,
    nowFn: () => fakeNow,
    fetchImpl: async () => {
      fetchCalls++;
      return {
        ok: true,
        json: async () => ({ address: { suburb: 'Madhapur', road: 'Main Rd', city: 'Hyderabad' } }),
      };
    },
  });

  const first = await reverse(17.44, 78.39);
  assert.match(first.addressApprox, /Madhapur/);
  // Cached coordinate does not hit network again
  const cached = await reverse(17.44, 78.39);
  assert.equal(cached.addressApprox, first.addressApprox);
  assert.equal(fetchCalls, 1);

  // Rapid different lookup within 1100ms is throttled
  fakeNow = 1200;
  await assert.rejects(() => reverse(17.55, 78.49), /rate limit/i);

  // After interval passes, succeeds cleanly
  fakeNow = 2500;
  const second = await reverse(17.55, 78.49);
  assert.match(second.addressApprox, /Madhapur/);
  assert.equal(fetchCalls, 2);
});

test('Final Security: SignedUrlCacheStore evicts expired signed URLs and refreshes cleanly', () => {
  const cache = new SignedUrlCacheStore();
  cache.set('food-listing-images:u1/meal.jpg', 'https://signed.example.com/1?token=abc', 1000, 10000);
  assert.equal(
    cache.getValid('food-listing-images:u1/meal.jpg', 10500),
    'https://signed.example.com/1?token=abc'
  );
  // Past expiry -> must return null and evict entry
  assert.equal(cache.getValid('food-listing-images:u1/meal.jpg', 11000), null);
  assert.equal(cache.getValid('food-listing-images:u1/meal.jpg', 10500), null);
});

test('Final Security: Storage cleanup deletes paginated/nested objects before DB deletion and supports retry on partial failure', async () => {
  const bucketFiles = {
    'food-listing-images': [
      ...Array.from({ length: 105 }, (_, i) => `u1/photo_${i}.jpg`),
      'u1/nested/extra.jpg',
    ],
    avatars: ['u1/avatar.png'],
  };
  let failRemoveOnAvatars = true;

  const mockStorageClient = {
    from(bucket) {
      return {
        async list(prefix = '', { limit = 100, offset = 0 } = {}) {
          const all = bucketFiles[bucket] || [];
          const directNames = new Set();
          const nestedFolderNames = new Set();

          for (const pathItem of all) {
            if (!pathItem.startsWith(`${prefix}/`)) continue;
            const rel = pathItem.slice(prefix.length + 1);
            const slashIdx = rel.indexOf('/');
            if (slashIdx === -1) directNames.add(rel);
            else nestedFolderNames.add(rel.slice(0, slashIdx));
          }

          const entries = [
            ...[...nestedFolderNames].map((name) => ({ name, id: null, metadata: null })),
            ...[...directNames].map((name) => ({ name, id: name, metadata: { size: 123 } })),
          ];
          return { data: entries.slice(offset, offset + limit), error: null };
        },
        async remove(paths) {
          if (bucket === 'avatars' && failRemoveOnAvatars) {
            return { data: null, error: { message: 'Simulated transient Storage network error' } };
          }
          bucketFiles[bucket] = bucketFiles[bucket].filter((p) => !paths.includes(p));
          return { data: paths, error: null };
        },
      };
    },
  };

  // Partial failure on avatars aborts cleanly so account deletion won't orphan storage files
  await assert.rejects(
    () => purgeUserStorageObjects('u1', mockStorageClient),
    /Unable to clean up uploaded files before account deletion/i
  );
  assert.equal(bucketFiles['food-listing-images'].length, 0);
  assert.equal(bucketFiles.avatars.length, 1);

  // Retry succeeds cleanly once transient error resolves
  failRemoveOnAvatars = false;
  const retryDeleted = await purgeUserStorageObjects('u1', mockStorageClient);
  assert.equal(retryDeleted, 1);
  assert.equal(bucketFiles.avatars.length, 0);

  // Verify useAuth.ts runs can_delete_my_account -> purgeUserStorageObjects -> delete_my_account in order
  const useAuthSrc = fs.readFileSync(path.join(root, 'src/features/auth/hooks/useAuth.ts'), 'utf8');
  const preIdx = useAuthSrc.indexOf('can_delete_my_account');
  const purgeIdx = useAuthSrc.indexOf('purgeUserStorageObjects(');
  const rpcIdx = useAuthSrc.indexOf("rpc('delete_my_account')");
  assert.ok(preIdx > 0 && purgeIdx > preIdx && rpcIdx > purgeIdx);
});

test('Final Security: Every listing and avatar image surface routes through StorageImage or Avatar signed-URL resolvers', () => {
  for (const file of [
    'src/features/listings/components/ListingCard.tsx',
    'app/listing/[id].tsx',
    'app/(tabs)/create.tsx',
  ]) {
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(src, /StorageImage/, `${file} must render images via StorageImage`);
  }
  const avatarSrc = fs.readFileSync(path.join(root, 'src/components/ui/Avatar.tsx'), 'utf8');
  assert.match(avatarSrc, /useResolvedStorageUrl/);
});
