# Vendor database preparation — 1 December 2026

## Where we are

The feature has been built and checked locally. The user reports **none of its SQL files have been applied**. Production migration history and schema remain unverified. No production SQL, account change, notification, deployment or cron change was performed during this preparation.

Both local clients point to Supabase project `bshwmjrkweedetraukem`. There is no configured database connection, management login, linked CLI project or accessible dashboard session here. Application keys do not provide arbitrary SQL access. All 76 inventoried forward-file checksums passed locally; 15 are vendor-feature candidates. This verifies file integrity, not production compatibility.

## Your first action: a check, not installation

1. Open your Supabase dashboard and select the project whose reference is `bshwmjrkweedetraukem`. Confirm this is the intended production project.
2. Open SQL Editor → a new query. Paste the entire contents of [the catalog check](vendor-platform-database-catalog-check.sql).
3. Run it. It explicitly uses `BEGIN READ ONLY` and finishes with `ROLLBACK`. It reads schema metadata only, creates no objects and reads no employee, booking, authentication-user or session records.
4. Export/copy the single `preflight` JSON result and return it for review. If it errors, provide the error instead. Do not run migration files to fix a failed check. Do not include keys, passwords or connection strings.

The result includes object names, column types, trigger/function fingerprints, policy names, role/extension metadata and presence of Storage relations. Actual invoice-bucket settings require a follow-up check. It is internal technical metadata; share it only in this project review. It deliberately excludes function source, policy expressions, migration statements and personal records. These may require a targeted follow-up inspection if fingerprints or prerequisites differ.

This check discovers whether migration-history tables/columns exist. If `supabase_migrations.schema_migrations` has both `version` and `name`, we will also need a separate read-only `SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version, name;`. Do not export its `statements` column. If there is no usable history, inspect actual objects; absence of history never proves SQL was not applied.

## What happens after the result

We reconcile actual baseline effects and any existing feature objects, identify missing changes, review global Auth/Storage/view changes, and produce the exact application checklist. Duplicate historical prefixes 0041, 0045 and 0046 require reconciliation. 0063 does not exist here. **Do not run all SQL or use a wildcard database push.** Do not rename, replay or stamp baseline files to resolve a numbering collision.

Before installation: confirm a recoverable backup and restore procedure with the project owner, a maintenance window, current deployed code compatibility, the final hashes and migration role privileges. Then approve the concrete missing-file package. No production installation is authorised by this document. Apply one reviewed file at a time, check its result, and stop at an unexpected error; earlier files may already have committed, so never retry the whole batch blindly.

## Candidate feature order — subject to the database check

1. `0061_vendor_business_memberships.sql`
2. `0062_vendor_service_allocation.sql`
3. `0064_vendor_owner_fulfilment.sql`
4. `0065_vendor_operations_delivery.sql`
5. `0066_vendor_count_email.sql`
6. `0067_vendor_owner_session_security.sql`
7. `0068_vendor_invoices.sql`
8. `0069_vendor_payments.sql`
9. `0070_vendor_staff_access.sql`
10. `0071_vendor_staff_assignments.sql`
11. `0072_vendor_meal_scan_sides.sql`
12. `0073_vendor_scan_reporting.sql`
13. `0074_vendor_weekly_lifecycle.sql`
14. `0075_vendor_role_workspaces.sql`
15. `0076_vendor_service_staff_read.sql`

This is an order for review, not a command to execute all 15 now. Baseline SQL through 0060 is a dependency reference, not an instruction to replay it. Exact hashes are in [the inventory](vendor-platform-migration-inventory.json) and [manifest](vendor-platform-migration-inventory.sha256).

## What can affect the old app

- **0061:** wraps existing public ordinary views with `security_barrier=true` and a vendor-identity filter (it does not set `security_invoker=true`), adds restrictive vendor-isolation policies on existing RLS tables and removes the legacy three-vendor cap trigger. Verify existing employee/legacy access still works.
- **0067 / 0070:** add native Auth guards/triggers; 0070 globally replaces the signup handler. Employee signup/login, legacy vendor login and profile creation need real compatibility checks, even while feature flags are off.
- **0068:** creates/restricts the private invoice Storage bucket. Check existing bucket collisions and policies first.
- **0072:** adds publication roster capture and scan guards. Office and vendor confirmations stay separate. Legacy scans require explicit per-service cutover/provenance review; no automatic history conversion. After cutover, keep every deployed backend using the compatible active-office scan reader, including after disabling new scan writes.
- **Email:** installing SQL does not schedule count publication or email delivery. Existing internal report cron must be preserved. Notification endpoints need separately approved configuration/caller setup; automatic release milestone 2 is still deferred.

