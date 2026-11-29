# Production Security Deployment Checklist — FoodShare (Annamithra)

Complete **all** items in exact order before pointing production traffic to this release.

---

## 1. Pre-Migration Backup & Data Preservation Checks (Remote Supabase)

- [ ] Take a full point-in-time snapshot / logical backup of the remote Supabase PostgreSQL database before applying any migrations.
- [ ] Run pre-migration inspection on `public.food_listings` to record exact baseline counts:
  - Total rows in `public.food_listings`
  - Rows with non-null `address_exact` and `exact_location`
  - Rows missing either exact column
- [ ] Confirm there are no conflicting manual hotfixes or ad-hoc triggers/policies on `profiles`, `food_listings`, `claims`, `messages`, `notifications`, `reports`, or `user_blocks`.

## 2. Apply Security Migrations in Order

Apply the four security migrations (review diff carefully first; none drop legacy `address_exact` or `exact_location` columns destructively):

1. [ ] `supabase/migrations/20261128000003_p0_admin_and_location_security.sql`
2. [ ] `supabase/migrations/20261129000001_security_hardening_p1_p3.sql`
3. [ ] `supabase/migrations/20261129000002_final_verification_hardening.sql`
4. [ ] `supabase/migrations/20261129000003_account_deletion_and_remote_parity.sql`

Post-migration remote database verification queries:
- [ ] Verify every row in `public.food_listings` with private coordinates/addresses is present in `public.food_listing_private_locations` (`0` missing rows).
- [ ] Verify `approximate_location` on existing listings differs from `food_listing_private_locations.exact_location` and no public listing row still leaks exact coordinates.
- [ ] Verify `pg_tables` confirms `rowsecurity = true` on all 10 application tables (`profiles`, `food_listings`, `food_listing_private_locations`, `claims`, `messages`, `notifications`, `reports`, `user_blocks`, `location_obfuscation_salts`, `rate_limit_events`).
- [ ] Verify `anon` and `authenticated` have zero `SELECT`/`INSERT`/`UPDATE` privileges on `profiles.is_admin`, `profiles.phone`, `claims.handover_otp`, `food_listings.address_exact`, `food_listings.exact_location`, `location_obfuscation_salts`, and `rate_limit_events`.
- [ ] Do **NOT** drop legacy columns `food_listings.address_exact` / `food_listings.exact_location` until post-migration retention/backup verification is signed off by the project owner.

## 3. Supabase Auth, Credentials & Dashboard Configuration

- [ ] **Rotate/Delete Demo Accounts:** Check `auth.users` for any previously seeded test accounts (e.g., `donor@foodshare.local`, `receiver@foodshare.local`, or accounts created with `'FoodShare123!'`); delete them or rotate their passwords immediately.
- [ ] **Verify Admin Accounts:** Inspect `SELECT id FROM public.profiles WHERE is_admin = true;` via privileged SQL / `service_role`. Revoke any unintended admin flag using `SELECT public.admin_set_profile_admin_status('<user-id>', false);` and grant only authorized moderators using `SELECT public.admin_set_profile_admin_status('<admin-id>', true);`.
- [ ] **Email Confirmation & Recovery Settings:** Confirm "Enable email confirmations" is ON, custom/production SMTP is healthy (no sandbox rate-limit surprises), and Email OTP / PKCE expiry windows are appropriately short.
- [ ] **Site URL & Redirect Allowlist:** Ensure **only** exact production web origins (`https://<prod-domain>/auth/callback`) and production app schemes (`foodshare://auth/callback`) are allowlisted in Supabase Auth Redirect URLs — remove temporary local tunnel/dev URLs before production launch.
- [ ] **Password Policy & Leak Protection:** Enable minimum password strength (>= 8 chars recommended, matched on client & server) and leaked-password protection if available on your Supabase plan.

## 4. Storage, Environment & Hosting Configuration

- [ ] Confirm `storage.buckets` in remote Supabase enforces `public = false` (private buckets), `file_size_limit = 5242880`, and `allowed_mime_types = ['image/jpeg', 'image/png', 'image/webp']` for both `food-listing-images` and `avatars`.
- [ ] Test uploading an invalid MIME file (e.g., `image/svg+xml`) and a file > 5 MB directly against remote Supabase Storage to verify server-side enforcement, and confirm cancelled listing photos fail `createSignedUrl`.
- [ ] Verify production build environment variables contain **only** `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` (never `SUPABASE_SERVICE_ROLE_KEY` or database passwords).
- [ ] Verify web deployment headers (`vercel.json` / `public/_headers`) deliver CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Strict-Transport-Security` in live HTTP response headers and SPA rewrites resolve `/auth/callback`.
- [ ] Ensure `EXPO_PUBLIC_APP_URL` / web deployment origin is configured cleanly for PKCE auth redirects.

## 5. Pre-Launch Functional, Native & Dependency Checks

- [x] `zod` upgraded to `4.6.7` locally (`0` high, `0` critical in `npm audit`); `54/54` unit tests, `npx tsc --noEmit`, and `npm run lint` (`0` errors) passing.
- [ ] Run end-to-end smoke test on live **Web**, **Android**, and **iOS** builds against staging/production (see [STORE_PUBLICATION_CHECKLIST.md](./STORE_PUBLICATION_CHECKLIST.md) and [NATIVE_BUILD_AND_RUNTIME_TESTING.md](./NATIVE_BUILD_AND_RUNTIME_TESTING.md)):
  - Sign up with unverified email -> blocked from tabs/dashboard until email verified.
  - Password reset link -> `/(auth)/reset-password` strictly isolates session until reset completes; check browser URL bar contains no remaining `?code=` / `#access_token=`.
  - Donor creates listing -> receiver discovers only approximate pin -> requests claim -> donor approves -> exact address & OTP & counterpart phone unlock only for approved participant -> OTP fails after wrong guesses -> succeeds after receiver confirmation.
  - Block counterpart -> verify existing chat messages become inaccessible, new chat send fails, phone lookup returns null, and blocked user cannot submit new claims.
  - Sign out on shared web browser -> verify `@foodshare_listing_draft` in `localStorage` is cleared.
- [ ] Review whether Git history scrubbing (`git filter-repo`) is required if this repository will ever become public (due to `'FoodShare123!'` in commits `72dbfe2` / `4b0436a`).
