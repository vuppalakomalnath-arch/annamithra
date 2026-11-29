# Store Publication Checklist — FoodShare (Annamithra)

**Status:** Hosted Supabase backend (`exxkobaplttxxjoommoo`) is migrated and verified (`68/68` live E2E assertions passing, including private Storage, location obfuscation, OTP handover, Realtime isolation, blocking, and self-service account deletion). Production Web bundle (`dist/`) is exported. **Do NOT submit or publish to Google Play or Apple App Store yet** — complete EAS project linking, Android/iOS production builds & signing, physical hardware QA (`A-01..A-12`, `I-01..I-12`), Vercel Web deployment + live Privacy Policy URL, and Supabase Dashboard Auth settings first.

---

## 1. Google Play Store Release Checklist (`com.annamithra.foodshare`)

- [ ] **EAS Project & Play Console App Signing:** Link `extra.eas.projectId` in `app.json` (`eas init`), verify Google Play Console account (`com.annamithra.foodshare`), opt into **Google Play App Signing**, and configure upload keystore (`eas credentials -p android`).
- [ ] **Production Artifact:** Build signed `.aab` (`eas build --platform android --profile production`, `versionCode: 1`). Verify target SDK level satisfies Play Console's active API requirement.
- [ ] **Internal / Closed Testing Gate:** Pass all physical device scenarios `A-01`..`A-12` in [NATIVE_BUILD_AND_RUNTIME_TESTING.md](./NATIVE_BUILD_AND_RUNTIME_TESTING.md).
- [ ] **Store Listing & Graphic Assets:** Title (`FoodShare — Annamithra`), Short Description (`<= 80` chars), Full Description (`<= 4000` chars), App Icon (`512x512` PNG), Feature Graphic (`1024x500`), and `2`–`8` screenshots covering Map/List Discovery, Listing Details, OTP Handover, and Moderation/Profile.
- [ ] **Content Rating (IARC) & Data Safety Form:** Complete IARC survey and Data Safety disclosures covering approximate & exact location, contact info (name, email, conditional phone), user-uploaded photos/messages, TLS encryption in transit, and in-app + web account deletion.
- [ ] **Web Account Deletion URL (Play Console Requirement):** Host a live public deletion help/action URL alongside the verified in-app `Profile -> Delete Account` flow (`https://<prod-domain>/privacy` or `/profile`).
- [ ] **Staged Rollout & Monitoring:** Start rollout at `10%`–`20%`, monitor Play Console crash/ANR vitals and Supabase Postgres/Auth logs before scaling to `100%`.

---

## 2. Apple App Store Release Checklist (`com.annamithra.foodshare`)

- [ ] **Apple Developer Account & Identifier:** Confirm active Apple Developer Program membership, register Bundle ID `com.annamithra.foodshare`, configure App Store Connect listing.
- [ ] **Signed Binary & TestFlight Verification:** Build `.ipa` (`eas build --platform ios --profile production`), upload to App Store Connect, and verify `I-01`..`I-12` on physical iPhone & iPad (`supportsTablet: true`) via TestFlight.
- [ ] **Info.plist Purpose Strings:** Confirm `NSLocationWhenInUseUsageDescription`, `NSPhotoLibraryUsageDescription`, and `NSCameraUsageDescription` match [app.json](./app.json).
- [ ] **App Store Privacy Nutrition Labels:** Mirror Location (`Precise` & `Coarse`), Contact Info (`Name`, `Email`, `Phone`), and User Content (`Photos`, `Messages`).
- [ ] **Guideline 1.2 (User-Generated Content):** Disclose safety reporting (`app/moderation/report.tsx`), bidirectional user blocking (`user_blocks`), admin moderation (`app/moderation/admin.tsx`), and hygienic-preparation certification.
- [ ] **Guideline 5.1.1(v) (In-App Account Deletion):** Verified live against hosted Supabase `exxkobaplttxxjoommoo` (`delete_my_account()` + Storage purge + active-claim guard); re-verify on physical iOS hardware using an ephemeral App Review account.
- [ ] **App Store Assets & Phased Release:** Upload required iPhone & iPad screenshots, live HTTPS Privacy Policy URL, Support URL, App Review notes, and enable 7-day Phased Release.

---

## 3. Privacy Policy, Permission & Account Deletion Disclosures

Publish an accessible HTTPS Privacy Policy (`https://<prod-domain>/privacy`) disclosing:
1. **Location Precision & Isolation:** Exact addresses and raw GPS coordinates are stored privately in `food_listing_private_locations`, stripped from photo EXIF pre-upload (`imageMetadata.ts`), and unlocked ONLY for the donor and approved claimants; public browsing uses deterministic cell-obfuscated coordinates.
2. **Phone & Identity Privacy:** Phone numbers and `is_admin` flags are excluded from public profile queries (`get_claim_counterpart_phone()` shares phone strictly between unblocked `approved`/`completed` claim participants).
3. **Private Media Storage:** Listing images and avatars reside in private Supabase Storage buckets (`public = false`) served via 1-hour signed URLs; cancelled/unattached listing photos are denied to third parties.
4. **Permissions:** Android uses `ACCESS_COARSE_LOCATION` & `ACCESS_FINE_LOCATION` (no `RECORD_AUDIO`); iOS uses `NSLocationWhenInUseUsageDescription`, `NSPhotoLibraryUsageDescription`, `NSCameraUsageDescription`.
5. **Account Deletion & Retained Safety Logs:** Users delete accounts in-app (`Profile -> Delete Account`), removing `auth.users`, `profiles`, listings, messages, notifications, blocks, and Storage uploads (blocked only while an `approved` claim awaits handover/cancellation). Safety `reports` retain anonymized facts (`reporter_id`, `reported_user_id`, `reported_listing_id` set to `NULL`).
6. **Third-Party Processors:** Supabase (Auth, PostgreSQL, Private Storage, Realtime), OpenStreetMap / Nominatim (`© OpenStreetMap contributors`), Vercel (web hosting).

---

## 4. Draft v1.0.0 Release Notes & Rollback Guidance

- **v1.0.0 Release Notes:**
  > FoodShare (Annamithra) connects neighbors, households, restaurants, and organizations to share surplus food safely with approximate-zone privacy, atomic quantity reservation, dual-confirmation OTP handover, claim-scoped realtime chat, safety reporting, user blocking, and self-service account deletion.
- **Rollback Plan:**
  - **Web (Vercel):** Instant promote/rollback to prior deployment in Vercel Dashboard.
  - **Database (Supabase):** Local pre-migration backups exist in `supabase/.temp/backups/` (`pre_migration_public_schema.sql`, `pre_migration_public_data.sql`, `pre_migration_metadata.json`); legacy `food_listings.address_exact` & `exact_location` remain intact with client privileges revoked.
  - **Mobile Stores:** Pause Google Play staged rollout / Apple Phased Release; publish patched binary with bumped `versionCode` / `buildNumber`.