See [the full impact review](vendor-platform-migration-impact.md). Flags being disabled does not remove global database-trigger/view effects. Existing meals, login, check-ins and reports cannot be promised unaffected until the database and real compatibility checks pass.

## After installation, before rollout

Keep feature activation gates disabled initially. Smoke-test existing employee authentication/booking, legacy check-in and old internal count reports with the approved plan. Then test vendor invitation/login, staff phone/password/reset/deactivation, service publication/revisions, assignment, both scan sides, invoices/payments and private files with explicitly approved test identities/dates and notifications suppressed. Record failures and fix them before stakeholder signoff. Local mocked tests do not establish Supabase native authentication behavior.

Retained decisions: dispatch may proceed without staff because the owner can scan; staff may be changed after dispatch with an audit reason; scan windows still apply. Staff photo attendance is planning only and is not in this migration package. Mobile remains last, after web workflow approval. Automatic count release (milestone 2) remains a separate decision.

## Local verification

The single-result catalog SQL executed successfully in the local PGlite PostgreSQL engine with empty Auth/Storage/history schemas. It returned the expected metadata object and tolerates absent feature relations. This checks query execution only; production privileges, Supabase-specific contents and compatibility remain unverified. All 76 migration checksums and documentation whitespace checks passed.

## Files changed in this preparation

Only documentation/preflight files were changed. Feature migration SQL was not modified or applied. No secrets or production records were copied. There were no temporary production accounts or data to clean up.

## First production metadata result reviewed — 1 December 2026

Source: user-supplied catalog result, timestamp `2026-12-01T09:12:23.162257+00:00` (14:42 IST). This is supplied evidence, not a direct agent connection or independent verification of the selected project. PostgreSQL 17.6; executing database role `postgres`.

- No public vendor-prefixed relations/functions appear in the supplied catalog result. In particular, the feature entry tables `vendors` and `vendor_memberships` are absent. This supports the user's report of no feature installation; it does not independently establish every historical SQL action.
- All eight required relations in the first check are present. `profiles.email` permits NULL, relevant to phone-only staff profiles. Existing meal check-ins and meal blocking columns are present. Native phone/password/reset/recovery behavior is still unverified.
- No `supabase_migrations` relations or columns appear. The visible `auth.schema_migrations` is native Auth history and must not be used as application migration history. Do not request the application-history SELECT against a table that is absent in this result.
- The existing enabled signup trigger calls `handle_new_user()`, owned by `postgres`, SECURITY DEFINER, definition MD5 `4aa128c5a4ef972940c694d6b9cf5dd2`. Source comparison remains required before 0070 replaces it. Its EXECUTE ACL includes PUBLIC/anon/authenticated; this metadata alone does not establish an exploitable path or justify changing it during preflight.
- The legacy vendor-cap function/trigger is absent from the exported function/trigger lists. Do not assume baseline 0057/0058 were applied or replay them merely because of that absence. The role enum and signup source must be checked.
- Five ordinary public views will be within 0061's wrapper scope: `v_inventory_status`, `v_latest_forecasts`, `v_monthly_spending`, `v_request_queue`, `v_today_leave`. All have NULL relation options in this result. View source, grants and effective user access require compatibility review.
- pgcrypto, uuid-ossp, pg_cron and pg_net are installed. Their presence does not verify any report schedule; this preparation neither reads cron command secrets nor alters schedules.
- The first check exports policy fingerprints, not expressions; bucket presence/privileges and baseline constraints/function signatures are not established by it.

Next: run [the targeted follow-up SELECT](vendor-platform-database-followup.sql) in the same confirmed project and return its one JSON result. It reads metadata and only the invoice bucket's configuration, never objects/files, employee rows or Auth/session rows. It includes existing function/view/policy source; check for embedded secrets before sharing and redact secret literals if present. No migration application is recommended yet. Backup/restore readiness and deployed-code compatibility also remain open.


## Second production metadata result reviewed — 1 December 2026

Source: user-supplied follow-up JSON, timestamp `2026-12-01T10:06:15.61119+00:00` (15:36 IST). No direct production connection or mutation was performed.

### Confirmed from the supplied result

