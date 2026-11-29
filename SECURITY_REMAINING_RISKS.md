# Security Remaining Risks & Accepted Limitations — FoodShare (Annamithra)

This document records all **remaining residual risks**, **unverified production/device surfaces**, and **intentional architectural trade-offs** on branch `security-audit`.

---

## 1. Pending Production & Operational Gates

1. **Pending Remote Supabase Migrations (`exxkobaplttxxjoommoo`)**
   - Status: Migrations `20261128000003`, `20261129000001`, `20261129000002`, and `20261129000003` are verified locally across ephemeral Docker PostgreSQL 17 + PostGIS + PostgREST v12 (`P0_EXIT:0`, `FULL_EXIT:0`, `FINAL_EXIT:0`), **not yet applied to remote `exxkobaplttxxjoommoo`**.
   - Legacy columns `food_listings.address_exact` and `food_listings.exact_location` remain preserved (with `anon`/`authenticated` `SELECT`/`INSERT`/`UPDATE` revoked) until post-migration row-preservation verification is signed off.

2. **Remaining Moderate `npm audit` Advisories (`5` Moderate, `0` High, `0` Critical)**
   - After upgrading `zod` to `4.6.7`, zero High or Critical vulnerabilities remain.
   - `5` moderate advisories persist inside `@expo/fingerprint`/`minimatch` (`expo ~58.0.26`) and dev-only `@expo/ngrok`/`uuid`; patching via `npm audit fix --force` would downgrade `expo` below SDK 58 and break compatibility. Monitor Expo SDK `58.x` minor/patch releases.

3. **Historical Git Commits Contain Old Demo Credential (`'FoodShare123!'`)**
   - `'FoodShare123!'`, `donor@foodshare.local`, and `receiver@foodshare.local` are purged from the entire current codebase (`app/` and `src/`).
   - Commits `72dbfe2` and `4b0436a` remain in Git history; remove/rotate any matching seeded test accounts in remote Supabase Auth and evaluate `git filter-repo` if making the repository public.

4. **Supabase Auth Dashboard Security Settings**
   - `get_advisors` (`security`) reported `[WARN] auth_leaked_password_protection` disabled on remote `exxkobaplttxxjoommoo`.
   - GoTrue Auth SMTP, Site URL, and Redirect URL allowlists cannot be inspected via MCP SQL tools and must be verified by the owner in Supabase Dashboard.

---

## 2. Residual Technical & Architectural Trade-Offs

5. **Public Browsing Trade-Offs (Discovery Catalog & Active Listing Media)**
   - Public discovery exposes active listing summaries, deterministic grid-obfuscated coordinates, and public profile fields (`id`, `full_name`, `avatar_url`, `user_type`, `bio`). While `food-listing-images` is now set private (`public = false`) with 1-hour signed URLs (`createSignedUrl`) and blocks draft/cancelled/deleted images, an active listing's image remains accessible via `createSignedUrl` during the listing's `active` window.
   - Web browser sessions still persist in `window.localStorage` (`webSafeStorage` in `src/lib/secureStorage.ts`) due to Expo Web browser architecture; native iOS/Android sessions use chunked `expo-secure-store` (`Keychain` / `Keystore`).

6. **Address Text & Approximate Location Inference**
   - Salted deterministic obfuscation prevents multi-listing coordinate triangulation, and `create.tsx` warns if `addressApprox` matches street/flat/unit patterns (`looksLikeExactStreetAddress()`). However, free-text fields (`title`, `description`, `address_approx`) rely on donors not pasting precise street numbers.

7. **Client Geocoding via Public Nominatim Service**
   - Reverse geocoding on Web is throttled (`1100 ms` min interval), cached in memory, bounded by an `8000 ms` timeout, and displays `© OpenStreetMap contributors` attribution. Still relies on third-party Nominatim availability and sends requested lookup coordinates from client IP to `nominatim.openstreetmap.org`.

8. **PostGIS System Table & Extension Schema Advisor Notices**
   - Hosted Supabase Security Advisors flag `rls_disabled_in_public` on extension-owned `public.spatial_ref_sys` and `extension_in_public` on `postgis`; both are standard when PostGIS `geography` columns live in `public` and are intentionally left intact to avoid breaking existing columns.

---

## 3. Surfaces Not Yet Executed End-to-End

- **Remote Supabase Migrations & Live Hosted API Smoke Tests** — Awaiting user approval (`apply_migration`).
- **Production Vercel Web Deployment & Hosted E2E Verification** — Awaiting user approval.
- **Interactive Chrome E2E Replay on Exported `dist/` Build** — Blocked on Chrome remote debugging approval (`"Allow"` prompt timeout).
- **Physical Android (`com.annamithra.foodshare`) & iOS (`com.annamithra.foodshare`) Device Runtime Verification** — Pending hardware / EAS builds.
