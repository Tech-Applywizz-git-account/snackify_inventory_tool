# Remaining vendor migration compatibility review — 2 December 2026

## Your next action

Run [the remaining read-only check](vendor-platform-database-remaining-check.sql) in the same confirmed Supabase production project `bshwmjrkweedetraukem`, using SQL Editor. It is a single SELECT and returns one `remaining_preflight` JSON cell. Copy/export that result here. If it errors, return the error; do not change permissions or apply migrations to make the check pass.

The SELECT reads catalogs, not account, session, booking or file records. It does not create or change database objects, alter settings or invoke feature functions. It includes selected existing function source and trigger definitions; review for secret literals and redact those before sharing. It does not read cron command text or provider credentials. No agent production connection or database change occurred during preparation.

You do not need to run the first two checks again unless the selected project/schema changed. This third check covers the remaining known catalog gaps; unexpected results can require a targeted follow-up. It is not a promise that metadata inspection proves live authentication or every workflow.

## What we know versus what is still missing

| Area | Supplied production evidence already reviewed | Remaining check / acceptance |
|---|---|---|
| Project identity | Both local client configurations target the same reference; user ran checks in production | User must confirm the same project in SQL Editor; exports do not independently attest the hosted project reference |
| Shared signup | Actual supplied source revealed the ordinary three-Gmail allowance; corrected locally in 0070 | Reconfirm source, native Auth user columns/types and related triggers/permissions; real signup/provider acceptance later |
| Existing profiles/meals | Required relations, selected columns, relevant constraints/indexes and vendor enum present | Explicit 32-column type/nullability/default-presence check covers missing native Auth columns too |
| Existing functions | Public signatures and actual signup source supplied | Review `auth.uid`, `current_user_role`, preferred-name trigger source and all existing triggers on directly touched tables |
| Existing views | Five public ordinary views and definitions supplied | Effective role SELECT/other grants, options, owner, relation dependencies and possible anonymous access impact |
| Native Auth | users/sessions present; postgres table grants supplied | Schema usage/create privileges, effective relation privileges, owner-role membership, complete selected trigger list; actual managed installation/runtime remains unproved |
| Storage | No invoice bucket collision and no existing Storage policy returned | Effective schema/relation ownership privileges; actual private Storage access after approved installation |
| Feature absence | No vendor-prefixed public entry objects in first export | Check relations/functions/policies/triggers again, including `is_vendor_platform_identity`, to catch collisions or partial application |
| Migration history | No application `supabase_migrations` relations returned | Reconcile actual effects, not version numbers. Native `auth.schema_migrations` is not application history |
| Cron/email | Installed cron/network extensions only | No cron setting/command audit performed; no cron changes authorised. Worker invocation remains separate |
| Recovery/deployment | Not established by schema exports | Backup/restore authority, maintenance window, deployed-code pairing and rollback-compatible readers still require confirmation |

The check reports `MATCH`, `MISSING` or `TYPE_DIFFERS` for directly required columns. A MATCH is only a type match, not a statement that all constraints/defaults/access paths are safe. Role and privilege results are metadata; they do not prove a managed Supabase API call or trigger operation will be accepted.

## All 15 migrations: baseline dependencies and existing-object changes

