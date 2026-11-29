# Production Security Deployment Checklist — FoodShare (Annamithra)

Hosted backend hardening (`20261128000003`–`20261129000003`) has been executed and verified against **`annamithra` (`exxkobaplttxxjoommoo`)**. Complete the remaining Dashboard, Web hosting, EAS native build, and store compliance items below before opening public production traffic.

---

## 1. Pre-Migration Backup & Data Preservation Checks (Remote Supabase)

- [x] Checked remote backup status (`pitr_enabled: false`, `walg_enabled: true`) and captured full logical schema (`pre_migration_public_schema.sql`), data (`pre_migration_public_data.sql`), and Storage/Auth/Realtime metadata (`pre_migration_metadata.json`) into gitignored `supabase/.temp/backups/`.
- [x] Recorded baseline counts on `public.food_listings` (`1` row `3a866b75-1f82-4f52-b324-9a8940f85d87`, both exact columns non-null, `0` partial missing, `0` storage objects, `2` users).
- [x] Audited remote triggers/policies/functions before migration for compatibility.

## 2. Security Migrations Applied & Verified Live (`exxkobaplttxxjoommoo`)

Applied sequentially in explicit transactions (`BEGIN; ... COMMIT;`) and tracked cleanly in `supabase_migrations.schema_migrations`:

1. [x] `supabase/migrations/20261128000003_p0_admin_and_location_security.sql`
2. [x] `supabase/migrations/20261129000001_security_hardening_p1_p3.sql`
3. [x] `supabase/migrations/20261129000002_final_verification_hardening.sql`
4. [x] `supabase/migrations/20261129000003_account_deletion_and_remote_parity.sql`

Post-migration remote database checks verified live:
- [x] Existing listing `3a866b75-...` preserved in `public.food_listing_private_locations` (`private_loc_count = 1`, `preserved_match = 1`).
- [x] `ST_Equals(approximate_location, exact_location) = false` across all rows (`approx_equals_exact_now = 0`).
- [x] RLS enabled on all `10` application tables; `anon`/`authenticated` have `0` grants on `profiles.is_admin`, `profiles.phone`, `claims.handover_otp`, `food_listings.address_exact`, `food_listings.exact_location`, `location_obfuscation_salts`, and `rate_limit_events`.
- [x] `claims` removed from `supabase_realtime` (`supabase_realtime` contains only `messages` and `notifications`).
- [ ] **Owner Sign-Off:** Legacy columns `food_listings.address_exact` / `food_listings.exact_location` remain preserved with client privileges revoked; drop only in a future cleanup migration after retention sign-off.

## 3. Supabase Auth, Credentials & Dashboard Configuration

- [x] Confirmed `/auth/v1/settings`: `external.email = true`, `anonymous_users = false`, `mailer_autoconfirm = false` (email confirmation required).
- [ ] **Enable Leaked Password Protection:** Turn ON **HaveIBeenPwned leaked-password protection** in Supabase Dashboard -> Auth -> Providers / Password Security (still flagged `WARN auth_leaked_password_protection` by MCP `get_advisors`).
- [ ] **Verify Admin Accounts:** Inspect `SELECT id FROM public.profiles WHERE is_admin = true;` via privileged SQL / `service_role` (currently `0` admins) and grant only authorized moderators via `admin_set_profile_admin_status()`.
- [ ] **Audit Seeded Accounts / SMTP / Redirect URLs:** Verify production SMTP provider limits/DKIM/SPF, check `auth.users` for any pre-audit test users (`2` original accounts kept untouched), and confirm **Site URL** + **Redirect URL allowlists** contain only production domains (`https://<prod-domain>/auth/callback`) and `foodshare://auth/callback`.

## 4. Storage, Environment & Hosting Configuration

- [x] Verified live `storage.buckets`: `avatars` and `food-listing-images` both enforce `public = false`, `file_size_limit = 5242880` (`5 MB`), and `allowed_mime_types = ['image/jpeg', 'image/png', 'image/webp']`.
- [x] Verified live against hosted Storage: SVG & `> 5 MB` uploads rejected, cross-folder upload rejected, public URL returns `HTTP 400`, signed URLs enforced by listing/avatar RLS and expiry (`HTTP 400` after TTL).
- [x] Verified exported `dist/` web bundle contains `0` secret/key patterns (`EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` only).
- [ ] **Deploy Web Bundle & Verify Live Headers:** Log into Vercel CLI (`vercel login`) or connect CI/Git integration, set `EXPO_PUBLIC_APP_URL`, deploy `dist/` (`vercel.json`), and verify HTTP response headers (`CSP`, `X-Frame-Options`, `nosniff`, `HSTS`) and `/auth/callback` rewrite live.

## 5. Pre-Launch Functional, Native & Governance Checks

- [x] `npx tsc --noEmit` (`0`), `npm run lint` (`0` errors), `npm test` (`57/57`), `npm audit --json` (`0` high/`0` crit/`5` mod), `npx expo export --platform web` (`0`), and **68/68 live hosted backend E2E assertions** passing against `exxkobaplttxxjoommoo`.
- [ ] Run interactive browser E2E walkthrough on the live deployed web URL (sign-up verification, password reset URL scrub, listing/map, claim/OTP/chat/block, logout draft clear, account deletion).
- [ ] Link EAS project (`extra.eas.projectId`), configure Android Upload Keystore + Apple Developer signing credentials, generate production `.aab` / `.ipa` builds, and execute physical device matrix `A-01`..`A-12` and `I-01`..`I-12` ([NATIVE_BUILD_AND_RUNTIME_TESTING.md](./NATIVE_BUILD_AND_RUNTIME_TESTING.md)).
- [ ] Review Git history scrubbing (`git filter-repo`) if making this repository public (historical commits `72dbfe2` / `4b0436a` previously held `'FoodShare123!'`).
