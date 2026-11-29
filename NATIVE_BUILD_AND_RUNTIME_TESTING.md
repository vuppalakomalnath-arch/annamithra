# Native Android & iOS Build, Signing & Runtime Testing Guide

**App Identifiers Configured (`app.json`):**
- App Name: `FoodShare` (`slug: food-share`, `scheme: foodshare`)
- Android Package: `com.annamithra.foodshare` (`versionCode: 1`)
- iOS Bundle Identifier: `com.annamithra.foodshare` (`supportsTablet: true`)
- Expo SDK: `58.0.0` (`newArchEnabled: true`)
- EAS Build Profiles Configured: [eas.json](file:///e:/Food/eas.json) (`development`, `preview` APK, `production` AAB `app-bundle`)

**Current Build & Runtime Environment Status:**
- `npx expo config --type public --json` passed (`Exit 0`), confirming minimal Android permissions (`ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, zero `RECORD_AUDIO`) and iOS `infoPlist` strings.
- `eas-cli/27.11.0` is authenticated as `vuppalakomalnath1` (accounts: `vuppalakomalnath1`, `vuppalakomalnath1s-team`), **however `app.json` lacks `extra.eas.projectId`** (`eas project:info` fails). **Awaiting owner confirmation** of target Expo account/project before creating or linking an EAS project (`eas init`), configuring upload keystore, and building `.aab`.
- Mobile session persistence (`Platform.OS !== 'web'`) uses chunked `expo-secure-store` (`src/lib/chunkedStorage.ts`, `src/lib/secureStorage.ts`, `src/lib/supabase.ts`), verified in `npm test`.
- **Android Emulator & Physical Hardware Status:** Android SDK (`adb`, `emulator`, `sdkmanager`), JDK, and physical phones are **NOT present locally** (`NOT TESTED`). Live backend/web checks MUST NOT substitute for emulator/device QA.

---

## 1. Android EAS Linkage, Signing & Build Sequence (Run After Owner Confirmation)

1. Confirm target Expo account (`vuppalakomalnath1` or `vuppalakomalnath1s-team`) and initialize/link project:
   ```bash
   eas init --account <confirmed-account>
   ```
2. Verify resulting `extra.eas.projectId` in `app.json` and configure public EAS env vars:
   - `EXPO_PUBLIC_SUPABASE_URL=https://exxkobaplttxxjoommoo.supabase.co`
   - `EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon-publishable-key>`
   - `EXPO_PUBLIC_WEB_URL=https://<deployed-web-domain>`
3. Inspect/configure Android upload keystore (`eas credentials -p android`) — preserve existing keystore if present; never print signing secrets.
4. Build internal APK (`preview`) and Play Store AAB (`production`):
   ```bash
   eas build --platform android --profile preview
   eas build --platform android --profile production
   ```
5. Record build ID, build URL, signing status, and artifact link. Do **not** submit to Google Play until hardware QA passes.

---

## 2. Android Emulator & Physical Device Test Matrix (`com.annamithra.foodshare`)

> Keep all rows `NOT TESTED` / `PENDING` until executed on an Android emulator and physical Android hardware against `exxkobaplttxxjoommoo`.

- Device / Emulator Model / OS Version / Build ID: `_TBD_`

| # | Test Scenario | Emulator Result | Physical Device Result | Observed Notes |
|---|---|---|---|---|
| A-01 | Clean install & cold launch | **NOT TESTED** | **NOT TESTED** | Verify splash screen, zero startup crash, valid config state. |
| A-02 | Signup + email confirmation deep link (`foodshare://auth/callback`) | **NOT TESTED** | **NOT TESTED** | Confirm unverified session blocked; verified link opens app cleanly. |
| A-03 | Login, app kill/restart session persistence & logout | **NOT TESTED** | **NOT TESTED** | Relaunch persistence; logout clears `SecureStore` & `@foodshare_listing_draft`. |
| A-04 | Native `expo-secure-store` Keystore check | **NOT TESTED** | **NOT TESTED** | Confirm chunked `SecureStore` persistence & legacy migration. |
| A-05 | Location & photo/camera permissions | **NOT TESTED** | **NOT TESTED** | Verify allow/deny flows and absence of `RECORD_AUDIO` prompt. |
| A-06 | Create listing + EXIF-stripped image upload (< 5 MB & > 5 MB error) | **NOT TESTED** | **NOT TESTED** | Verify upload to private `food-listing-images/<uid>/...` and signed URL rendering. |
| A-07 | Map (`OpenStreetMapView`) & approximate location privacy | **NOT TESTED** | **NOT TESTED** | Confirm approximate zone only, safe WebView rendering, marker navigation. |
| A-08 | Claim request -> approve -> receiver confirm -> donor OTP ("Confirm Pickup") | **NOT TESTED** | **NOT TESTED** | Verify receiver OTP, donor OTP input + polling status banner, and completion. |
| A-09 | Claim cancellation, Realtime chat, notifications & blocking | **NOT TESTED** | **NOT TESTED** | Verify message sync, notifications, and `user_blocks` isolation. |
| A-10 | Safety report & admin moderation routes | **NOT TESTED** | **NOT TESTED** | Verify non-admin blocked from `/moderation/admin`. |
| A-11 | Self-service Account Deletion (`Profile -> Delete Account`) | **NOT TESTED** | **NOT TESTED** | Verify active-claim block, Storage purge, Auth deletion, login revocation. |
| A-12 | Background/resume transitions & offline network recovery | **NOT TESTED** | **NOT TESTED** | Confirm airplane-mode error handling, recovery, and crash/logcat check. |

### iOS Physical Device Matrix (`com.annamithra.foodshare`)
- All `I-01`..`I-12` scenarios (`Launch`, `Deep Link`, `SecureStore Keychain`, `Permissions`, `Image Upload`, `Map`, `Handover OTP`, `Realtime/Blocks`, `Reports`, `Deletion`, `Offline`) remain **NOT TESTED** pending Apple Developer credentials, macOS/EAS iOS build, and physical iPhone/iPad testing.