- `public.user_role` already includes `vendor`, alongside the existing employee/internal roles. Do not rerun 0056 just to add it again.
- No existing `vendor-platform-invoices` bucket was returned, so this name has no collision in the supplied result.
- The relevant booking/check-in primary keys, unique booking constraints, choice constraints and profile references are present. Preferences use `morning` / `night`; vendor services use `day` / `night`, so existing mapping must remain in place. This is not authority to rename employee shift values.
- The 0060 admin meal-policy/skip function signatures exist. Signatures alone do not verify their implementations or prove the whole baseline applied.
- Explicit `postgres` grants on Auth users/sessions include SELECT, DELETE and TRIGGER. This supports the privilege preflight but does not prove every managed Auth trigger installation or runtime provider behavior will succeed.
- No existing Storage policy was returned. Grants alone do not imply anonymous/public access when RLS applies. The new invoice bucket/policies still require real effective-access verification after approved installation.

### Installation blocker: production signup differs from the assumed baseline

The live signup source supplied here is a custom handler with `search_path=''`, qualified `public` references and an ordinary Gmail allowance capped at three profile email addresses. It otherwise restricts signup to the company domain and preserves existing roles on profile conflict. This differs from the local 0057/0058 baseline assumptions.

Prepared 0070 would replace this handler globally. Its non-vendor Gmail path rejects signup; its vendor-metadata branch and conflict role-update behavior also differ. That replacement must not be treated as a no-op for employees or legacy behavior. It affects new account creation/profile provisioning; it does not by itself prove existing Gmail password login would fail. The user has not requested removal of the production Gmail allowance.

Recommended next local correction: retain the observed ordinary signup/domain/Gmail cap/profile-conflict behavior, then add strictly authorised vendor-owner and reserved phone-staff paths. Preserve a deliberate safe search path and qualified references. Review existing-account conflict handling and do not silently convert employee identities. Review the whole combined function and update hashes only after this correction is approved/prepared. Do not install 0057/0058 to force production to match the old assumption.

Verification: in an isolated PGlite database, loaded the exact supplied signup function with synthetic Auth/profile tables and one local trigger. A synthetic Gmail insert succeeded; after replacing only the function with the exact prepared 0070 function, the same ordinary Gmail signup path was rejected. Corporate and vendor-metadata paths succeeded in this limited simulation. This reproduces the compatibility mismatch, not native Supabase acceptance. All synthetic records were in memory and the database was closed; no production accounts, provider calls or notifications were used.

### View explanation corrected

The actual 0061 SQL uses `security_barrier=true` plus `NOT public.is_vendor_platform_identity()` around existing view definitions. It does **not** enable `security_invoker`. The earlier wording in this guide was inaccurate and has been corrected; migration SQL is unchanged. Five existing view definitions were supplied, covering inventory, forecasts, spending, requests and leave. Preserve their employee/internal access while checking that external platform identities are denied. Actual application-role smoke tests remain required.

### Remaining gates

Do not apply the 15-file package yet. Resolve the signup compatibility mismatch locally, reconcile remaining baseline dependencies against actual effects rather than file numbers, and finish exact-file/code/backup/restore review. Global trigger/view changes require existing-flow smoke tests even with vendor flags off. Native phone/password, reset/session/recovery behavior and managed Auth/Storage installation remain unverified. Staff photo attendance and automatic count-release milestone 2 are still excluded. No additional production SQL or schema change is requested merely by this review.


## Local correction prepared — 2 December 2026

The signup mismatch described above is now corrected locally in prepared 0070. Ordinary Gmail retains three non-vendor slots; trusted server-provisioned vendors bypass that allowance, vendor profiles do not consume it, reserved phone staff remain supported and existing roles are not converted. The function uses an empty search path and qualified references. The exact extract and full 15-file order are in [the corrected database package](vendor-platform-database-package.md). Historical findings above describe the earlier file and are retained as evidence. No production SQL was executed. This closes the local code mismatch, not the native/production/backup acceptance gates. Do not run the function extract alone or replay old 0057/0058.


## Remaining catalog review prepared — 2 December 2026

See [the dependency/shared-object review](vendor-platform-database-compatibility-review.md) and [the remaining single-result SELECT](vendor-platform-database-remaining-check.sql). Covers 32 required columns, existing trigger interactions, selected helper sources, effective role/schema/owner privileges, view dependencies and feature-object collisions not fully established by the earlier exports. Prepared and validated locally only; user execution/result review pending. No migration code or production object was changed in this review. The first two supplied exports remain targeted evidence, not a full production schema dump or native-provider acceptance.

