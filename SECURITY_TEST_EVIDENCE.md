# Security Test Evidence — FoodShare (Annamithra)

**Branch:** `main`  
**Workspace:** `e:\Food`  
**Hosted Project:** `annamithra` (`exxkobaplttxxjoommoo`, `https://exxkobaplttxxjoommoo.supabase.co`, Supabase Free Plan)  

---

## 1. Static Type Checking, Linting, Dependency Audit, Web & EAS Builds

| Check / Command | Latest Observed Result | Observed Details |
|---|---|---|
| `npx tsc --noEmit` | **PASS** (Exit `0`) | `0` TypeScript errors across `app/` and `src/` (`strict: true`) |
| `npm run lint` (`eslint .`) | **PASS** (Exit `0`) | **`0` errors**, **`1` warning** (reduced from `10` -> `3` -> `1` intentional `exhaustive-deps` in `app/auth/callback.tsx:166`) |
| `npm test` (`node --test tests/unit/*.test.mjs`) | **PASS** (**`65/65`**) | `65` passed, `0` failed, `0` skipped (`462.7 ms`) across `9` unit test files (includes `map_india_and_directions.test.mjs`) |
| `npm audit --json` | **`0` Critical, `0` High** | `5` moderate advisories (`@expo/fingerprint` -> `minimatch` proposing breaking major downgrade `expo@52.0.49`; dev-only `@expo/ngrok` -> `uuid` with `fixAvailable: false`) |
| `npx expo config --type public --json` | **PASS** (Exit `0`) | Valid SDK `58.0.0` config (`com.annamithra.foodshare`, `ACCESS_COARSE_LOCATION` & `ACCESS_FINE_LOCATION` only, zero `RECORD_AUDIO`, `extra.eas.projectId = "c51c9f1a-5c78-4709-a53d-7222fcaf41c2"`, `adaptiveIcon` pointed to `assets/android-icon-*.png`) |
| `npx expo export --platform web` & bundle audit | **PASS** (Exit `0`) | Exported `dist/` (`23` JS bundles, `37` assets, `favicon.ico`, `index.html`, `metadata.json`); scanned deployed Vercel bundles with **`0` secret matches** (`sb_secret_` prefix check inside `@supabase/supabase-js` SDK & `smtp.gmail.com` troubleshooting text only) |
| Vercel Production (`dpl_As2ynbuCBMGBEoLmWhGDprv3xrhf`, commit `4ac205d`) | **PASS** (Exit `0`) | Live Production `https://annamithra-foodshare.vercel.app` `READY`; verified `HTTP 200` across `7` routes (`/`, `/auth/callback?code=test`, `/listing/...`, `/claim/test`, `/chat/test`, `/moderation/admin`, `/login`), updated CSP (`tiles.openfreemap.org`, `basemaps.cartocdn.com`, `worker-src 'self' blob:`) / `X-Frame-Options: DENY` / `nosniff`, `20.5937`/`78.9629`/`tiles.openfreemap.org` in `entry-7fac3ae0d93ca032ff20e33715745c6e.js`, `Get Directions` in `[id]-b8e02e6b0211f2b25e8ae60798baf5cd.js`, `0` `tile.openstreetmap.fr` references, and `0` secrets. |
| Chrome Interactive UI Verification (`browser` subagents `861ecc38`, `fe0c2422`, `8389a09b`, `d5cc751e`) | **PASS** | Live `https://annamithra-foodshare.vercel.app`: verified on `dpl_As2ynbuCBMGBEoLmWhGDprv3xrhf` (`d5cc751e`) across `/`, `/login`, and `/auth/callback?error=...` with `0` console errors, `0` failed requests (`10/10`, `8/8`, `9/9` HTTP `200`/`304`), zero demo login buttons, and clean URL scrub (`window.location.search === ""` and `hash === ""`). |
| EAS Android `.aab` Production Builds (`07688528` & `60eb19d7-6073-4d46-9910-46db55cbfd93`) | **PASS** (`FINISHED` / `IN_QUEUE`) | `@vuppalakomalnath1/food-share`, `production` profile (`app-bundle`), `com.annamithra.foodshare`, SDK `58.0.0`, remote keystore `sK7TviYAld`; prior build `07688528` finished (`4c20c76`), and updated build `60eb19d7-6073-4d46-9910-46db55cbfd93` queued on `4ac205d` (`https://expo.dev/accounts/vuppalakomalnath1/projects/food-share/builds/60eb19d7-6073-4d46-9910-46db55cbfd93`). |
| `npx expo-doctor` | Advisory (Exit `1`) | `6` non-fatal SDK 58 version mismatch notices (`react-native-webview` `13.17.0` vs `14.0.1`, `expo` `58.0.26` vs `~58.1.0`, `expo-crypto`, `expo-location`, `expo-router`, `react-native-svg`) |

