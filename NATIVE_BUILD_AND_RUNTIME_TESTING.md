# Native Android & iOS Build, Signing & Runtime Testing Guide

**App Identifiers Configured (`app.json`):**
- App Name: `FoodShare` (`slug: food-share`, `scheme: foodshare`)
- Android Package: `com.annamithra.foodshare` (`versionCode: 1`)
- iOS Bundle Identifier: `com.annamithra.foodshare` (`supportsTablet: true`)
- Expo SDK: `58.0.0` (`newArchEnabled: true`)
- EAS Build Profiles Configured: [eas.json](file:///e:/Food/eas.json) (`development`, `preview` APK, `production` AAB `app-bundle`)

**Current Build & Runtime Environment Status:**
- `npx expo config --type public --json` passed (`Exit 0`), confirming minimal Android permissions (`ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, zero `RECORD_AUDIO`), `adaptiveIcon` pointing to `assets/android-icon-*.png`, and iOS `infoPlist` strings.
- **EAS Project Linkage (`PASS`):** Initialized `@vuppalakomalnath1/food-share` (`extra.eas.projectId = "c51c9f1a-5c78-4709-a53d-7222fcaf41c2"`), configured remote keystore (`sK7TviYAld`), and set public `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, and `EXPO_PUBLIC_WEB_URL=https://annamithra-foodshare.vercel.app` on `preview` & `production`.
- **Android Production `.aab` Builds (`com.annamithra.foodshare` v1.0.0 / `versionCode: 1`):** Prior `.aab` build `07688528-89eb-430f-acc6-cac793c91736` (`https://expo.dev/artifacts/eas/bGqasSJQ-IqawoQAjChGttC_-1kgB85hvsIZag0SqoY.aab`) finished at `4c20c76`; updated `production` `.aab` build `60eb19d7-6073-4d46-9910-46db55cbfd93` queued for commit `4ac205d` (`https://expo.dev/accounts/vuppalakomalnath1/projects/food-share/builds/60eb19d7-6073-4d46-9910-46db55cbfd93`, SDK `58.0.0`, keystore `sK7TviYAld`; rebuilt because `expo-updates` is not installed for OTA JS updates). Not submitted to Google Play.
- **Android Preview `.apk` Build (`67f5421`):** Build `3b8246fb-0edb-4be1-9e84-339a65862d8f` (`preview` internal `.apk`, SDK `58.0.0`) **FINISHED** (`~15m 47s`). Artifact URL: `https://expo.dev/artifacts/eas/8hGxD2ym67SMk3bJiemWyxxl-24vXPShOJsk-PAOg6M.apk` (Build Page: `https://expo.dev/accounts/vuppalakomalnath1/projects/food-share/builds/3b8246fb-0edb-4be1-9e84-339a65862d8f`). *(No extra `.apk` queued for `4ac205d` per owner instruction; preview rebuild can be run later if needed for physical device sideloading.)*
- Mobile session persistence (`Platform.OS !== 'web'`) uses chunked `expo-secure-store` (`src/lib/chunkedStorage.ts`, `src/lib/secureStorage.ts`, `src/lib/supabase.ts`), verified in `npm test`.
- **Android Emulator & Physical Hardware Status:** Android SDK (`adb`, `emulator`, `sdkmanager`), JDK, and physical phones are **NOT present locally** (`NOT TESTED`). Live backend/web checks MUST NOT substitute for emulator/device QA.

---

## 1. Android EAS Linkage, Signing & Build Record

1. Initialized EAS project (`@vuppalakomalnath1/food-share`, `c51c9f1a-5c78-4709-a53d-7222fcaf41c2`) and verified remote keystore (`sK7TviYAld`) without printing signing secrets.
2. Configured EAS env vars (`preview` & `production`): `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_WEB_URL=https://annamithra-foodshare.vercel.app`.
3. Completed initial `.aab` (`07688528-89eb-430f-acc6-cac793c91736`) and queued updated `production` `.aab` build `60eb19d7-6073-4d46-9910-46db55cbfd93` for commit `4ac205d` (`https://expo.dev/accounts/vuppalakomalnath1/projects/food-share/builds/60eb19d7-6073-4d46-9910-46db55cbfd93`). Internal `.apk` (`eas build --platform android --profile preview`) can be built later if sideload testing on a device is requested.
4. Do **not** submit `.aab` to Google Play until `A-01..A-12` pass on hardware/emulator.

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