## Third export reviewed — application still held (2 December 2026)

All 32 required columns are present; native Auth varchar differences passed isolated compatibility checks. New blocker: prepared 0061's wrapped views call an authenticated-only helper, denying backend service_role reads. Locally reproduced before/after; proposed service-role grant tested only in memory. No migration code/prod changes in this review. Correct 0061 locally, add regression coverage and document pre-existing anonymous view access before application. Details: vendor-platform-database-compatibility-review.md and DB-VIEW-001 in the issue log. No additional broad production export requested now.


## 0061 backend helper grant corrected locally — 2 December 2026

With user approval, added service_role EXECUTE on public.is_vendor_platform_identity in prepared 0061. The helper remains restricted; no PUBLIC/anon grant was added and the view identity filter remains. A regression first reproduced the backend permission failure, then passed after this grant. It also verifies vendor identity filtering under authenticated and service_role queries and continued anon denial. The 0061 checksum/bytes are refreshed; 0070's earlier signup correction remains unchanged. Earlier '0061 uncorrected' entries describe the prior state and are superseded here.

There are now two locally corrected migration files in the existing 15-file package: 0061 (backend helper grant), 0070 (signup compatibility). They are not separate production patches and the handle_new_user extract must not be run separately. The anonymous direct-view access disposition, backup/restore, deployed-code pairing and native/provider acceptance gates remain open. No production changes or application permission is implied.

0076 was prepared during the service-based staff assignment implementation recorded on 1 December 2026 in vendor-platform-service-staff.md. It adds one service-role-only owner-scoped read function for assigned/available serving staff on a selected published service, with readiness and bounded pagination. Existing 0071 functions perform assignment writes. It adds no tables, Auth/Storage triggers, login/reset rules, cron or staff photo check-in. It remains in the 15-file application order after 0075.


## Guest review / installation checklist prepared — 2 December 2026

Current guest order/tracking uses backend APIs, including service-role reads of v_today_leave/v_request_queue; no direct anonymous internal-view read was found in the current guest screens. The specific 0061 backend grant supports that path. A separate existing guest-login non-guest identity-reuse defect was reproduced locally and is recorded as GUEST-AUTH-001. It must be addressed before claiming guest/rollout readiness. No production or application/migration code was changed by this review.

Use [the guest review](vendor-platform-guest-compatibility.md) and [the draft installation checklist](vendor-platform-installation-checklist.md). Checklist remains ON HOLD: guest identity correction, intentional anonymous access disposition, recoverable backup, maintenance window and exact deployed code pairing are not yet signed off. No migration application, native account/notification, cron or deployment approval is inferred.


## Milestone2 automatic release prepared — 2 December2026

Current inventory77forward references/16vendor candidates includes new0077_vendor_automatic_release.sql after0076. No earlier migration was changed by this milestone. It adds default-off per-shift policy/outcome state, permits NULL audit actor only with explicit automatic provenance, shares private publication/materialisation cores with manual wrappers, enforces DB-clock windows and policy-enabled acceptance locking, revokes bypass cores, and bounds email submissions to3lifetime attempts including audited safe manual retries. No native Auth/Storage schema, employee booking/check-in data, report/cron configuration or production objects changed. Full evidence/review/caller setup/limits: [milestone2 report](vendor-platform-revision-milestone-2.md). Staff photo attendance remains planned (tentative next0078). Backup/deployed pairing/native acceptance remain pending; existing guest-auth issue remains separately tracked per user deferral, not a new SQL dependency.


## Staff camera attendance prepared locally — 2 December 2026

Latest package: **78 forward references /17 vendor candidates**, adding prepared0078 after0077. Earlier77 hashes are unchanged by this milestone. Attendance/private photos are locally implemented and policy/runtime default off, not applied remotely.0078 adds four attendance/reservation/policy/audit tables, private service-role RPCs and a separate restrictive Storage bucket policy; it replaces vendor_meal_scan only to gate staff new confirmations, leaving owner/office/history/reversal/billing rules intact. No Auth/signup trigger, old meal data, existing cron or scheduler configuration changes. Retention is unset and activation requires compatible deployed API/UI, native Auth/Storage/concurrency/device/runtime checks, approved retention and a monitored bounded cleanup caller. No migration application or production action is authorized. Current walkthrough, exact database effects, cleanup command and limitations: [Staff camera check-in](vendor-platform-staff-checkin.md). Earlier dated package counts/"planned attendance" statements describe their checkpoints, not the latest candidate inventory.
