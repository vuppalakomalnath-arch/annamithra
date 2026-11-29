# Security Test Evidence — FoodShare (Annamithra)

**Branch:** `security-audit`  
**Workspace:** `e:\Food`  
**Note on Scope:** All TypeScript, Node unit tests, and Docker Postgres 17 + PostGIS + PostgREST v12 tests below were executed **after the final code and migration edit** (`20261129000002_final_verification_hardening.sql`). Checks that require live cloud infrastructure, native mobile emulators/devices, or live browser interaction outside this local run are explicitly marked **NOT VERIFIED / PENDING**.

---

## 1. Static Type Checking & Configuration

| Command | Result (Post-Final Edit) | Observed Output |
|---|---|---|
| `npx tsc --noEmit` | Exit `0` | Zero TypeScript errors across `app/` and `src/` with `strict: true` |
| `npm run lint` (`eslint .`) | Exit `0` | Configured via `eslint.config.js` (`eslint-config-expo/flat`); **`0` errors**, `10` warnings |
| `npx expo config --type public` | Exit `0` | Valid Expo SDK `58.0.0` config (`com.annamithra.foodshare`, `ACCESS_COARSE_LOCATION` & `ACCESS_FINE_LOCATION` only, zero `RECORD_AUDIO`) |
| `npx expo export --platform web` | Exit `0` | Production bundle exported to `dist/` (`23` web JS bundles + `37` assets + `_headers`) |

---

## 2. Unit & Security Regression Suite (`npm test`)

Command executed: `npm test` (`node --test tests/unit/*.test.mjs`)  
Latest observed result (after final edits, Task `task-2524`): **`tests 54`, `suites 0`, `pass 54`, `fail 0`, `cancelled 0`, `skipped 0`, `todo 0` (`duration_ms 414.3139`, Exit `0`)**

### Test Files Executed (`8` files, `54` tests total)
1. `tests/unit/atomic_claim_logic.test.mjs` — `4` passing tests (atomic reserve, over-claim prevention, dual handover OTP completion, cancellation refund)
2. `tests/unit/auth_redirect.test.mjs` — `13` passing tests (PKCE & implicit/OTP parsing, callback dedup, redirect validation, rate-limit backoff parsing, multi-env redirect resolution, LAN IP detector & Gmail wrapper handling)
3. `tests/unit/auth_verification_enforcement.test.mjs` — `11` passing tests (unverified login rejection, fail-closed missing/whitespace `email_confirmed_at`, session restoration gate, route guards, single-use PKCE dedup, network fail-closed, deferred profile creation)
4. `tests/unit/distance_math.test.mjs` — `2` passing tests (Haversine distance & fuzz boundary math)
5. `tests/unit/final_security_verification.test.mjs` — `8` passing tests:
   - Zero occurrences of `'FoodShare123!'`, `'Quick Testing Switcher'`, `'donor@foodshare.local'`, or `'receiver@foodshare.local'` across all `.ts`/`.tsx` files in `app/` and `src/`.
   - `authStore.ts` and `useAuth.ts` avoid `.from('profiles').select('*')`, use `PUBLIC_PROFILE_COLUMNS` + `get_my_private_profile`, and clear draft store (`useDraftListingStore.getState().clearDraft()`) on sign-out.
   - `useListings.ts` and `useClaims.ts` do not embed `profiles.phone` in direct table queries and fetch counterpart phone strictly via `get_claim_counterpart_phone`.
   - `app/auth/callback.tsx` invokes `scrubWebAuthParams()` in both outcome and catch branches; `app/(tabs)/profile.tsx` and `app/(tabs)/activity.tsx` route errors through `toSafeErrorMessage`.
   - Self-service account deletion (`deleteAccount` / `delete_my_account`) and `app.json` permission hygiene (`microphonePermission: false`).
   - Binary EXIF/GPS/XMP metadata stripping (`stripImageMetadata`, `hasSensitiveImageMetadata`) on synthetic JPEG (`APP1`), PNG (`eXIf`/`tEXt`), and WebP (`EXIF`/`VP8X`).
   - Chunked `expo-secure-store` adapter (`createChunkedSecureStorageAdapter`) >2 KB splitting, legacy `AsyncStorage` migration, and cleanup.
   - Nominatim 1100 ms throttle + cache (`createThrottledNominatimReverseGeocoder`), public street heuristic (`looksLikeExactStreetAddress`), and Storage URL parser (`parseSupabaseStorageRef`).
