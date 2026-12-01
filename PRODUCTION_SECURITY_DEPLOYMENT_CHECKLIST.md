# Production Security Deployment Checklist — FoodShare (Annamithra)

Hosted Supabase backend (`exxkobaplttxxjoommoo`, Free Plan) migrations `20261128000003`–`20261129000003` are applied and verified live (`68/68` E2E, `14/14` redirect checks). Complete the remaining Vercel, EAS Android, Auth, and QA checklist items before public launch.

---

## 1. Backup Scope & Recovery Checks

- [x] Captured `public` schema (`pre_migration_public_schema.sql`), `public` data (`pre_migration_public_data.sql`), and Storage/Realtime JSON metadata (`pre_migration_metadata.json`) into gitignored `supabase/.temp/backups/`.
- [ ] **Full Restorable Backup Coverage:** Note those 3 files cover `public` only (not `auth.*`, `storage.*` DDL/objects, `supabase_realtime` publication DDL, extensions, or Dashboard Auth/SMTP config; `pitr_enabled: false` on Free plan). Capture full `auth` + `storage` export or upgrade to Supabase Pro PITR before opening public signups.

## 2. Hosted Supabase Migrations & Legacy Retention

- [x] Applied `20261128000003`, `20261129000001`, `20261129000002`, `20261129000003` atomically and recorded in `supabase_migrations.schema_migrations`.
- [x] Verified listing `3a866b75-...` preserved (`private_loc_count=1`, `preserved_match=1`, `approx_equals_exact_now=0`), private Storage buckets (`public = false`, `5242880` bytes, JPEG/PNG/WebP), and `supabase_realtime` (`["messages", "notifications"]` only).
- [ ] **Owner Retention Sign-Off:** Keep legacy `food_listings.address_exact` / `exact_location` (zero client privileges) until retention assessment and owner approval.

## 3. Supabase Auth & Free Plan Limitations

- [x] Verified `auth.email.enable_confirmations = true`, SMTP (`smtp.gmail.com:587`, sender `Annamithra`), `site_url = foodshare://auth/callback`, `additional_redirect_urls` (`23` patterns covering Web/Vercel/Netlify/Expo/Standalone, tested `14/14` live), and `0` `@foodshare.local` users in `auth.users`.
- [ ] **Known Free Plan Limitation (`auth_leaked_password_protection`):** Leaked-password protection is unavailable on Supabase Free. Accept documented residual risk for initial testing or upgrade to Supabase Pro before broad launch.
- [ ] **Admin Assignment:** Inspect `SELECT id FROM public.profiles WHERE is_admin = true;` (`0` currently) and grant authorized moderators via `admin_set_profile_admin_status()`.

## 4. Vercel Web Deployment (`Framework: Other`, `npx expo export --platform web`, `dist`)

- [x] Built `dist/` locally (`0` secret patterns) and verified local HTTP SPA rewrites + security headers (`vercel.json` & `public/_headers`).
- [x] Linked Vercel project `vuppalakomalnath-archs-projects/annamithra-foodshare` (`prj_IoqmaqrjIy2jLPDjOBzjCw2qVlJf`), configured public `EXPO_PUBLIC_SUPABASE_URL` & `EXPO_PUBLIC_SUPABASE_ANON_KEY`, deployed Preview (`dpl_HZr5kzTycptKun6pQJNqTx7C7bju`) and updated Production (`dpl_3D5i2vdADyZzDPcd2yrRcJMpuGzS` -> `https://annamithra-foodshare.vercel.app`), verified CSP/HSTS/`X-Frame-Options: DENY` headers & `0` secrets, and passed live Chrome verification on `/auth/callback` & core routes.
- [x] **Owner Decisions Recorded:** Owner approved Production promotion, selected **Vercel Hobby** (personal/non-commercial license constraint noted; skipped `npx vercel git connect`), accepted Supabase Free-plan risks, and confirmed Web walkthrough complete.

## 5. Android EAS Build & QA (`com.annamithra.foodshare`)

- [x] Verified `app.json` (`com.annamithra.foodshare`, `versionCode: 1`, `microphonePermission: false`), fixed `adaptiveIcon` paths (`assets/android-icon-*.png`), initialized EAS `@vuppalakomalnath1/food-share` (`c51c9f1a-5c78-4709-a53d-7222fcaf41c2`), configured remote Android keystore (`sK7TviYAld`) & public EAS env vars, and built Production `.aab` (`07688528-89eb-430f-acc6-cac793c91736` -> `https://expo.dev/artifacts/eas/bGqasSJQ-IqawoQAjChGttC_-1kgB85hvsIZag0SqoY.aab`).
- [ ] **Android Emulator / Physical Device QA:** Complete `A-01`..`A-12` in [NATIVE_BUILD_AND_RUNTIME_TESTING.md](./NATIVE_BUILD_AND_RUNTIME_TESTING.md) before Google Play submission (no local Android SDK/emulator or physical hardware currently available).
- [ ] **Post-Launch Code Hygiene Follow-up:** Rotate any manually reused `'FoodShare123!'` credentials and decide whether `git filter-repo` is ever needed for historical commits `72dbfe2` / `4b0436a`.
