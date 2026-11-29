# Security Test Evidence — FoodShare (Annamithra)

**Branch:** `security-audit`  
**Workspace:** `e:\Food`  
**Hosted Project:** `annamithra` (`exxkobaplttxxjoommoo`, `https://exxkobaplttxxjoommoo.supabase.co`, Supabase Free Plan)  

---

## 1. Static Type Checking, Linting, Dependency Audit & Web Build

| Check / Command | Latest Observed Result | Observed Details |
|---|---|---|
| `npx tsc --noEmit` | **PASS** (Exit `0`) | `0` TypeScript errors across `app/` and `src/` (`strict: true`) |
| `npm run lint` (`eslint .`) | **PASS** (Exit `0`) | **`0` errors**, **`3` warnings** (reduced from `10` after safely removing `7` unused bindings/imports; remaining `3` are intentional hook `exhaustive-deps` in `app/auth/callback.tsx:162` and `OpenStreetMapView.tsx:25,49`) |
| `npm test` (`node --test tests/unit/*.test.mjs`) | **PASS** (**`57/57`**) | `57` passed, `0` failed, `0` skipped (`491.3 ms`) across `8` unit test files |
| `npm audit --json` | **`0` Critical, `0` High** | `5` moderate advisories (`@expo/fingerprint` -> `minimatch` proposing breaking major downgrade `expo@52.0.49`; dev-only `@expo/ngrok` -> `uuid` with `fixAvailable: false`) |
| `npx expo config --type public --json` | **PASS** (Exit `0`) | Valid SDK `58.0.0` config (`com.annamithra.foodshare`, `ACCESS_COARSE_LOCATION` & `ACCESS_FINE_LOCATION` only, zero `RECORD_AUDIO`); `extra.eas.projectId` currently absent |
| `npx expo export --platform web` & bundle audit | **PASS** (Exit `0`) | Exported `dist/` (`23` JS bundles, `37` assets, `_headers`); `25` `.js/.html/.json` files scanned with **`0` secret matches**; local HTTP server test verified `200` + CSP/`X-Frame-Options: DENY`/`nosniff` + SPA rewrites across `/`, `/auth/callback`, `/listing/:id`, `/claim/:id`, `/chat/:id` |
| `npx expo-doctor` | Advisory (Exit `1`) | `6` non-fatal SDK 58 version mismatch notices (`react-native-webview` `13.17.0` vs `14.0.1`, `expo` `58.0.26` vs `~58.1.0`, `expo-crypto`, `expo-location`, `expo-router`, `react-native-svg`) |

---

## 2. Live Hosted Backend Verification (`exxkobaplttxxjoommoo`)

- **Hosted DB & API Security (`task-2838` — `68/68` `PASS`):** Executed directly against live `https://exxkobaplttxxjoommoo.supabase.co` after applying migrations `20261128000003`–`20261129000003` using disposable test accounts deleted cleanly via Storage purge + `delete_my_account()` (`auth.users=2`, `food_listings=1`, `storage.objects=0` preserved). Covered unconfirmed signup rejection, `refreshSession`, profile `is_admin`/`phone` lockdown, admin escalation denial, `food_listing_private_locations` isolation + `434.7 m` deterministic obfuscation (`1.537 m` delta), invalid `food_type` & inventory tamper rejection, SVG / `>5 MB` / cross-folder upload denial, private Storage bucket denial (`HTTP 400`), signed URL active (`HTTP 200`), `1s` expiry (`HTTP 400`), & cancelled/unattached denial, claim approval unlocking exact address/phone/notification, donor `handover_otp` `SELECT` denial, receiver OTP reveal, wrong-OTP attempt decrement, handover completion, live WebSocket Realtime message delivery & stranger isolation, bidirectional `user_blocks`, report creation & non-admin resolution block, and `approved`-claim deletion guard.
- **Hosted Auth Redirect Allowlist (`task-3007` — `14/14` `PASS`):** Verified live `generateLink` preserves exact `redirect_to` for `http://localhost` (`8081/3000/4173/5173/19006`), `http://127.0.0.1:8081`, `exp://localhost:8081/--/auth/callback`, `exp://127.0.0.1:8081/--/auth/callback`, Expo tunnel (`exp.direct` & `exps://`), `*.vercel.app`, `*.netlify.app`, `*.expo.app`, and `foodshare://auth/callback`. *(Note: Hosted GoTrue unconditionally rejects RFC1918 private LAN IPs `192.168.x.x`.)*
- **Hosted Auth & Baseline Check:** `auth.users`: `total_users = 2`, `demo_domain_users = 0` (`%@foodshare.local`). `auth.email.enable_confirmations = true`, SMTP configured (`smtp.gmail.com:587`), `auth_leaked_password_protection` unavailable on Supabase Free plan.

---

## 3. Items Marked `BLOCKED` or `NOT TESTED`

| Area | Status | Reason / Scope |
|---|---|---|
| Local Docker SQL/PostgREST suites (`run_p0_pg_postgrest_verify.mjs`, `run_full_pg_postgrest_verify.mjs`, `run_final_verification.mjs`) | **NOT TESTED** *(in final pass)* | Docker Desktop daemon pipe (`//./pipe/dockerDesktopLinuxEngine`) offline locally during regression re-run; earlier runs passed `P0_EXIT:0`, `FULL_EXIT:0`, `FINAL_EXIT:0` prior to live hosted execution of identical SQL. |
| Interactive Chrome UI Walkthrough (`dist/` & hosted Auth/UX) | **NOT TESTED** *(blocked earlier)* | Local `chrome_devtools` timed out awaiting `"Allow"` on Chrome remote debugging prompt; browser UI flows await Chrome debugging approval or live Vercel Preview URL. |
| Vercel Preview & Production Deployments | **BLOCKED** | `npx vercel whoami` returned `Logged out`, no `.vercel` link exists in `E:\Food`. Requires owner Vercel login, project verification, and commercial/Hobby plan decision. |
| Android EAS Linkage & `.aab` Production Build | **BLOCKED** | `eas-cli/27.11.0` logged in (`vuppalakomalnath1`), but `app.json` lacks `extra.eas.projectId`. Requires owner confirmation (`vuppalakomalnath1` vs `vuppalakomalnath1s-team`) before running `eas init` + `eas build --platform android --profile production`. |
| Android Emulator & Physical Device QA (`A-01..A-12`, `I-01..I-12`) | **NOT TESTED** | No Android SDK (`adb`, `emulator`, `sdkmanager`), JDK, or physical Android/iOS device is available in this environment. |