6. `tests/unit/p0_security_fixes.test.mjs` — `3` passing tests (F-01 SQL checks, F-05 location isolation/jitter checks, F-12 map stored-XSS HTML escaping, DOM `textContent`, iframe sandbox without `allow-same-origin`, `postMessage` origin & payload validation)
7. `tests/unit/security_hardening_regression.test.mjs` — `7` passing tests (F-02 recovery session route block across `_layout`/`listing`/`claim`/`chat`/`moderation`, F-03 login cleanup, F-04 signup/forgot-password enumeration protection, F-08 receiver-first handover UI, F-10/F-13 SVG/size/HTTPS upload & URL rejection, F-15 CSP/`X-Frame-Options`/`nosniff`, F-16 PII log removal & `safeError` DB-leak redaction, `config.toml` `[api] enabled = true`)
8. `tests/unit/supabase_config.test.mjs` + `tests/unit/validation.test.mjs` — `6` passing tests (Supabase placeholder rejection, Auth & Listing Zod schemas)

---

## 3. PostgreSQL 17 + PostGIS + PostgREST v12 Live Database & HTTP Adversarial Evidence

All three Docker verification harnesses ran cleanly in Pass 2 after all edits (`Exit 0`):

### 3.1 `node tests/sql/run_p0_pg_postgrest_verify.mjs` (`PASS2_P0_EXIT:0`)
- Verified pre-P0 vs post-P0 privileges on `public.food_listings` (`0` column/table SELECT/INSERT/UPDATE grants remaining for `address_exact` / `exact_location` to `anon`/`authenticated`).
- Verified `tests/sql/p0_postgres_permissions.test.sql` passed.
- Verified over live PostgREST v12:
  - `anon GET /food_listings?select=id,address_exact` -> HTTP `401`
  - `auth GET /food_listings?select=id,exact_location` -> HTTP `403`
  - `anon GET /food_listings?select=*` -> HTTP `401`
  - `anon GET /food_listings?select=<PUBLIC_LISTING_COLUMNS>` -> HTTP `200` (public columns only)
  - `donor POST /food_listings` & `PATCH /food_listings (address_exact)` -> HTTP `403`
  - `pending/unrelated GET /food_listing_private_locations` -> HTTP `200` (`[]`), `approved/donor` -> HTTP `200` (`1` row)
  - `authenticated POST/PATCH /profiles (is_admin=true)` -> HTTP `403`
  - `anon/auth POST /rpc/admin_set_profile_admin_status` -> HTTP `401`/`403`; `service_role` -> HTTP `200` (`true`)

### 3.2 `node tests/sql/run_full_pg_postgrest_verify.mjs` (`PASS2_FULL_EXIT:0`)
- Applied migrations `20261123000001` through `20261129000001` with seeded unjittered legacy data (proving deterministic legacy coordinate obfuscation backfill).
- Verified `tests/sql/p0_postgres_permissions.test.sql` and `tests/sql/p1_p3_postgres_permissions.test.sql` passed (`F-07` pinned `search_path` check across all `SECURITY DEFINER` procs, deterministic multi-listing coordinates, OTP attempt persistence & lockout, storage path & MIME checks).
- Verified PostgREST v12 HTTP lifecycle: repeated donor listings return identical approximate coordinates distinct from exact coordinates, direct `available_quantity`/`status` tampering rejected, safe listing edit succeeds, donor cannot read `handover_otp` directly or via RPC, receiver-before-donor handover + wrong OTP attempt decrement (`attempts_remaining: 4`) + valid OTP completion succeeds, non-admin report resolution fails while admin succeeds.

### 3.3 `node tests/sql/run_final_verification.mjs` (`FINAL_EXIT:0` — Task `task-2512`)
Applied all **10** migrations (`20261123000001` through `20261129000003_account_deletion_and_remote_parity.sql`) and executed all **3** SQL suites + **10** adversarial HTTP attack cases (`Cases 1–8` SQL incl. `delete_my_account`, report `SET NULL` anonymization, private storage buckets `public = false` + `can_read_listing_storage_object`, and removal of `claims` from `supabase_realtime`, plus `Attack Cases 1–10` HTTP):
- SQL Suites: `p0_postgres_permissions.test.sql` (PASS), `p1_p3_postgres_permissions.test.sql` (PASS), `final_adversarial_security.test.sql` (PASS — `Cases 1–8`).
- Note on Bug Caught During Pass 1: `Case 5b` initially failed (`donor deleted listing with pending report`) because `food_listings` `DELETE` RLS policy ran as invoker against `reports` RLS; fixed by introducing `public.can_delete_food_listing(UUID)` (`SECURITY DEFINER STABLE SET search_path = public`), after which Pass 1 and Pass 2 both passed cleanly.
- PostgREST HTTP Adversarial Cases (`1`–`10`):
  - **Attack Case 1:** `anon` & `authenticated` `/profiles?select=*`, `?select=id,is_admin`, `?is_admin=eq.true&select=id`, `?select=id,phone` all rejected.
  - **Attack Case 2:** Explicit public column profile read omits `is_admin` & `phone`; `/rpc/get_my_private_profile` returns strictly caller's `id`, `is_admin`, `phone`.
  - **Attack Case 3:** Self-elevation via `PATCH /profiles` (`is_admin: true`) & `/rpc/admin_set_profile_admin_status` rejected.
  - **Attack Case 4:** Unauthorized `GET /food_listing_private_locations` returns `[]`.
  - **Attack Case 5:** Concurrent `Promise.all` `/rpc/approve_food_claim` calls on two competing `quantity=2` requests against a `total_quantity=2` listing yield strictly `1` approval and `1` failure (zero over-claim).
  - **Attack Case 6:** `POST /user_blocks` cuts off `GET /messages` (`[]`), `POST /messages` (`rejected`), and `/rpc/get_claim_counterpart_phone` (`null`) for the blocked user.
  - **Attack Case 7:** Direct `POST /notifications`, direct `POST /claims`, `DELETE /reports`, and `DELETE /food_listings` on a pending-reported listing are all blocked.
  - **Attack Cases 8–10:** Malformed UUID (`/food_listings?id=eq.not-a-valid-uuid`) returns clean `4xx` without `5xx`/stack leaks; unauthenticated `/rpc/get_claim_handover_otp` rejected.

