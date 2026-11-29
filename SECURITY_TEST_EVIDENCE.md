# Security Test Evidence — FoodShare (Annamithra)

**Branch:** `security-audit`  
**Workspace:** `e:\Food`  
**Hosted Project:** `annamithra` (`exxkobaplttxxjoommoo`, `https://exxkobaplttxxjoommoo.supabase.co`)  

---

## 1. Static Type Checking, Linting, Dependency Audit & Web Build

| Check / Command | Latest Observed Result | Observed Details |
|---|---|---|
| `npx tsc --noEmit` | Exit `0` | `0` TypeScript errors (`strict: true`, `@/* -> ./src/*`) after `tsconfig.json` deprecation cleanup |
| `npm run lint` (`eslint .`) | Exit `0` | **`0` errors**, `10` non-blocking warnings (`eslint.config.js` / `eslint-config-expo/flat`) |
| `npm test` (`node --test tests/unit/*.test.mjs`) | Exit `0` (**`57/57` PASS**) | `57` passing, `0` failing, `0` skipped, `duration_ms 602.5` across `8` unit test files |
| `npm audit --json` | **`0` Critical, `0` High** | `5` moderate advisories (`@expo/fingerprint`, `@expo/ngrok`, `expo`, `minimatch`, `uuid`) — Zod `4.6.7` resolved high advisory |
| `npx expo config --type public --json` | Exit `0` | Valid SDK `58.0.0` config (`com.annamithra.foodshare`, `ACCESS_COARSE_LOCATION` & `ACCESS_FINE_LOCATION` only, zero `RECORD_AUDIO`) |
| `npx expo export --platform web` | Exit `0` | Exported `dist/` (`23` JS bundles, `37` assets, `index.html`, `favicon.ico`, `metadata.json`); `25` `.js/.html/.json` files scanned with `0` secret matches |
| `npx expo-doctor` | Exit `1` (Non-fatal advisory) | Reports `6` package version mismatches (`react-native-webview` `13.17.0` vs `14.0.1`, `expo` `58.0.26` vs `~58.1.0`, `expo-crypto`, `expo-location`, `expo-router`, `react-native-svg`) |

---

## 2. Live Hosted Backend Verification (`exxkobaplttxxjoommoo` — `68/68` PASS)

Executed against live hosted Supabase Auth, PostgREST, PostgreSQL 17.12, PostGIS, Storage, and Realtime after applying migrations `20261128000003`–`20261129000003` using disposable test accounts that were cleanly deleted afterward (`task-2838`, Exit `0`, **`68/68` PASS**):

- **Baseline Preservation (`baseline_existing_listing_intact`, `clean_teardown_exact_baseline_preserved`):** Pre-existing listing `3a866b75-1f82-4f52-b324-9a8940f85d87` (`status=cancelled`) and original real users (`users=2, listings=1, storage.objects=0`) preserved untouched; `food_listing_private_locations=1`, `preserved_match=1`, `approx_equals_exact_now=0`.
- **Auth Enforcement (`auth_unconfirmed_rejected`, `auth_session_refresh`):** Unconfirmed account rejected with `Email not confirmed`; verified login & `refreshSession()` succeed; public `/auth/v1/settings` verified `external.email=true`, `anonymous_users=false`, `mailer_autoconfirm=false`.
- **Profiles & Admin Privilege Isolation (`6` checks):** Public column `SELECT` works; `stranger` & `anon` queries for `is_admin`/`phone` fail (`permission denied for table profiles`); `get_my_private_profile()` returns caller's private phone & `is_admin=false`; `profiles.update({ is_admin: true })`, user `admin_set_profile_admin_status()`, and `location_obfuscation_salts` access all denied.
- **Storage Private Buckets & Signed URLs (`9` checks):**
  - `storage.buckets` verified live: both `avatars` and `food-listing-images` set to `public = false`, `file_size_limit = 5242880` (`5 MB`), `allowed_mime_types = ["image/jpeg", "image/png", "image/webp"]`.
  - Rejected `image/svg+xml` upload (`mime type image/svg+xml is not supported`), rejected `> 5 MB` upload (`The object exceeded the maximum allowed size`), and rejected cross-user folder upload (`new row violates row-level security policy`).
  - Rejected anonymous public URL downloads on `food-listing-images` and `avatars` (`HTTP 400`).
  - Blocked `stranger` `createSignedUrl` for unattached listing image (`Object not found`) and cancelled listing image, allowed `stranger` `createSignedUrl` for active listing (`HTTP 200`) and authenticated `avatars` (`HTTP 200`), and verified `1s` signed URL rejected after `2.6s` (`HTTP 400`).