| File | Existing-production dependencies / changes | New feature objects / later extensions |
|---|---|---|
|0061|Uses profiles, native Auth users/sessions and auth.uid. Removes legacy vendor-cap trigger if present. Adds restrictive policies on all current public RLS tables. Replaces every current public ordinary view with its original query plus identity filter/security barrier. Adds profile-specific restrictions.|Businesses, memberships, audit and identity helper. The helper's authenticated-only EXECUTE can affect a previously granted anonymous view query; check actual access paths.|
|0062|Reads profile active/role, booking user/date/choice and preferences shift; `night` maps to night and other values to day. Does not rename existing employee shifts or modify existing bookings.|Weekly defaults, services, immutable revisions, request/audit/outbox and allocation functions.|
|0064|Reads native sessions/users and profiles for owner authorisation.|Adds fulfilment events and extends service document/fulfilment functions introduced earlier in this package.|
|0065|Reads profiles/native sessions for internal operations authority.|Delivery events and replacement of newly introduced service document/publication functions.|
|0066|Reads profiles for owner recipients; internal recipient configuration is passed by backend, not rewritten here.|Email job state, snapshot/lease/retry functions and a trigger on new vendor_services. No existing report cron is configured.|
|0067|Uses native users/sessions and installs AFTER UPDATE OF encrypted_password trigger on auth.users. Existing account metadata is read at runtime. Owner invalidation branch is policy gated.|Owner admission/recovery/audit state; replaces newly introduced owner context and adds guarded function overloads.|
|0068|Uses profiles/sessions. If Storage exists, inserts private invoice bucket (or marks a matching bucket private) and adds a restrictive policy on existing storage.objects. Requires owner-level policy privileges, not just table SELECT/INSERT grants.|Invoices, snapshots/claims/files/events/adjustments and restricted financial APIs.|
|0069|Uses profiles and established Auth/Storage integration.|Payment evidence and invoice financial extensions. Replaces functions first created by 0068; does not transfer money.|
|0070|Globally replaces shared handle_new_user and its Auth insert trigger. Adds native password and profile active/role triggers. Corrected ordinary Gmail rule and empty qualified search path are part of this file.|Staff security/operation/session/policy/event tables and status triggers on new memberships/businesses.|
|0071|Uses profiles/native sessions for existing identity checks.|Staff permissions/assignments and invalidation on new vendor_services vendor change.|
|0072|Uses booking ID/date/choice/user, profiles including meals_blocked, preferences and all legacy meal_checkins columns. Adds BEFORE INSERT/UPDATE guard on existing meal_checkins. Publication takes SHARE locks on bookings/preferences/profiles; roster capture runs for new publications regardless of scan activation.|Frozen rosters, independent scan state/audit/import/cutover, publication wrappers and active-office projection. Explicit per-service cutover is separate from installation.|
|0073|Reads existing bookings/profiles/preferences during comparison, including current eligibility and name.|Report policy/functions only; no existing financial/booking mutations.|
|0074|No extra pre-feature relation dependency beyond existing profiles.|Alters new weekly table and replaces new weekly/materialisation functions with lifecycle/readiness wrappers and new publication guard.|
|0075|Uses existing profiles/native session context plus earlier vendor objects.|Three role-workspace read functions; finance summary uses prior invoices/payments.|
|0076|Uses existing profile identity/name and earlier staff/service scopes.|One owner-scoped service-staff read function.|

Within-package function replacements are intentional and distinct from replacing pre-existing production functions. Exact order remains the [15-file package order](vendor-platform-database-package.md). There is no 0063 and no new 0077. Do not execute baseline/rollback/spike SQL or use a directory-wide push. No migration file changed during this remaining-check preparation.

## Five existing views and current code paths

The supplied production views are `v_inventory_status`, `v_latest_forecasts`, `v_monthly_spending`, `v_request_queue`, and `v_today_leave`. Current local backend routes/helpers read these via `supabaseAdmin`, including inventory/reports/forecasts/requests/cafeteria. This supports the intended backend path, but neither proves the deployed version nor excludes direct database clients or mobile clients.

0061 adds `security_barrier=true` and the vendor identity filter. It does not set security_invoker, so it must not be described as switching these views to invoker security. Existing authenticated and service-role paths and any anonymous grants must be assessed. A permission grant does not by itself prove anonymous usage; do not silently grant anon execution on the new identity helper to bypass an issue.

## Legacy scanner and report boundary

Before explicit cutover, the legacy guard is intended to fall through. On a date with a cut-over service, unmapped/ambiguous legacy writes can fail closed; it is not enough to assume a different shift is unaffected. Existing trusted roster/provenance review and explicit windows are required before cutover. New vendor staff permissions do not automatically convert a legacy vendor into an office operator.

After any cutover, every deployed attendance/report reader must use the compatible active-office projection. Disabling feature writes or reverting code must not restore raw historical check-ins as current counts. No cutover, backfill, staff attendance/photo feature, automatic count release, caller or scheduler configuration is performed by this review.

## What remains after the JSON is reviewed

Resolve concrete schema/privilege/source differences locally; refresh changed hashes and tests if needed. Confirm a recoverable backup, authorised application role and matching deployed versions. Then approve the exact missing-file application sequence with stop-on-error and per-file success recording. Smoke-test existing login/signup/booking/check-in/report behavior before approved isolated vendor acceptance. Native no-SMS staff authentication, password/reset/recovery/refresh/session behavior, effective private Storage access, physical cameras and true multi-connection locking cannot be proved by these metadata queries.

## Local validation and cleanup

The prepared SELECT executed inside a READ ONLY transaction in an isolated PGlite database with deliberately missing relations. Verified 32 checks, correct missing Auth-password-column reporting, matching existing profile IDs, empty feature collision result and existing-view dependency extraction. The fixture database was closed. This validates query execution and known edge cases, not production state. All 76 migration hashes passed. No production data/settings/accounts, migrations, frontend/mobile files or existing servers were changed; temporary preparation script removed. No commit/deployment.

## Third production metadata result reviewed — 2 December 2026

User-supplied result timestamp `2026-12-02T06:40:43.353798+00:00` (12:10 IST); database role postgres. No direct agent production connection, SQL execution or migration change during this review.

### Column and object findings

