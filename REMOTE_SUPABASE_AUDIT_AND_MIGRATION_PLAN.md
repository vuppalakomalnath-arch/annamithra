# Remote Supabase Audit & Migration Execution Plan — `annamithra` (`exxkobaplttxxjoommoo`)

**Audited Project:** `annamithra`  
**Project ID / Ref:** `exxkobaplttxxjoommoo`  
**Region / Engine:** `ap-northeast-2` — PostgreSQL `17.12.0.000` (`ACTIVE_HEALTHY`)  
**API URL:** `https://exxkobaplttxxjoommoo.supabase.co` (matches `.env` `EXPO_PUBLIC_SUPABASE_URL`)  
**Inspection Mode:** Read-only via connected Supabase MCP (`list_projects`, `list_migrations`, `list_tables`, `list_extensions`, `list_edge_functions`, `get_advisors`, `execute_sql`)

---

## 1. Current Remote State & Schema Drift Summary

| Area | Remote Observed State (`exxkobaplttxxjoommoo`) | Drift vs Local `supabase/migrations/` |
|---|---|---|
| `supabase_migrations` history (`list_migrations`) | `[]` (`0` recorded migrations) | Initial schema & milestones (`20261123000001`–`20261128000002`) were applied manually via SQL Editor, not tracked in `schema_migrations`. |
| Tables in `public` | `profiles`, `food_listings`, `claims`, `messages`, `notifications`, `reports`, `user_blocks`, `spatial_ref_sys` | **Missing:** `food_listing_private_locations`, `location_obfuscation_salts`, `rate_limit_events`. Remote still holds unhardened baseline tables. |
| Baseline Row Counts | `auth.users=2` (`2` confirmed), `profiles=2` (`0` admins), `food_listings=1` (`1` with both `address_exact` & `exact_location`, `0` missing either, **`1` with `ST_Equals(approximate_location, exact_location)`**), `claims=0`, `messages=0`, `notifications=0`, `reports=0`, `user_blocks=0` | That `1` existing production listing currently exposes identical exact & approximate coordinates publicly and will be deterministically obfuscated + preserved in `food_listing_private_locations`. |
| `pg_proc` & Triggers | `handle_new_user()` matches `20261128000001` (`email_confirmed_at` + `last_sign_in_at` check), triggers `on_auth_user_created` & `on_auth_user_verified_login` active; `is_claim_receiver_for_listing` & `is_listing_donor` match `20261128000002` (`search_path=public`). **All 6 older RPCs** (`approve_food_claim`, `cancel_food_claim`, `confirm_dual_handover`, `get_nearby_food_listings`, `reject_food_claim`, `request_food_claim`, `can_view_exact_address`, `handle_new_user`) have `proconfig=null` and `anon_exec=true`. Supabase built-in `rls_auto_enable` exists on remote. | Exact parity with `01..20261128000002`. **Pending:** `20261128000003`, `20261129000001`, `20261129000002`, `20261129000003`. |
| Table Privileges (`anon`/`authenticated`) | Broad table-wide `DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE` granted on all 7 app tables to `anon` and `authenticated`. | Column-level `SELECT`/`INSERT`/`UPDATE` restrictions not yet applied on remote `profiles`, `food_listings`, `claims`, `messages`, `notifications`, `reports`, `user_blocks`. |
| Storage (`storage.buckets` & triggers) | Buckets `avatars` and `food-listing-images` exist (`public=true`, `file_size_limit=null`, `allowed_mime_types=null`). `storage.objects` has `protect_objects_delete` (`storage.protect_delete()`). | Missing 5 MB & JPEG/PNG/WebP bucket constraints and path-scoped storage policies `(storage.foldername(name))[1] = auth.uid()::text`. Account deletion must remove objects via Storage API before RPC DB delete. |
| Realtime (`supabase_realtime`) | `claims`, `messages`, `notifications` published. | Post-migration: verify real-time chat works properly for unblocked participants and blocks do not leak realtime events. |
| Edge Functions | `[]` (`0` deployed functions) | Matches local repo (`supabase/functions/` does not exist). |
| Security & Performance Advisors | **Security (`6`):** `rls_disabled_in_public` (`spatial_ref_sys`), `function_search_path_mutable`, `extension_in_public` (`postgis`), `anon_security_definer_function_executable`, `authenticated_security_definer_function_executable`, `auth_leaked_password_protection`. **Perf (`3`):** `unindexed_foreign_keys`, `auth_rls_initplan`, `unused_index`. | Migrations fix mutable `search_path` and `anon` `EXECUTE` on mutating SECURITY DEFINER functions; `auth_leaked_password_protection` must be toggled in Supabase Auth Dashboard; `spatial_ref_sys` & PostGIS `public` schema are PostGIS-extension constraints. |
| Auth / SMTP / Redirect URLs | Not queryable via MCP SQL/metadata tools (only GoTrue config via Dashboard). | Operator must inspect Supabase Auth -> URL Configuration, Email Providers/SMTP, and Security settings manually in Dashboard. |

---

