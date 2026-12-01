# Security Remaining Risks & Accepted Limitations — FoodShare (Annamithra)

This document records all **known platform-plan limitations**, **incomplete operational/backup/QA surfaces**, and **intentional trade-offs** on branch `main`.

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

3. **Vercel Production Live (`PASS`) & Hobby Plan Restriction (`NOTE`)**
   - Project `vuppalakomalnath-archs-projects/annamithra-foodshare` (`prj_IoqmaqrjIy2jLPDjOBzjCw2qVlJf`) is live on Production `https://annamithra-foodshare.vercel.app` (`dpl_3D5i2vdADyZzDPcd2yrRcJMpuGzS`) with the verified `app/auth/callback.tsx` URL-scrub fix, CSP/security headers, and live Chrome verification complete. Manual CLI deploys used (owner skipped `npx vercel git connect`).
   - **Vercel Hobby License Constraint:** Owner confirmed **Vercel Hobby**, which is restricted to personal, non-commercial use. Upgrade to **Vercel Pro** (or another commercial host) before commercial operation.
   - **Owner Supabase Free-Plan Risk Acceptance:** Owner accepted the current Supabase Free-plan limitations (`auth_leaked_password_protection` disabled, `pitr_enabled: false`, `public`-only backups) for initial launch.

4. **EAS Android `.aab` Complete, Emulator & Physical-Device QA (`NOT TESTED`)**
   - EAS project `@vuppalakomalnath1/food-share` (`c51c9f1a-5c78-4709-a53d-7222fcaf41c2`) is linked and Production `.aab` build `07688528-89eb-430f-acc6-cac793c91736` (`https://expo.dev/artifacts/eas/bGqasSJQ-IqawoQAjChGttC_-1kgB85hvsIZag0SqoY.aab`) finished with remote keystore `sK7TviYAld`.
   - Android SDK (`adb`, `emulator`, `sdkmanager`, `android`), JDK, and physical devices are absent locally (`NOT TESTED` for emulator and `A-01..A-12` / `I-01..I-12` hardware QA). Run Android emulator / hardware tests before submitting the `.aab` to Google Play.

5. **Code, Dependency & Git History Findings Investigated**
   - **Historical Commits `72dbfe2` & `4b0436a` (`'FoodShare123!'`):** Confirmed via `git grep` to be removed dev-only UI quick-switcher test credentials (`donor@foodshare.local`, `receiver@foodshare.local` + unit test strings). Hosted `auth.users` currently has `2` users and **`0` `%@foodshare.local` accounts**. Rotate any account that manually used `'FoodShare123!'`; keep Git history unchanged unless owner approves `git filter-repo` after verified backup.
   - **Legacy Exact Columns (`food_listings.address_exact`, `exact_location`):** `1` row preserved in `food_listing_private_locations`; `anon`/`authenticated` `SELECT`/`INSERT`/`UPDATE` grants = `0`. Retain until owner retention sign-off.
   - **`5` Moderate `npm audit` Advisories (`0` High, `0` Critical):** `minimatch` via `@expo/fingerprint` -> `expo` (`fixAvailable` proposes breaking major downgrade `expo@52.0.49`) and dev-only `@expo/ngrok` -> `uuid` (`fixAvailable: false`). Kept SDK 58 pinned.
   - **`6` Expo SDK 58 Notices (`expo-doctor`):** `react-native-webview` (`13.17.0` vs `14.0.1`), `expo` (`58.0.26` vs `~58.1.0`), `expo-crypto`, `expo-location`, `expo-router`, `react-native-svg` kept stable to avoid breaking changes.
   - **ESLint (`0` errors, `3` warnings):** Reduced from `10` -> `3` intentional hook `exhaustive-deps` warnings (`app/auth/callback.tsx:166`, `OpenStreetMapView.tsx:25,49`).
   - **Docker SQL Suites:** Docker Desktop pipe (`//./pipe/dockerDesktopLinuxEngine`) offline locally (`NOT TESTED` after final UI edits; DB migrations unchanged and verified `68/68` live on hosted `exxkobaplttxxjoommoo`).
