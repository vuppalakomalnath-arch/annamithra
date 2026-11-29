# Security Remaining Risks & Accepted Limitations — FoodShare (Annamithra)

This document records all **known platform-plan limitations**, **incomplete operational/backup/QA surfaces**, and **intentional trade-offs** on branch `security-audit`.

---

## 1. Known Supabase Free Plan & Auth Limitations

1. **Leaked-Password Protection Unavailable on Supabase Free Plan (`BLOCKED`)**
   - `get_advisors` (`security`) reports `auth_leaked_password_protection` disabled on hosted `exxkobaplttxxjoommoo`.
   - **Plan Constraint:** Compromised password checking (HaveIBeenPwned) requires a paid Supabase plan and is unavailable on the current Free tier; do NOT treat FoodShare as having every recommended Auth protection enabled.
   - **Impact & Mitigation:** Compromised/reused passwords chosen by users are not automatically rejected at signup/password change. Mitigated partially via mandatory email verification (`enable_confirmations = true`), server-side verification checks, recovery-session route lock (`pendingRecovery`), OTP attempt lockout (`5` failures / `15 min`), rate limiting, and RLS.
   - **Verified Hosted Auth Config:** `site_url = "foodshare://auth/callback"`, SMTP enabled (`smtp.gmail.com:587`, sender `Annamithra`), and `23` `additional_redirect_urls` patterns verified `14/14` live (`task-3007`). *(Hosted GoTrue rejects RFC1918 LAN IPs `192.168.x.x` — use `--tunnel` or `localhost`/`127.0.0.1` in Expo Go.)*

---

## 2. Backup Scope & Recovery Gaps

2. **Existing Backup Files Cover `public` Schema/Data Only (`BLOCKED` for Whole-Project Restore)**
   - `supabase/.temp/backups/pre_migration_public_schema.sql` (`37,734` bytes) and `pre_migration_public_data.sql` (`2,189` bytes) cover **`public` schema DDL & rows only**, alongside JSON metadata (`pre_migration_metadata.json`, `274` bytes) listing Storage buckets (`storage_object_count=0`) and Realtime tables.
   - **Missing:** `auth.*` (`auth.users`, `auth.identities`, `auth.sessions`, `auth.users` triggers), `storage.*` DDL/buckets/objects, `supabase_realtime` publication DDL, `supabase_migrations`, extensions (`postgis`, `pgcrypto`), and Dashboard Auth/SMTP config. `pitr_enabled: false` on Free plan. Do **not** treat these files as a complete restorable project backup without exporting `auth`/`storage` and config alongside them.

---

## 3. Hosting, Legal Plan, Mobile Build & QA Gaps

3. **Vercel Authentication & Commercial Plan Restriction (`BLOCKED`)**
   - `npx vercel whoami` returned `Logged out` and `.vercel/` is absent. Preview deployment, live HTTP header verification (`vercel.json`), and production Web deployment await Vercel login and owner approval.
   - **Vercel Hobby License Constraint:** Vercel Hobby is restricted to personal, non-commercial use. If FoodShare / Annamithra is operated commercially or at organizational scale, upgrade to **Vercel Pro** (or another commercial host) before launch.

4. **EAS Project Linkage, Android Signing & Emulator/Device QA (`BLOCKED` / `NOT TESTED`)**
   - `eas-cli/27.11.0` is logged in as `vuppalakomalnath1`, **but `app.json` lacks `extra.eas.projectId`** (awaiting owner confirmation of Expo account `vuppalakomalnath1` vs `vuppalakomalnath1s-team` before running `eas init`, upload keystore setup, and `eas build --platform android --profile production`).
   - Android SDK (`adb`, `emulator`, `sdkmanager`), JDK, and physical devices are absent locally (`NOT TESTED` for emulator and `A-01..A-12` / `I-01..I-12` hardware QA). Interactive Chrome UI replay is also `NOT TESTED` (timed out earlier awaiting remote debugging permission).

5. **Code, Dependency & Git History Findings Investigated**
   - **Historical Commits `72dbfe2` & `4b0436a` (`'FoodShare123!'`):** Confirmed via `git grep` to be removed dev-only UI quick-switcher test credentials (`donor@foodshare.local`, `receiver@foodshare.local` + unit test strings). Hosted `auth.users` currently has `2` users and **`0` `%@foodshare.local` accounts**. Rotate any account that manually used `'FoodShare123!'`; keep Git history unchanged unless owner approves `git filter-repo` after verified backup.
   - **Legacy Exact Columns (`food_listings.address_exact`, `exact_location`):** `1` row preserved in `food_listing_private_locations`; `anon`/`authenticated` `SELECT`/`INSERT`/`UPDATE` grants = `0`. Retain until owner retention sign-off.
   - **`5` Moderate `npm audit` Advisories (`0` High, `0` Critical):** `minimatch` via `@expo/fingerprint` -> `expo` (`fixAvailable` proposes breaking major downgrade `expo@52.0.49`) and dev-only `@expo/ngrok` -> `uuid` (`fixAvailable: false`). Kept SDK 58 pinned.
   - **`6` Expo SDK 58 Notices (`expo-doctor`):** `react-native-webview` (`13.17.0` vs `14.0.1`), `expo` (`58.0.26` vs `~58.1.0`), `expo-crypto`, `expo-location`, `expo-router`, `react-native-svg` kept stable to avoid breaking changes.
   - **ESLint (`0` errors, `3` warnings):** Reduced from `10` -> `3` intentional hook `exhaustive-deps` warnings (`app/auth/callback.tsx:162`, `OpenStreetMapView.tsx:25,49`).
   - **Docker SQL Suites:** Docker Desktop pipe (`//./pipe/dockerDesktopLinuxEngine`) offline locally (`NOT TESTED` after final UI edits; DB migrations unchanged and verified `68/68` live on hosted `exxkobaplttxxjoommoo`).