---

## 4. Live PostgreSQL Catalog Audit (`task-2219`)

Executed against PostgreSQL 17 after applying all 9 migrations in chronological order:
- **`pg_tables` (`public` schema RLS):** `claims=true`, `food_listing_private_locations=true`, `food_listings=true`, `location_obfuscation_salts=true`, `messages=true`, `notifications=true`, `profiles=true`, `rate_limit_events=true`, `reports=true`, `user_blocks=true` (`spatial_ref_sys=false`, expected PostGIS reference table).
- **`pg_proc` (`SECURITY DEFINER` & `search_path`):** Every user-defined `SECURITY DEFINER` function in `public` has a pinned `search_path` (`public`, `public, extensions`, or `public, auth`). Sensitive admin/helper functions (`admin_set_profile_admin_status`, `enforce_rate_limit`, `generate_secure_handover_otp`, `handle_new_user`) have `anon=false|auth=false`.
- **`storage.buckets`:** `food-listing-images` and `avatars` both `public=true`, `file_size_limit=5242880` (5 MB), `allowed_mime_types=image/jpeg,image/png,image/webp`.

---

## 5. Dependency, Secrets & Git History Audit

- **`npm audit --json`:** `5` total advisories (`0` critical, `0` high after upgrading `zod` to `4.6.7`; `5` moderate across `@expo/fingerprint`, `@expo/ngrok`, `expo`, `minimatch`, `uuid`).
- **Environment Files:** `.env` is ignored by `.gitignore` and never committed in all `11` Git commits (`a4fafd6`..`38adc26`). `.env` contains strictly `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`. No `supabase/functions/` directory exists in the repository.
- **Git History Check:** Commit `72dbfe2` and `4b0436a` historically contained `'FoodShare123!'` in `app/(auth)/login.tsx` and `app/(tabs)/profile.tsx` (now removed from the working tree across all files).

---

## 6. Checks Explicitly Marked NOT VERIFIED / PENDING

1. **Remote Supabase Migration Execution (`exxkobaplttxxjoommoo`)** — Remote database was **inspected read-only** via connected Supabase MCP (`list_projects`, `list_migrations`, `list_tables`, `list_extensions`, `list_edge_functions`, `get_advisors`, `execute_sql`); migration execution awaits explicit user approval (`apply_migration`). See [REMOTE_SUPABASE_AUDIT_AND_MIGRATION_PLAN.md](./REMOTE_SUPABASE_AUDIT_AND_MIGRATION_PLAN.md).
2. **Remote Supabase Auth, SMTP, Site URL & Redirect URL Dashboard Settings** — Auth GoTrue settings cannot be read via MCP SQL/metadata tools (`[WARN] auth_leaked_password_protection` observed via `get_advisors`); operator verification in Dashboard required.
3. **Production Web Deployment (`Vercel`) & Live Hosted E2E Tests** — Local `npx expo export --platform web` succeeded (`dist/`), deployment awaits explicit user approval.
4. **Live Chrome DevTools Verification of Exported `dist/` Build (`http://127.0.0.1:4173`)** — Attempted via `browser` subagent (`a005d4cd-9053-4acd-aeef-7b2c3cf9405e`), **timed out after 1m0s** awaiting user `"Allow"` on Chrome's `"Allow remote debugging?"` dialog (`chrome://inspect/#remote-debugging`). Not retried; pending user approval in Chrome.
5. **Physical Android & iOS Device Runtime Verification** — Not executed locally (`adb`, `eas`, `java`, and physical devices absent). Complete matrix prepared in [NATIVE_BUILD_AND_RUNTIME_TESTING.md](./NATIVE_BUILD_AND_RUNTIME_TESTING.md).
