# Remote Supabase Audit & Migration Execution Plan — `annamithra` (`exxkobaplttxxjoommoo`)

**Hosted Project:** `annamithra`  
**Project ID / Ref:** `exxkobaplttxxjoommoo`  
**Region / Engine:** `ap-northeast-2` — PostgreSQL `17.12.0.000` (`ACTIVE_HEALTHY`, **Supabase Free Plan**)  
**API URL:** `https://exxkobaplttxxjoommoo.supabase.co`  
**Migration Execution Status:** **PASS — Applied & Verified Live (`20261128000003` -> `20261129000001` -> `20261129000002` -> `20261129000003`)**

---

## 1. Pre-Migration Backup Coverage & Recovery Readiness

1. Checked hosted backup status (`supabase backups list --project-ref exxkobaplttxxjoommoo`): `pitr_enabled: false`, `backups: []`, `walg_enabled: true`.
2. Inspected existing files in `supabase/.temp/backups/`:
   - `pre_migration_public_schema.sql` (`37,734` bytes, `1,136` lines): Covers **`public` schema DDL only** (`7` tables: `claims`, `food_listings`, `messages`, `notifications`, `profiles`, `reports`, `user_blocks`; `11` functions; `16` RLS policies; `7` indexes; PKs/FKs/triggers inside `public`).
   - `pre_migration_public_data.sql` (`2,189` bytes, `72` lines): Covers **`public` table row data only** (`2` `profiles` rows, `1` `food_listings` row `3a866b75-1f82-4f52-b324-9a8940f85d87`, empty `claims`/`messages`/`notifications`/`reports`/`user_blocks`).
   - `pre_migration_metadata.json` (`274` bytes): JSON metadata snapshot recording pre-migration `storage_buckets` (`avatars`, `food-listing-images`), `storage_object_count: 0`, and `realtime_tables` (`claims`, `messages`, `notifications`).
3. **Important Backup Coverage Limitation (NOT a Complete Restorable Backup):**
   - **Missing from these backups:** `auth.*` schema and records (`auth.users` password hashes/emails, `auth.identities`, `auth.sessions`, `auth.users` triggers `on_auth_user_created` / `on_auth_user_verified_login`), `storage.*` schema DDL / `storage.buckets` SQL rows / `storage.objects` blobs & policies, `supabase_realtime` publication DDL, `supabase_migrations.schema_migrations`, extensions (`postgis`, `pgcrypto`, `uuid-ossp`), Postgres roles/grants outside `public`, and Dashboard Auth/SMTP settings.
   - Loading `pre_migration_public_schema.sql` and `pre_migration_public_data.sql` alone into an empty Postgres instance would fail on `profiles.id REFERENCES auth.users(id)` and omit login accounts.
4. **Safe Disaster Recovery Plan:**
   - Before any future schema changes, capture `pg_dump --schema=auth --schema=storage` alongside `public` (and Storage bucket objects if non-zero), or upgrade to Supabase Pro with PITR (`pitr_enabled: true`) prior to user growth.
   - To recover from scratch cleanly: (a) provision Supabase project + extensions (`postgis`, `pgcrypto`, `uuid-ossp`), (b) recreate `auth.users`/`auth.identities` (from Auth export or user re-registration), (c) replay `supabase/migrations/20261123000001..20261129000003` + recreate Storage buckets and Auth config (`smtp`, `site_url`, `additional_redirect_urls`), and (d) restore `public` data respecting `auth.users` foreign keys.

---

## 2. Executed Hosted Migration & Auth Configuration Parity

All four security migrations executed sequentially inside explicit `BEGIN; ... COMMIT;` transactions via `supabase db query --linked` (`Management API`, `postgres` role) and tracked accurately in `supabase_migrations.schema_migrations`:

1. `20261128000003_p0_admin_and_location_security.sql` — `private_loc_count=1`, `preserved_match=1`, `approx_equals_exact_now=0`, `profiles_is_admin_write_grants=0`, `food_listings_exact_col_select_grants=0`.
2. `20261129000001_security_hardening_p1_p3.sql` — `unpinned_secdef=0`, `claims_otp_select_grants=0`, `file_size_limit=5242880` (`5 MB`) + JPEG/PNG/WebP allowlist.
3. `20261129000002_final_verification_hardening.sql` — `profiles_private_col_select_grants=0`, `user_blocks` RLS enabled, `reports.reported_listing_id` `ON DELETE SET NULL`.
4. `20261129000003_account_deletion_and_remote_parity.sql` — `avatars` & `food-listing-images` set `public=false`, `claims` dropped from `supabase_realtime` (`["messages", "notifications"]` remain), `can_delete_my_account` & `delete_my_account` active.

### Hosted Auth Settings Verified (`supabase config pull --dry-run`)
- `auth.email.enable_confirmations`: `true`
- `auth.email.smtp.enabled`: `true`, `host`: `smtp.gmail.com`, `port`: `587`, `sender_name`: `Annamithra` (credentials omitted)
- `auth.site_url`: `foodshare://auth/callback`
- `auth.additional_redirect_urls`: Updated cleanly (`23` patterns covering Web `http://localhost/**` + dev ports `3000/4173/5173/8081/8082/19006`, `http://127.0.0.1/**`, `https://*.vercel.app/**`, `https://*.netlify.app/**`, `https://*.expo.app/**`, Expo Go `exp://**`/`exps://**`, standalone `foodshare://**`), verified `14/14` live via `generateLink` (`task-3007`).
- **Supabase Free Plan Limitation:** `auth_leaked_password_protection` (`WARN` in `get_advisors`) is unavailable on Supabase Free and remains disabled without bypassing plan rules.

---

## 3. Legacy Columns & Rollback Notes

- Legacy `food_listings.address_exact` and `food_listings.exact_location` remain preserved with zero `anon`/`authenticated` `SELECT`/`INSERT`/`UPDATE` grants; do **not** drop them without an owner retention assessment and approval.
- Baseline real accounts verified untouched: `total_users = 2`, `demo_domain_users = 0` (`%@foodshare.local`), `food_listings = 1`, `storage.objects = 0`.
