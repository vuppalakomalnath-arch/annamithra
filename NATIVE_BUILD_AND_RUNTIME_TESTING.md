# Native Android & iOS Build, Signing & Runtime Testing Guide

**App Identifiers Configured (`app.json`):**
- App Name: `FoodShare` (`slug: food-share`, `scheme: foodshare`)
- Android Package: `com.annamithra.foodshare` (`versionCode: 1`)
- iOS Bundle Identifier: `com.annamithra.foodshare`
- Expo SDK: `58.0.0` (`newArchEnabled: true`)
- EAS Build Profiles Configured: [eas.json](file:///e:/Food/eas.json) (`development`, `preview`, `production`)

**Current Verification Environment Status:**
- **Physical Android / iOS devices, `adb`, `eas` CLI, and JDK (`java`) are NOT present in this workspace.**
- **`npx expo config --type public`** passed (Exit `0`) confirming minimal Android permissions (`ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, with `RECORD_AUDIO` disabled via `microphonePermission: false`) and complete iOS `infoPlist` usage descriptions (`NSLocationWhenInUseUsageDescription`, `NSPhotoLibraryUsageDescription`, `NSCameraUsageDescription`).
- Therefore **all native runtime checks below are explicitly `PENDING — Physical Device Required`**. Web or local SQL/unit results MUST NOT be substituted for physical device results.

---

## 1. Token Storage Security Notice Before Native Launch

- `src/lib/supabase.ts` currently persists Supabase sessions using `@react-native-async-storage/async-storage` (`AsyncStorage`).
- **Recommendation:** Before high-scale consumer rollout or prior to handling sensitive accounts on shared/rooted devices, migrate mobile session persistence (`Platform.OS !== 'web'`) to `expo-secure-store` (iOS Keychain / Android Keystore EncryptedSharedPreferences) and verify logout (`signOut()`) + `deleteAccount()` clear both `SecureStore` keys and `@foodshare_listing_draft`.

---

## 2. Production-Compatible Build & Signing Commands

Prerequisites on a developer workstation (macOS required for local iOS builds, or EAS cloud runners via Expo account):
1. Install EAS CLI and log in:
   ```bash
   npm install -g eas-cli
   eas login
   ```
2. Configure production environment variables on EAS (or CI secret store — **never commit `.env`**):
   - `EXPO_PUBLIC_SUPABASE_URL=https://exxkobaplttxxjoommoo.supabase.co`
   - `EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon-publishable-key>`
   - `EXPO_PUBLIC_APP_URL=https://<production-web-domain>`
3. **Android Signing & Builds:**
   - Upload/generate an **Android Upload Keystore** (`eas credentials -p android`) and enable **Google Play App Signing** in Play Console.
   - Internal QA APK build (`preview` profile in `eas.json`):
     ```bash
     eas build --platform android --profile preview
     ```
   - Play Store release AAB (`production` profile in `eas.json`):
     ```bash
     eas build --platform android --profile production
     ```
4. **iOS Signing & Builds:**
   - Register `com.annamithra.foodshare` in Apple Developer Portal (`Certificates, Identifiers & Profiles`), enable **Associated Domains** if adding Universal Links later, and generate Distribution Certificate + Provisioning Profile via `eas credentials -p ios`.
   - TestFlight / App Store release IPA:
     ```bash
     eas build --platform ios --profile production
     ```

---

## 3. Native Physical-Device Runtime Test Matrix (Record Actual Results Separately)

> Do NOT check off any row below unless tested directly on physical hardware against the migrated Supabase project (`exxkobaplttxxjoommoo`).

### Android Physical Device Verification Log (`com.annamithra.foodshare`)
- Device Model / OS Version / Build Type (`preview` APK or Play Internal Track AAB): `_TBD_`

| # | Test Scenario | Android Result | Observed Notes |
|---|---|---|---|
| A-01 | Clean install & cold launch | **PENDING** | Verify splash screen, no crash on startup, valid config banner hidden. |
| A-02 | Signup + email confirmation deep link (`foodshare://auth/callback`) | **PENDING** | Verify email link opens app, unverified session cannot access tabs, verified user lands in `/(tabs)`. |
| A-03 | Login, app kill/restart session persistence & sign-out | **PENDING** | Kill app & relaunch; sign out clears session & `@foodshare_listing_draft`. |
| A-04 | Native token storage inspection | **PENDING** | Confirm tokens reside only in app-private storage (recommend migrating to Keystore/`expo-secure-store`). |
| A-05 | Location (`ACCESS_COARSE_LOCATION` / `ACCESS_FINE_LOCATION`) & photo permissions | **PENDING** | Test "Allow" and "Deny" flows cleanly; confirm no Microphone (`RECORD_AUDIO`) prompt appears. |
| A-06 | Create food listing + photo upload (< 5 MB JPEG/PNG/WebP & > 5 MB error handling) | **PENDING** | Confirm upload succeeds to `food-listing-images/<uid>/...` and rejects oversized/invalid files. |
| A-07 | Map (`OpenStreetMapView` WebView) & approximate coordinate rendering | **PENDING** | Verify markers display approx area only, no JS injection execution, tapping listing navigates to `/listing/[id]`. |
| A-08 | Claim request -> donor approve -> dual handover & OTP failure lockout | **PENDING** | Verify receiver sees 6-digit OTP & exact address only after approval; donor cannot see OTP directly. |
| A-09 | Realtime messaging, notifications & blocking | **PENDING** | Block user -> confirm messages cut off immediately and new claim attempt fails. |
| A-10 | Safety report submission & admin moderation (`/moderation/report`, `/moderation/admin`) | **PENDING** | Non-admin blocked from `/moderation/admin`; admin resolves report cleanly. |
| A-11 | Self-service Account Deletion (`Profile -> Delete Account`) | **PENDING** | Blocked when active `approved` claim exists; succeeds cleanly otherwise & removes user from Auth/login. |
| A-12 | Background/foreground transitions, expired/offline network recovery | **PENDING** | Toggle airplane mode during claim/create -> safe error UI shown, recovers cleanly online. |

### iOS Physical Device Verification Log (`com.annamithra.foodshare`)
- Device Model / iOS Version / Build Type (TestFlight IPA): `_TBD_`

| # | Test Scenario | iOS Result | Observed Notes |
|---|---|---|---|
| I-01 | Clean install & cold launch (iPhone + iPad `supportsTablet`) | **PENDING** | Verify layout, safe-area insets, zero startup crash. |
| I-02 | Signup + email confirmation deep link (`foodshare://auth/callback`) | **PENDING** | Confirm Safari -> `foodshare://` redirect triggers `completeAuthFromUrl` cleanly. |
| I-03 | Login, app kill/restart session persistence & sign-out | **PENDING** | Force quit & reopen; confirm sign-out clears session & listing draft. |
| I-04 | Native token storage & privacy verification | **PENDING** | Confirm tokens scoped to app container (recommend `expo-secure-store` Keychain). |
| I-05 | Location (`When In Use`), Photo Library & Camera permissions prompts | **PENDING** | Verify `NSLocationWhenInUseUsageDescription`, `NSPhotoLibraryUsageDescription`, `NSCameraUsageDescription` strings display cleanly. |
| I-06 | Create food listing + photo upload | **PENDING** | Test HEIC/JPEG library selection and upload validation. |
| I-07 | WebView OpenStreetMap & approximate location display | **PENDING** | Verify approximate coordinates + tap navigation in iOS WKWebView. |
| I-08 | Claim request -> approve -> OTP reveal -> dual handover | **PENDING** | Confirm exact address unlock & receiver-first OTP completion. |
| I-09 | Realtime messaging, notifications & blocking | **PENDING** | Verify realtime chat and block isolation across users. |
| I-10 | Safety report & admin moderation | **PENDING** | Verify report creation & admin console access rules. |
| I-11 | Self-service Account Deletion (`Profile -> Delete Account`) | **PENDING** | Verify confirmation flow, Storage cleanup, Auth deletion, and login revocation. |
| I-12 | App backgrounding, expired session handling & offline recovery | **PENDING** | Confirm expired token fails closed back to `/(auth)/login`. |