- **Location Privacy & Deterministic Obfuscation (`6` checks):** Invalid `food_type` rejected (`Invalid food type.`); nearby `anon` query shows deterministic `434.7m` offset from exact (`delta_m = 1.537m` across same-building listings); legacy exact columns and unapproved `food_listing_private_locations` blocked; direct inventory tamper rejected.
- **Claims, Notifications, OTP, Messaging, Realtime & Blocking (`16` checks):** Pending claim hides exact location; approval unlocks `food_listing_private_locations`, `get_claim_counterpart_phone`, and receiver-only notification; donor direct `handover_otp` `SELECT` blocked; receiver gets 6-digit OTP via `get_claim_handover_otp`; donor confirmation blocked before receiver; wrong OTP decrements attempts (`attempts_remaining=4`); valid OTP completes handover; live WebSocket Supabase Realtime delivers chat message to receiver and isolates stranger; `user_blocks` cuts off phone lookup and new messages; non-admin `resolve_safety_report` rejected (`Unauthorized: platform administrator privileges required.`).
- **Account Deletion & Teardown (`9` checks):** Active `approved` claim blocks `can_delete_my_account` (`allowed: false`) and `delete_my_account` RPC; after claim/listing cleanup + client `storage.remove()` purge, `can_delete_my_account` returns `allowed: true` and `delete_my_account` cleanly removes all 3 disposable test accounts across Auth, profiles, listings, and messages.

---

## 3. Local Docker PostgreSQL 17 + PostGIS + PostgREST Suites Note

- During the current session, Docker Desktop daemon was unavailable (`//./pipe/dockerDesktopLinuxEngine` offline at regression check time), so the local ephemeral Docker scripts (`tests/sql/run_p0_pg_postgrest_verify.mjs`, `run_full_pg_postgrest_verify.mjs`, `run_final_verification.mjs`) were not re-run after hosted deployment.
- Prior to hosted migration execution (with identical SQL migration files), all three Docker suites passed cleanly (`P0_EXIT:0`, `FULL_EXIT:0`, `FINAL_EXIT:0`), and the full hosted PostgreSQL 17.12 + PostGIS + PostgREST + Storage + Realtime verification (`68/68`) ran directly against the live `exxkobaplttxxjoommoo` target after applying those migrations.

---

## 4. Unit Test Breakdown (`tests/unit/*.test.mjs` — `57/57`)

1. `atomic_claim_logic.test.mjs` — `4` pass
2. `auth_redirect.test.mjs` — `13` pass
3. `auth_verification_enforcement.test.mjs` — `11` pass
4. `distance_math.test.mjs` — `2` pass
5. `final_security_verification.test.mjs` — `11` pass (EXIF/GPS/XMP stripping on JPEG/PNG/WebP, `SignedUrlCacheStore`, `purgeUserStorageObjects`, chunked `SecureStore`, UI `StorageImage`/`Avatar` wiring, demo credential purge, draft clear on logout, `safeError`)
6. `p0_security_fixes.test.mjs` — `3` pass (F-01 SQL, F-05 isolation/jitter, F-12 Leaflet XSS/sandbox)
7. `security_hardening_regression.test.mjs` — `7` pass (F-02 recovery isolation, F-03/F-04/F-08/F-10/F-13/F-15/F-16)
8. `supabase_config.test.mjs` & `validation.test.mjs` — `6` pass

---

## 5. Checks Marked BLOCKED / PENDING

1. **Supabase Auth Dashboard Security Controls:** `get_advisors` (`security`) still flags `auth_leaked_password_protection` (`WARN`). Site URL, exact Redirect URL allowlists, and SMTP provider settings cannot be inspected/modified via SQL and require owner verification in Supabase Dashboard.
2. **Production Web Hosting Deployment (`Vercel`):** `npx vercel whoami` returned `Logged out` (`Exit 1`) — `dist/` bundle is built locally, live hosting deployment blocked pending Vercel login/project link.
3. **Live Browser Chrome E2E Replay:** `chrome_devtools` timed out awaiting `"Allow"` on Chrome remote debugging prompt; interactive Chromium UI walkthrough of the exported web bundle remains pending.
4. **EAS Native Production Builds & Physical Device Runtime Verification:** `eas-cli` is logged in as `vuppalakomalnath1`, but `app.json` lacks `extra.eas.projectId` and Android/iOS signing credentials + physical devices (`A-01..A-12`, `I-01..I-12`) are not present locally. See [NATIVE_BUILD_AND_RUNTIME_TESTING.md](./NATIVE_BUILD_AND_RUNTIME_TESTING.md).
