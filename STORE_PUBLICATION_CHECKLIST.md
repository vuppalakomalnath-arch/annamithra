# Store Publication Checklist — FoodShare (Annamithra)

**Status:** All local store configuration (`app.json`, `eas.json`) and in-app self-service account deletion (`Profile -> Delete Account` / `delete_my_account()`) are prepared. **Do NOT submit or publish to Google Play or Apple App Store during this phase** — complete remote Supabase deployment, live web verification, and physical Android/iOS runtime verification first.

---

## 1. Google Play Store Release Checklist (`com.annamithra.foodshare`)

- [ ] **Developer Account & App Signing:** Verify Google Play Console account ownership, confirm Application ID `com.annamithra.foodshare`, opt into **Google Play App Signing**, and generate/register upload key via `eas credentials -p android`.
- [ ] **Production Artifact:** Build signed `.aab` (`eas build --platform android --profile production`, `versionCode: 1`). Verify target SDK level matches Google Play's active API requirement.
- [ ] **Internal / Closed Testing Gate:** Pass all physical device scenarios `A-01`..`A-12` in [NATIVE_BUILD_AND_RUNTIME_TESTING.md](./NATIVE_BUILD_AND_RUNTIME_TESTING.md).
- [ ] **Store Listing & Graphic Assets:**
  - Title (`FoodShare — Annamithra`), Short Description (`<= 80` chars), Full Description (`<= 4000` chars).
  - App Icon (`512x512` PNG), Feature Graphic (`1024x500` PNG/JPG), minimum 2–8 high-resolution phone screenshots showcasing Browse Map/List, Listing Safety Details, Claim Handover, and Moderation/Profile.
- [ ] **Content Rating (IARC) & Target Audience:** Complete IARC survey accurately disclosing user-to-user messaging, user-generated food listings, reporting, blocking, and community moderation.
- [ ] **Google Play Data Safety Form (Section 3):** Declare exact & approximate location collection, contact info (email, name, conditional phone), user-generated photos/messages, TLS encryption in transit, and account deletion availability.
- [ ] **Web Account Deletion URL (Play Console Requirement):** Host a public deletion help/action URL alongside the in-app `Profile -> Delete Account` flow (e.g., `<WEB_PROD_URL>/privacy` or `/profile` login prompt with clear deletion instructions).
- [ ] **Staged Rollout & Monitoring:** Start rollout at `10%`–`20%`, monitor Play Console crash/ANR vitals and Supabase Postgres/Auth logs before scaling to `100%`.

---

## 2. Apple App Store Release Checklist (`com.annamithra.foodshare`)

- [ ] **Apple Developer Account & Identifier:** Confirm active Apple Developer Program membership, register Bundle ID `com.annamithra.foodshare`, configure App Store Connect listing.
- [ ] **Signed Binary & TestFlight Verification:** Build `.ipa` (`eas build --platform ios --profile production`), upload to App Store Connect, and verify `I-01`..`I-12` on physical iPhone & iPad (`supportsTablet: true`) via TestFlight.
- [ ] **Info.plist Purpose Strings:** Confirm `NSLocationWhenInUseUsageDescription`, `NSPhotoLibraryUsageDescription`, and `NSCameraUsageDescription` in the compiled binary match [app.json](./app.json).
- [ ] **App Store Privacy Nutrition Labels (Section 3):** Mirror Data Safety disclosures cleanly across Location (`Precise` & `Coarse`), Contact Info (`Name`, `Email`, `Phone`), and User Content (`Photos`, `Messages`).
- [ ] **Guideline 1.2 (User-Generated Content):** Disclose safety reporting (`app/moderation/report.tsx`), bidirectional user blocking (`user_blocks` blocking chat & claims), admin moderation (`app/moderation/admin.tsx`), and mandatory hygienic-preparation agreement.
- [ ] **Guideline 5.1.1(v) (In-App Account Deletion):** Verify `Profile -> Delete Account` (`delete_my_account()` + Storage cleanup + sign-out) end-to-end with Ephemeral App Review demo accounts (created at review time only — never committed in code).
- [ ] **App Store Assets & Phased Release:** Upload required iPhone (`6.7"` / `6.5"`) & iPad screenshots, HTTPS Privacy Policy URL, Support URL, App Review notes explaining OTP pickup & claim blocking rule on deletion, and enable 7-day Phased Release.

---

## 3. Privacy Policy, Permission & Account Deletion Disclosures

Publish an accessible HTTPS Privacy Policy (`https://<prod-domain>/privacy`) disclosing:
1. **Location Precision & Isolation:** Exact street addresses and raw coordinates (`exact_location` / `address_exact`) are isolated in `food_listing_private_locations`, stripped from public browsing, never extracted from photo EXIF (JPEG/PNG/WebP metadata stripped pre-upload), and shared ONLY with approved claimants and the donor. Public browsing uses deterministic cell-obfuscated coordinates.
2. **Phone & Identity Privacy:** Phone numbers and admin privileges are excluded from public profile queries (`get_claim_counterpart_phone()` shares phone only between active unblocked `approved`/`completed` claim parties).
3. **Private Media Storage:** Listing photos & avatars reside in private Supabase Storage buckets (`public = false`) served via short-lived 1-hour signed URLs; cancelled/deleted/draft photos are blocked from unauthorized downloads.
4. **Permissions:** Android uses `ACCESS_COARSE_LOCATION` & `ACCESS_FINE_LOCATION` (no `RECORD_AUDIO`); iOS uses `NSLocationWhenInUseUsageDescription`, `NSPhotoLibraryUsageDescription`, `NSCameraUsageDescription`.
5. **Account Deletion & Retained Safety Logs:** Users delete accounts in-app (`Profile -> Delete Account`), removing `auth.users`, `profiles`, listings, messages, notifications, blocks, and Storage uploads (blocked only while an active `approved` claim awaits handover/cancellation). Moderation `reports` remain anonymized (`reporter_id`, `reported_user_id`, `reported_listing_id` set to `NULL`) for platform safety integrity.
6. **Third-Party Processors:** Supabase (Auth, PostgreSQL, Private Storage, Realtime), OpenStreetMap / Nominatim (`nominatim.openstreetmap.org`, `© OpenStreetMap contributors`), Vercel (web hosting).

---

## 4. Draft v1.0.0 Release Notes & Rollback Guidance

- **v1.0.0 Release Notes:**
  > FoodShare (Annamithra) connects neighbors, households, restaurants, and organizations to share freshly prepared surplus food safely with approximate-zone privacy, atomic quantity reservation, dual-confirmation OTP handover, claim-scoped realtime chat, safety reporting, user blocking, and self-service account deletion.
- **Rollback Plan:**
  - **Web (Vercel):** Instant promote/rollback to prior deployment in Vercel Dashboard.
  - **Database (Supabase):** Restore pre-migration snapshot taken prior to applying `20261128000003`–`20261129000003`; legacy `food_listings.address_exact` & `exact_location` remain intact during verification.
  - **Mobile Stores:** Pause Google Play staged rollout / Apple Phased Release; publish patched binary with bumped `versionCode` / `buildNumber`.