---

## 2. Live Hosted Backend Verification (`exxkobaplttxxjoommoo`)

- **Hosted DB & API Security (`task-2838` — `68/68` `PASS`):** Executed directly against live `https://exxkobaplttxxjoommoo.supabase.co` after applying migrations `20261128000003`–`20261129000003` using disposable test accounts deleted cleanly via Storage purge + `delete_my_account()` (`auth.users=2`, `food_listings=1`, `storage.objects=0` preserved). Covered unconfirmed signup rejection, `refreshSession`, profile `is_admin`/`phone` lockdown, admin escalation denial, `food_listing_private_locations` isolation + `434.7 m` deterministic obfuscation (`1.537 m` delta), invalid `food_type` & inventory tamper rejection, SVG / `>5 MB` / cross-folder upload denial, private Storage bucket denial (`HTTP 400`), signed URL active (`HTTP 200`), `1s` expiry (`HTTP 400`), & cancelled/unattached denial, claim approval unlocking exact address/phone/notification, donor `handover_otp` `SELECT` denial, receiver OTP reveal, wrong-OTP attempt decrement, handover completion, live WebSocket Realtime message delivery & stranger isolation, bidirectional `user_blocks`, report creation & non-admin resolution block, and `approved`-claim deletion guard.
- **Hosted Auth Redirect Allowlist (`task-3007` — `14/14` `PASS`):** Verified live `generateLink` preserves exact `redirect_to` for `http://localhost` (`8081/3000/4173/5173/19006`), `http://127.0.0.1:8081`, `exp://localhost:8081/--/auth/callback`, `exp://127.0.0.1:8081/--/auth/callback`, Expo tunnel (`exp.direct` & `exps://`), `*.vercel.app`, `*.netlify.app`, `*.expo.app`, and `foodshare://auth/callback`. *(Note: Hosted GoTrue unconditionally rejects RFC1918 private LAN IPs `192.168.x.x`.)*
- **Hosted Exact-Location Privacy & Directions E2E (`task-3567` — `ALL_PASS`):** Executed directly against live `exxkobaplttxxjoommoo` using `3` disposable test accounts (`donor`, `receiver`, `stranger`) cleaned cleanly via `cancel_food_listing` + `delete_my_account()` (`baseline preserved`). Verified India coordinates (`17.440125, 78.348915`) obfuscated on `get_nearby_food_listings`, zero rows from `food_listing_private_locations` for `anon`, `stranger`, `pending`, and `rejected` claimants, valid `EWKB` decoding to exact donor GPS solely for `approved` claimant, and immediate revocation back to `null` upon `cancel_food_claim`.
- **Chrome India Map & CSP Verification (`browser` subagent `affe0d01`):** Verified updated `buildSafeLeafletHtml` under exact `vercel.json` CSP (`http://127.0.0.1:4173/__map_harness` & `?gps=1`): `0` console/CSP errors, `0` failed HTTP requests (`91/91` & `22/22` `200`), `https://tiles.openfreemap.org` vector tiles active (`0` `osmfr` requests), India overview + HITEC City zoom, `🍚`/`🥦`/`🥪` emoji markers + blue GPS dot rendered, popup (`307 m away` + `View & Claim`) & `SELECT`/`VIEWPORT` `postMessage` verified.
- **Hosted Auth & Baseline Check:** `auth.users`: `total_users = 2`, `demo_domain_users = 0` (`%@foodshare.local`). `auth.email.enable_confirmations = true`, SMTP configured (`smtp.gmail.com:587`), `auth_leaked_password_protection` unavailable on Supabase Free plan.

---

## 3. Items Marked `BLOCKED` or `NOT TESTED`

| Area | Status | Reason / Scope |
|---|---|---|
| Local Docker SQL/PostgREST suites (`run_p0_pg_postgrest_verify.mjs`, `run_full_pg_postgrest_verify.mjs`, `run_final_verification.mjs`) | **NOT TESTED** *(in final pass)* | Docker Desktop daemon pipe (`//./pipe/dockerDesktopLinuxEngine`) offline locally during regression re-run; earlier runs passed `P0_EXIT:0`, `FULL_EXIT:0`, `FINAL_EXIT:0` prior to live hosted execution of identical SQL. |
| Android Emulator & Physical Device QA (`A-01..A-12`, `I-01..I-12`) | **NOT TESTED** | No Android SDK (`adb`, `emulator`, `sdkmanager`, `android`), JDK, or physical Android/iOS device is available in this environment (`07688528-89eb-430f-acc6-cac793c91736` `.aab` built cleanly in EAS cloud). |