All 32 checked columns are present: 30 exact type matches, two literal type differences. Native `auth.users.email` and `encrypted_password` are varchar rather than the fixture's text. The prepared functions use compatible string assignment/comparison and trigger operations; do not ALTER native Auth column types to satisfy the overly strict check label. All 15 candidates were executed in an isolated fixture with these two columns changed to varchar(255); ordinary Gmail signup and a password-column update traversing the installed triggers passed. This does not prove the real Auth provider path.

No vendor-prefixed relation/function/policy/trigger collisions, including no `is_vendor_platform_identity`, were returned. Existing signup source/fingerprint is unchanged from the first supplied result; corrected local 0070 is still unapplied. Preferred-name and current-role helpers are SECURITY DEFINER owned by postgres. The existing preferred-name trigger fires only for preferred_name updates; new active/role triggers do not target that column. Native Storage triggers were listed, not disabled or changed.

### CONFIRMED LOCAL REPRODUCTION / INSTALLATION BLOCKER: 0061 helper EXECUTE

Every one of the five existing public views has SELECT granted to anon, authenticated and service_role in the supplied effective-privilege result. Current backend code reads these views using its service-role client. Native role memberships do not show service_role inheriting authenticated.

Prepared 0061 wraps those views with `NOT public.is_vendor_platform_identity()`, revokes the new helper's PUBLIC EXECUTE and grants EXECUTE only to authenticated. BYPASSRLS does not supply a missing function EXECUTE privilege. This creates a concrete incompatibility with the backend's view read path.

Local reproduction: create a granted existing view and the supplied role arrangement; service_role SELECT succeeds before full 0061, fails afterward with SQLSTATE 42501 naming `is_vendor_platform_identity`, and succeeds after a proposed GRANT EXECUTE to service_role inside the in-memory test only. The same fixture reproduces anon denial after 0061. No production view or grant was modified. No migration file was modified in this result-review step.

Required next local correction: add the intended service_role execution grant to 0061, add regression coverage for service-role view reads while preserving external-vendor isolation, and refresh hashes/package tests. Before any claim of complete access preservation, decide/document whether pre-existing direct anonymous view access is actually used and should remain or be intentionally restricted. Do not silently add broad public/anon permissions or remove the identity barrier as a workaround. A SELECT grant alone does not prove that the app uses anonymous queries.

### Managed-role caveat, not a proven installation failure

Postgres has required Auth table privileges but cannot use the Auth/Storage owning roles; it also has no CREATE on those managed schemas. The migrations create functions in public, not in Auth/Storage. Creating a trigger on Auth uses relation TRIGGER privileges; policy/trigger removal can also be governed by hosted Supabase extensions.

Therefore, lack of table ownership must not be reported as proof that 0068's Storage policy or 0070's existing-trigger replacement will fail. Supabase's [official Postgres configuration](https://github.com/supabase/postgres/blob/develop/ansible/files/postgresql_config/supautils.conf.j2) includes separate postgres policy grants and drop-trigger grants on managed tables. That upstream configuration is not verification of this project's active supautils settings. Managed installation and effective private file access remain acceptance gates. Never change managed ownership or grant reserved roles to bypass an error.

### Current conclusion

The supplied evidence closes the known column-presence gap and identifies a locally reproduced 0061 backend access blocker. The package is NOT ready for application. Next work is the local 0061 grant/regression correction and an explicit anonymous-access disposition; no additional broad schema export is requested by this finding. Backup/restore, deployed-code pairing, maintenance window and controlled native acceptance still remain. Staff photo attendance, automatic count release, mobile and cron configuration remain excluded.


## DB-VIEW-001 correction — 2 December 2026

The user approved the specific backend grant. Prepared 0061 now grants helper EXECUTE to authenticated and service_role. The same regression that failed with 42501 now passes; it confirms service-role normal reads, continued external-vendor filtering even under service_role, ordinary authenticated reads and unchanged anon denial. No broad permission expansion or barrier removal was made. 0061 hash/bytes refreshed. This resolves the confirmed backend grant defect locally, not the separate anonymous-access disposition or live migration/provider/backup gates. No database action occurred.


## Milestone2 automatic release prepared — 2 December2026

Current inventory77forward references/16vendor candidates includes new0077_vendor_automatic_release.sql after0076. No earlier migration was changed by this milestone. It adds default-off per-shift policy/outcome state, permits NULL audit actor only with explicit automatic provenance, shares private publication/materialisation cores with manual wrappers, enforces DB-clock windows and policy-enabled acceptance locking, revokes bypass cores, and bounds email submissions to3lifetime attempts including audited safe manual retries. No native Auth/Storage schema, employee booking/check-in data, report/cron configuration or production objects changed. Full evidence/review/caller setup/limits: [milestone2 report](vendor-platform-revision-milestone-2.md). Staff photo attendance remains planned (tentative next0078). Backup/deployed pairing/native acceptance remain pending; existing guest-auth issue remains separately tracked per user deferral, not a new SQL dependency.
