# Security Remaining Risks & Accepted Limitations — FoodShare (Annamithra)

This document records all **remaining operational gaps**, **unverified runtime surfaces**, and **intentional architectural trade-offs** on branch `security-audit` after deploying migrations `20261128000003`–`20261129000003` to hosted Supabase `exxkobaplttxxjoommoo`.

---

## 1. Remaining Operational & Platform Gaps Before Full Public Launch

1. **Supabase Auth Dashboard Leaked Password Protection & Dashboard-Only Settings (`WARN`)**
   - `get_advisors` (`security`) continues to report `auth_leaked_password_protection` disabled on hosted `exxkobaplttxxjoommoo`. Enable HaveIBeenPwned password checks in **Supabase Dashboard -> Authentication -> Providers / Password Security**.
   - Public `/auth/v1/settings` verified `mailer_autoconfirm = false`, `external.email = true`, and `anonymous_users = false`, while custom SMTP health, exact Site URL, and exact Redirect URL allowlists are not editable or readable via SQL and must be verified by the owner in Dashboard before public release.

2. **Web Hosting Deployment & Interactive Browser Verification (`BLOCKED`)**
   - `npx expo export --platform web` produced a clean `dist/` bundle (`0` secret patterns across `25` files), **but** `npx vercel whoami` is `Logged out` (`Exit 1`) and Chrome DevTools automation previously timed out awaiting remote debugging consent. Live deployed Web UI headers (`vercel.json` / `public/_headers`) and interactive Chromium walkthrough remain unverified on the live host.

3. **EAS Project Configuration, Store Signing & Physical Mobile Hardware (`BLOCKED / PENDING HARDWARE`)**
   - `eas-cli` is logged in as `vuppalakomalnath1`, but `app.json` has no `extra.eas.projectId`, preventing non-interactive EAS builds until initialized (`eas init`) and paired with Android Upload Keystore / Apple Developer certificates.
   - Physical Android (`com.annamithra.foodshare`) & iOS (`com.annamithra.foodshare`) hardware verification (`A-01..A-12`, `I-01..I-12`, real device Keystore/Keychain `SecureStore`, camera/gallery EXIF handling, deep links) remains **PENDING physical hardware**.

4. **Remaining Moderate `npm audit` Advisories & Expo Doctor Package Versions**
   - `npm audit --json`: **`0` critical, `0` high**, **`5` moderate** (`@expo/fingerprint`, `@expo/ngrok`, `expo`, `minimatch`, `uuid`) — Zod `4.6.7` resolved the high advisory.
   - `npx expo-doctor` notes `6` package version mismatches relative to Expo SDK 58 (`react-native-webview` `13.17.0` vs `14.0.1`, `expo` `58.0.26` vs `~58.1.0`, `expo-crypto`, `expo-location`, `expo-router`, `react-native-svg`).

5. **Historical Git Commits & Legacy Columns**
   - Old demo credential `'FoodShare123!'` is purged from all current files (`app/` and `src/` verified via unit tests), but still exists in historical commits `72dbfe2` / `4b0436a`; rewrite Git history (`git filter-repo`) if making the repo public.
   - Legacy `food_listings.address_exact` & `exact_location` columns remain in PostgreSQL (with `SELECT`/`INSERT`/`UPDATE` revoked from `PUBLIC`/`anon`/`authenticated`) for owner retention safety until a later cleanup migration.

---

## 2. Accepted Technical & Architectural Trade-Offs

6. **Public Discovery & Active Listing Signed Media**
   - Public discovery exposes active listing summaries, deterministic grid-obfuscated coordinates (~`200–450 m`), and safe profile fields (`id`, `full_name`, `avatar_url`, `user_type`, `bio`). While `food-listing-images` & `avatars` are private (`public = false`) and cancelled/unattached listing photos fail `createSignedUrl` for third parties, an active listing's images remain signable during its `active` window.
   - Web browser sessions persist in `window.localStorage` (`webSafeStorage` in `src/lib/secureStorage.ts`) per Expo Web browser storage design, whereas native iOS/Android sessions use chunked `expo-secure-store` (`Keychain` / `Keystore`).

7. **Donor-Entered Free Text & Client Reverse Geocoding**
   - Deterministic cell obfuscation prevents coordinate triangulation, and `create.tsx` warns if `addressApprox` matches street/building patterns (`looksLikeExactStreetAddress()`), yet free-text `title` / `description` / `address_approx` still rely on donors not typing apartment/house numbers manually.
   - Reverse geocoding on Web uses rate-limited (`1100 ms`), cached queries to public `nominatim.openstreetmap.org` (`© OpenStreetMap contributors`).

8. **Supabase PostGIS & RPC Security Advisories**
   - Hosted advisors report `rls_disabled_in_public` on PostGIS-owned `public.spatial_ref_sys`, `extension_in_public` on `postgis`, `rls_enabled_no_policy` (`INFO`) on intentionally server-only `location_obfuscation_salts` and `rate_limit_events`, and `0028`/`0029` notices on intentional public/authenticated `SECURITY DEFINER` RPCs (including `get_nearby_food_listings`, `can_read_listing_storage_object`, `is_claim_receiver_for_listing`, all returning fail-closed when `auth.uid()` is null).
