# Native Android & iOS Build, Signing & Runtime Testing Guide

**App Identifiers Configured (`app.json`):**
- App Name: `FoodShare` (`slug: food-share`, `scheme: foodshare`)
- Android Package: `com.annamithra.foodshare` (`versionCode: 1`)
- iOS Bundle Identifier: `com.annamithra.foodshare` (`supportsTablet: true`)
- Expo SDK: `58.0.0` (`newArchEnabled: true`)
- EAS Build Profiles Configured: [eas.json](file:///e:/Food/eas.json) (`development`, `preview`, `production`)

**Current Build & Runtime Verification Status:**
- `npx expo config --type public --json` passed (`Exit 0`), confirming minimal Android permissions (`ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, with `RECORD_AUDIO` disabled via `microphonePermission: false`) and iOS `infoPlist` purpose descriptions (`NSLocationWhenInUseUsageDescription`, `NSPhotoLibraryUsageDescription`, `NSCameraUsageDescription`).
- `eas-cli` is installed and authenticated (`vuppalakomalnath1`, `vuppalakomalnath1s-team`), **however `app.json` does not currently specify `extra.eas.projectId`** (`eas build:list` exited with `EAS project not configured`), and `adb` / JDK (`java`) / Apple Developer signing credentials / physical Android & iOS devices are **not present in this workspace**.
- **Native Token Storage Status:** Mobile session persistence (`Platform.OS !== 'web'`) IS already implemented with chunked `expo-secure-store` (`src/lib/chunkedStorage.ts`, `src/lib/secureStorage.ts`, `src/lib/supabase.ts`, including >2 KB token chunking and legacy `AsyncStorage` migration), verified by unit tests (`final_security_verification.test.mjs`). Physical Keychain/Keystore verification on real hardware remains pending.
- **All physical device runtime checks (`A-01..A-12`, `I-01..I-12`) remain `PENDING — Physical Device Required`.** Live web/HTTP/SQL checks MUST NOT be treated as physical device pass evidence.

---

## 1. Production Build & Signing Commands

Prerequisites on developer workstation / CI:
1. Confirm EAS login (`eas whoami` -> currently `vuppalakomalnath1`) and initialize/link the EAS project ID once approved:
   ```bash
   eas init --account vuppalakomalnath1
   ```
2. Configure production EAS environment variables (never commit `.env`):
   - `EXPO_PUBLIC_SUPABASE_URL=https://exxkobaplttxxjoommoo.supabase.co`
   - `EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon-publishable-key>`
   - `EXPO_PUBLIC_APP_URL=https://<production-web-domain>`
3. **Android Signing & Builds:**
   - Generate/upload **Android Upload Keystore** (`eas credentials -p android`) and enable **Google Play App Signing**.
   - Internal QA APK build: `eas build --platform android --profile preview`
   - Play Store release AAB: `eas build --platform android --profile production`
4. **iOS Signing & Builds:**
   - Register `com.annamithra.foodshare` in Apple Developer Program (`Certificates, Identifiers & Profiles`), set Distribution Certificate + Provisioning Profile via `eas credentials -p ios`.
   - TestFlight / App Store release IPA: `eas build --platform ios --profile production`

---

## 2. Native Physical-Device Runtime Test Matrix (Record Actual Hardware Results)

> Do NOT mark any row PASS unless tested directly on physical hardware against hosted Supabase `exxkobaplttxxjoommoo`.

### Android Physical Device Verification Log (`com.annamithra.foodshare`)
- Device Model / OS Version / Build Type (`preview` APK or Play Internal Track AAB): `_TBD_`

| # | Test Scenario | Android Result | Observed Notes |
|---|---|---|---|
| A-01 | Clean install & cold launch | **PENDING** | Verify splash screen, no crash on startup, valid config banner hidden. |
| A-02 | Signup + email confirmation deep link (`foodshare://auth/callback`) | **PENDING** | Verify email link opens app, unverified session cannot access tabs, verified user lands in `/(tabs)`. |
| A-03 | Login, app kill/restart session persistence & sign-out | **PENDING** | Kill app & relaunch; sign out clears `SecureStore` session & `@foodshare_listing_draft`. |
| A-04 | Native `expo-secure-store` Keystore verification | **PENDING** | Confirm tokens reside in chunked `SecureStore` (EncryptedSharedPreferences) and legacy `AsyncStorage` entry is migrated/deleted. |
| A-05 | Location (`ACCESS_COARSE_LOCATION` / `ACCESS_FINE_LOCATION`) & photo permissions | **PENDING** | Test "Allow" and "Deny" flows cleanly; confirm no Microphone (`RECORD_AUDIO`) prompt appears. |
| A-06 | Create food listing + EXIF-stripped photo upload (< 5 MB JPEG/PNG/WebP & > 5 MB error handling) | **PENDING** | Confirm upload succeeds to private `food-listing-images/<uid>/...` and rejects oversized/invalid files. |
| A-07 | Map (`OpenStreetMapView` WebView) & approximate coordinate rendering | **PENDING** | Verify markers display approx area only, no JS injection execution, tapping listing navigates to `/listing/[id]`. |
| A-08 | Claim request -> donor approve -> dual handover & OTP failure lockout | **PENDING** | Verify receiver sees 6-digit OTP & exact address only after approval; donor cannot see OTP directly. |
| A-09 | Realtime messaging, notifications & blocking | **PENDING** | Block user -> confirm messages cut off immediately and new claim attempt fails. |
| A-10 | Safety report submission & admin moderation (`/moderation/report`, `/moderation/admin`) | **PENDING** | Non-admin blocked from `/moderation/admin`; admin resolves report cleanly. |
| A-11 | Self-service Account Deletion (`Profile -> Delete Account`) | **PENDING** | Blocked when active `approved` claim exists; succeeds cleanly otherwise & purges Storage + Auth/login. |
| A-12 | Background/foreground transitions, expired/offline network recovery | **PENDING** | Toggle airplane mode during claim/create -> safe error UI shown, recovers cleanly online. |

### iOS Physical Device Verification Log (`com.annamithra.foodshare`)
- Device Model / iOS Version / Build Type (TestFlight IPA): `_TBD_`

| # | Test Scenario | iOS Result | Observed Notes |
|---|---|---|---|
| I-01 | Clean install & cold launch (iPhone + iPad `supportsTablet`) | **PENDING** | Verify layout, safe-area insets, zero startup crash. |
| I-02 | Signup + email confirmation deep link (`foodshare://auth/callback`) | **PENDING** | Confirm Safari -> `foodshare://` redirect triggers `completeAuthFromUrl` cleanly. |
| I-03 | Login, app kill/restart session persistence & sign-out | **PENDING** | Force quit & reopen; confirm sign-out clears Keychain session & listing draft. |
| I-04 | Native `expo-secure-store` Keychain verification | **PENDING** | Confirm chunked `SecureStore` Keychain storage and legacy cleanup on sign-out/deletion. |
| I-05 | Location (`When In Use`), Photo Library & Camera permissions prompts | **PENDING** | Verify `NSLocationWhenInUseUsageDescription`, `NSPhotoLibraryUsageDescription`, `NSCameraUsageDescription` strings display cleanly. |
| I-06 | Create food listing + EXIF-stripped photo upload | **PENDING** | Test HEIC/JPEG library selection, signed URL image rendering (`StorageImage`), and upload validation. |
| I-07 | WebView OpenStreetMap & approximate location display | **PENDING** | Verify approximate coordinates + tap navigation in iOS WKWebView. |
| I-08 | Claim request -> approve -> OTP reveal -> dual handover | **PENDING** | Confirm exact address unlock & receiver-first OTP completion. |
| I-09 | Realtime messaging, notifications & blocking | **PENDING** | Verify realtime chat and block isolation across users. |
| I-10 | Safety report & admin moderation | **PENDING** | Verify report creation & admin console access rules. |
| I-11 | Self-service Account Deletion (`Profile -> Delete Account`) | **PENDING** | Verify confirmation flow, Storage cleanup, Auth deletion, and login revocation. |
| I-12 | App backgrounding, expired session handling & offline recovery | **PENDING** | Confirm expired token fails closed back to `/(auth)/login`. |