## 2. Exact Ordered Migration Execution Plan (Awaiting Approval)

All four pending migrations are **non-destructive** to existing listing data (`food_listings.address_exact` and `food_listings.exact_location` are retained with permissions revoked until retention verification is signed off) and are safe to execute sequentially via Supabase MCP `apply_migration` on `exxkobaplttxxjoommoo`:

1. **`20261128000003_p0_admin_and_location_security`** (`supabase/migrations/20261128000003_p0_admin_and_location_security.sql`)
   - Locks `profiles.is_admin`, creates `protect_profile_admin_column()` and `admin_set_profile_admin_status()`, creates `food_listing_private_locations`, backfills existing private locations (`1` listing on remote) without deleting old columns, updates `can_view_exact_address()` and `create_food_listing()`, and revokes private column privileges on `food_listings`.
2. **`20261129000001_security_hardening_p1_p3`** (`supabase/migrations/20261129000001_security_hardening_p1_p3.sql`)
   - Adds salted deterministic `compute_approximate_location()`, backfills existing unjittered `food_listings.approximate_location`, pins `search_path` across RPCs, introduces `rate_limit_events` + `enforce_rate_limit()`, hides `claims.handover_otp` behind `get_claim_handover_otp()`, adds OTP attempt lockout, hardens `food_listings` inventory columns + `cancel_food_listing()`, enforces 5 MB + JPEG/PNG/WebP + owner-folder Storage RLS on `avatars` & `food-listing-images`, and adds `resolve_safety_report()`.
3. **`20261129000002_final_verification_hardening`** (`supabase/migrations/20261129000002_final_verification_hardening.sql`)
   - Revokes `is_admin` & `phone` from public `profiles` `SELECT`, adds `get_my_private_profile()` & `get_claim_counterpart_phone()`, enforces `user_blocks` in `messages` RLS + `request_food_claim()` + `approve_food_claim()`, preserves `reports` (`reported_listing_id` `ON DELETE SET NULL`), locks reported/completed listing deletion behind `can_delete_food_listing()`, and restricts `notifications`/`messages`/`user_blocks`/`reports`/`claims` direct grants.
4. **`20261129000003_account_deletion_and_remote_parity`** (`supabase/migrations/20261129000003_account_deletion_and_remote_parity.sql`)
   - Sets `reports.reporter_id` & `reports.reported_user_id` to `ON DELETE SET NULL`, creates `delete_my_account()` RPC (guarding active `approved` claims, cancelling pending claims/listings, cleaning `rate_limit_events`, deleting `auth.users`), switches `food-listing-images` and `avatars` buckets to private (`public = false`) with lifecycle-scoped `can_read_listing_storage_object(TEXT)` & authenticated avatar policies, drops unused `public.claims` from `supabase_realtime`, revokes trigger RPC `EXECUTE` grants, and cleans residual `anon`/`PUBLIC` table privileges.

> **Baseline Tracking Note:** Remote `supabase_migrations` schema does not exist yet on `exxkobaplttxxjoommoo`. When applying migrations `20261128000003`–`20261129000003`, record only those applied migrations (do NOT blindly fabricate historical `20261123..20261128000002` rows without verifying exact manual baseline hashes).

---

## 3. Post-Migration Remote Verification & Rollback Plan

### Immediate Post-Migration Checks (After Approved Execution)
1. Re-run read-only `execute_sql` on `exxkobaplttxxjoommoo` to verify:
   - `food_listings` row count (`1`) equals `food_listing_private_locations` count (`1`), with `0` rows missing `exact_location` or `address_exact` and `ST_Equals(approximate_location, exact_location) = false`.
   - `list_migrations` records all 4 applied migrations cleanly.
   - `get_advisors` (`security`) shows `function_search_path_mutable` resolved and reduced SECURITY DEFINER advisories.
   - `storage.buckets` confirms `public = false`, `file_size_limit = 5242880`, and `allowed_mime_types = {image/jpeg,image/png,image/webp}`.
   - `pg_publication_tables` confirms `public.claims` is removed from `supabase_realtime` while `messages` and `notifications` remain published.
2. Execute live REST checks against `https://exxkobaplttxxjoommoo.supabase.co/rest/v1/` using dedicated disposable test accounts (deleted afterward via `delete_my_account()` — never touching existing users' private rows).

### Fallback Manual Procedure (If MCP Execution Fails Mid-Run)
If any statement hits an environment-specific constraint via MCP `apply_migration`:
- Inspect the Postgres error in MCP output, roll back or fix atomically, or paste the exact SQL file contents in order inside **Supabase Dashboard -> SQL Editor** (`project exxkobaplttxxjoommoo`).

### Rollback Strategy
- Take a Supabase backup/restore snapshot BEFORE applying migration 1.
- Migrations `20261128000003` and `20261129000001` contain commented rollback blocks at the bottom (`Rollback Reference`). Because `food_listings.address_exact` and `food_listings.exact_location` are **never dropped**, reverting functions/grants/policies or restoring the pre-migration snapshot incurs zero data loss.
