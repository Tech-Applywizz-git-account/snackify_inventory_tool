# Vendor migration impact and the path to real testing

25 November 2026. Local code/SQL review only. Remote schema, applied migration history, deployed commit, live Auth and scheduler settings have not been inspected. **This is not approval to apply SQL.**

## What you need to review

You do not have to decide whether SQL, security or session revocation is correct by looking at screens. That is an engineering verification task. Your review answers business questions: are the right services/counts visible, can owners/staff do their work, are office/vendor confirmations separate, and does billing follow the count sent?

The “Review slowly, by role” checklist is a walkthrough, not an exam and not proof of backend correctness. Use it to understand the flow; mark questions or unwanted behavior. You can collect wider feedback after a controlled real installation and test, once the technical prerequisites below are resolved. You do not need to know every UI change in advance.

The next sequence is:

1. Review this impact guide and resolve the technical migration-history/schema blockers. Keep the local preview available for workflow questions.
2. Identify the exact production project and deployed backend/web versions; inspect migration history and schema read-only. Reconcile existing prerequisites, duplicate versions and any manual SQL. Prepare the exact missing-file list.
3. Confirm backup/recovery authority, an impact window, configuration and isolated test identities/data. Approve the exact migration package separately. Production being the only environment does not establish compatibility automatically.
4. Apply only the approved missing files, with operational features kept disabled. Smoke-test existing employee login, existing vendor login, meal booking, check-in and old reports before cutover/activation.
5. Verify native Auth/session behavior and other real database gates using the approved controlled test plan. Do not set the staff provider-verified flag based on mocks.
6. Enable only the features that passed. Use isolated test services first. Then show the working web flow to the relevant people, collect feedback, fix it and retest.
7. Approve the final web workflow. Mobile remains last.

A local demo cannot prove production behavior. Equally, do not apply all SQL blindly just to find out whether it works.

## Installation, activation and scan cutover are different

- **Installation:** SQL creates tables, functions, policies and triggers. Some shared database behavior changes immediately even with flags off.
- **Activation:** server feature flags and SQL policies enable the new operations. Installation alone does not make the normal app show all vendor features.
- **Scan cutover:** an explicit audited command moves one published service to independent office/vendor confirmations. None of these migrations invokes cutover automatically.

New vendor businesses/memberships and services are not created from old vendor profiles automatically. Old check-ins are not silently assigned to a new business. Old count-report emails are not automatically converted into published vendor revisions.

## Each file: purpose and existing database effects

| File | New feature | Existing/shared effects during installation |
|---|---|---|
|0061|Businesses, memberships and owner invitation/acceptance RPCs|Drops `enforce_vendor_profile_limit` on profiles, removing the historical global three-vendor cap. Adds restrictive policies to existing public RLS tables and profiles. Wraps **all existing ordinary public views** with a platform-identity filter and security barrier. These broad shared-object changes need real review; they are not flag-gated. No automatic role/account conversion.|
|0062|Weekly schedules, dated services, immutable count revisions, actions/outbox|Adds vendor objects and RPCs that read existing profiles, bookings and cafeteria preferences when invoked. Does not create employee bookings, publish meals or schedule cron during installation.|
|0064|Preparing/dispatched event history|Replaces the service-document RPC introduced by 0062. Existing meal-checkin history is not rewritten.|
|0065|Office observed delivery result/corrections|Replaces the new vendor document/publication functions; adds delivery history. Does not change the old booking count or derive billing from scan/delivery quantities.|
|0066|Frozen count-email tasks, leases, retries and obsolete-revision handling|Adds a revision-change guard on new vendor services. Does not alter existing cron schedules, old mail handlers or TO/CC records.|
|0067|Owner approved-session admission and recovery generations|Creates a password-update trigger on `auth.users`, replaces vendor owner context, references native `auth.sessions`. Owner policy starts disabled. The trigger is installed immediately; its owner invalidation branch is policy-gated. Native schema permissions must be verified.|
|0068|Invoice snapshots, files, approval, adjustments|Creates private bucket `vendor-platform-invoices` when Storage exists and a restrictive policy denying anon/authenticated access to that bucket. Other bucket IDs pass this additional restriction; their existing policies still apply. Existing bucket-name collisions/public status and actual Storage access must be checked. No legacy financial conversion.|
|0069|Payment evidence, proofs, reversals and clearance|Extends the feature's invoice functions/tables. No bank/UPI transfer and no old paid-history rewrite.|
|0070|Phone/password staff creation, first change, owner reset and deactivation|**Globally replaces `handle_new_user()` and the Auth user-creation trigger.** Adds password-change triggers on Auth users and status invalidation on profiles/memberships/businesses. Intended to retain baseline 0057 employee/legacy vendor creation with a reserved phone-staff branch. No accounts are created by installation. Some staff invalidation checks are intentionally not flag-gated.|
|0071|Staff scan/reversal grants and service assignments|Adds an assignment-invalidation trigger when a new vendor service changes vendor. Does not assign existing staff automatically.|
|0072|Publication roster, separate office/vendor scans, audited import and per-service cutover|Adds an insert/update guard to existing `meal_checkins`; before cutover it falls through. Replaces publication with short SHARE locks on `meal_bookings`, `employee_cafeteria_preferences`, `profiles`, and captures rosters for genuinely new revisions even with scan flags off. Adds active-office view. No old roster backfill or automatic cutover. **After cutover, old direct scanner writes may be blocked.**|
|0073|Comparison totals and matched/unmatched pages|Adds report RPCs and default-disabled report policy. No billing changes or scheduler configuration.|

New vendor tables have restricted direct client access; backend service-role RPCs enforce business/action scope. New audit/history records are immutable where specified. New policies/triggers require correct database ownership and privileges, not just the right runtime key.

## Will the old deployed app still work?

**Intended before cutover:** ordinary employee/legacy flows continue. **Not yet proven against your real database or deployed version.** The new files are mostly additive but 0061 and 0070 deliberately change shared objects. Turning flags off cannot undo those changes.

| Running combination | Expected behavior / constraint |
|---|---|
|Old backend + installed migrations, no new identities/features/cutovers|Old bookings/check-ins/reports are intended to continue. New feature is unavailable. Validate employee/legacy login, Auth user creation and existing views because shared policies/triggers changed. The old three-vendor database cap is removed regardless of old UI limits.|
|Updated backend + installed schema, feature flags off, no cutover|Old paths remain selected. Test existing behavior before enabling anything. The local preview does not establish this production result.|
|Updated backend + reviewed flags/policies + an explicitly cut-over service|New confirmations are side-specific. The old `/meal-checkin/scan` API can adapt a uniquely mapped eligible token to **office** scanning, subject to office-role/session checks and all scan gates. It is not a legacy vendor's new vendor-side permission.|
|Old backend or an old direct database client after service cutover|**Unsafe combination.** Old writes for cut-over meals can raise `SCAN_CUTOVER`; old raw reads miss new office scans and can still count reversed historical rows. Do not use this as a rollback strategy.|
|Old check-in on a proven non-cut-over shift/service|May continue through the legacy path. On a date with cutover, ambiguous/unmapped bookings fail closed; a trusted published mapping is required to preserve a non-cut-over shift. Do not assume every other same-date meal is unaffected.|

Current office authority is admin, leadership or office_boy; the old check-in route also allowed the legacy vendor role. A legacy vendor is **not** automatically an office actor or a new vendor owner/staff member. New vendor scanning uses the owner/staff service scanner and its membership/grants. This is an intentional access distinction to review with operations before cutover.

After any cutover, keep `VENDOR_MEAL_SCAN_SCHEMA_READY=true` on every updated backend instance that serves attendance, meal reports or check-in reads. The updated readers use `vendor_active_office_checkins`; vendor-side confirmations do not inflate office attendance. Disabling new scan writes/comparison must not return readers to raw `meal_checkins`. The same rule applies when rolling code back. Original rows/audits are preserved; they are not the complete current served count after cutover.

Historical imports require trusted provenance and audit review. Unclassified records are preserved in history but excluded from the active office projection after their reviewed cutover. Reconcile expected totals before enabling a real service. Do not import guesses based on a person's current role.

## What happens to old meal-count emails?

Existing report handlers and scheduler files are unchanged by this action. SQL does not stop, reschedule, call or replace the old jobs. An old deployed branch continues its old report code, assuming the existing shared schema/provider setup remains compatible.

The new vendor count workflow is different: publication freezes service counts/rates, then notification tasks send an internal copy using existing Meal bookings report TO/CC settings and a separate owner copy. Both copies use the same published snapshot. Scan comparisons do not change the published billing amount.

The new backend has these **POST** worker endpoints, protected by the dedicated vendor email Bearer secret:

- `/api/cron/vendor-meal-count`: body `{ "meal_date": "YYYY-MM-DD", "shift": "day" }` (or `night`); process the selected service's count-notification workflow.
- `/api/cron/vendor-email-retry`: empty object body; process due tasks/retries.

No existing cron was modified to call them, and migrations do not schedule them. Automatic new sending/retries need an approved caller (a scheduler/worker or explicitly controlled manual invocation). An old configured job calling only an old endpoint will **not** automatically send the new vendor email. There is no existing-wiring claim here.

Keep new count email disabled until deciding which old report remains, whether duplicate internal copies are acceptable, the exact caller/timing and recipient/sender/provider values. `VENDOR_COUNT_EMAIL_COEXISTENCE_CONFIRMED` is a required acknowledgement of that operational decision; it does not implement deduplication against an old separate report. Existing outbox tasks do not automatically run merely because a table exists. No cron code or configuration was changed.

## What is still required before applying

- Exact remote history/schema comparison, including duplicate versions 0041/0045/0046. Missing local 0063 is not a reason to invent or renumber a migration.
- Verified prerequisites through 0060, including 0054 check-ins, 0057 Auth and 0059 meal blocking; account/profile nullability and existing triggers/views/policies.
- Auth/Storage object ownership, trigger privileges, bucket collision/policies, backup/restore plan and all affected running backend versions.
- Specific approved files/checksums, disabled activation policies/flags and a safe smoke-test/stop plan. Do not run a wildcard over the migration directory or blindly re-run already applied files.
- Native phone/password/reset/session gates before staff activation; real lock/concurrency/device tests before relying on those paths.

See [draft rollout](vendor-platform-rollout.md), [migration inventory](vendor-platform-migration-inventory.json), [local review credentials](vendor-platform-web-e2e-checklist.md), and [issue log](vendor-platform-issue-log.md). The inventory hashes were refreshed for the readability/comment changes. No production SQL or configuration has been executed.

## Local verification for this readability pass

All374 backend tests passed after the migration reformat, including embedded PostgreSQL migration/role/session/scan compatibility tests. The first restricted run hit four loopback-listener permission failures; the permitted local rerun passed374/374. Migration checksum verification and whitespace checks passed. Local4011 API and5190 review frontend respond, and the fictional manual-review seed was restored. No live SQL, Auth settings, real messages, cron or deployment was changed. The existing26-browser-pass result belongs to M5 Stage1; no new browser rerun is claimed for this SQL/documentation-only pass.

## Revised milestone1 — prepared0074 (1 December2026)

`0074_vendor_weekly_lifecycle.sql` adds cancellation metadata and a private request-replay table, replaces the vendor overlap guard/materialisation/list/save functions, wraps the current vendor service document and adds a first-publication guard. It preserves the previous service document and save implementation as service-inaccessible helpers called only by definer wrappers. Existing vendor services/revisions, scans, invoices and payment rows are not rewritten or deleted. Cancelling or ending changes a weekly source's version, so existing unpublished drafts require explicit review/refresh. Published services retain their frozen basis and can still use audited revisions.

Install only after reconciling the actual earlier vendor schema through0073 and obtaining specific approval. Local migration tests can exercise0074 on a minimal fixture but do not certify its target production privileges/history. Existing Auth, raw meal_checkins and cron are not modified by0074. All earlier0061/0070/0072 impact warnings still apply. The new lifecycle endpoint and list metadata require0074; updating code alone against an older schema is not a complete rollout.

## Revised milestone4 — prepared0075 (1 December2026)

`0075_vendor_role_workspaces.sql` is a **new, unapplied** forward candidate. It requires the reviewed schema through0074 and adds three service-role-only, read-only functions:

- `vendor_workspace_context`: validates the current native/application session and authoritative profile/membership. Returns role/business scope and an access-change stamp; rejects employees and legacy vendors from management workspaces.
- `vendor_workspace_finance`: monthly submitted/returned/approved counts, exact-string approved outstanding balance and at most five scoped queue items. Reads existing invoices, audited adjustments and recorded/reversed payments; it changes none of them.
- `vendor_workspace_staff`: an owner's staff onboarding/access counts for a bounded seven-day service window. Returns no staff phones, credentials or employee details.

It does **not** add/alter tables, RLS policies, Auth/Storage triggers, account roles, employee bookings, legacy check-ins, published quantities/rates, billing history, email settings or cron. Only the three new function definitions and their execute privileges are added. Existing migration files are unchanged in this milestone. Normal role dashboards require0075 before the matching backend is enabled; missing schema must be reported as unavailable, never as zero counts. Local review loads it into memory only.

The inventory now contains75 forward files and14 vendor candidates. These are local file counts, not a list of missing production migrations. Remote history remains unknown; duplicate0041/0045/0046 and native Auth/Storage/live verification gates are unchanged. Reconcile the exact project history and approve the migration package separately before applying any candidate. Neither this report nor local passes authorise production SQL.

## Revised M5 — no SQL changes

The local workflow/review package adds no migration, trigger, RLS, Auth/Storage or backend behavior change. All75 forward-file hashes remain unchanged;14 vendor candidates through0075 are not a list of missing remote files. The significant existing impacts above still require exact-project read-only history/schema review, then separate missing-package/backup/activation/test-data approval. Old employee signup/login/MFA/booking, legacy vendor/check-in and internal reports require real smoke checks. The new email preparation/retry endpoints remain unconfigured callers; no old cron modification was made. See [revised M5 simple guide](vendor-platform-revision-milestone-5.md).

## Service-based staff assignment — prepared0076

`0076_vendor_service_staff_read.sql` adds one owner/session/business-scoped, service-role-only read RPC for assigned/available staff, bounded pagination and readiness/counts. No new tables, write commands, Auth/Storage triggers/RLS, account rules, billing history, old scan readers or cron change. Existing0071 assignment writes/audit remain. Normal panel needs approved matching schema/backend; local memory execution is not application approval. Earlier hashes unchanged; current inventory76forward/15vendor candidates, remote state unknown. See vendor-platform-service-staff.md.


## 0070 signup compatibility correction — 2 December 2026

The production source supplied on 1 December differed from the original baseline assumption. Corrected prepared 0070 preserves ordinary company signup and three non-vendor Gmail profiles; trusted vendor identities bypass the cap and their Gmail profiles are excluded from that count. Reserved phone staff creation is retained. New platform owners/staff begin inactive; profile roles/active status are never overwritten by ordinary conflict upsert. Conflicting non-vendor accounts require admin resolution. Empty search_path and qualified references are used. This still replaces a global trigger function; local tests are not native provider acceptance. Only 0070 migration code was changed; no database action occurred. See vendor-platform-database-package.md and its exact function extract.


## 0061 backend helper grant corrected locally — 2 December 2026

With user approval, added service_role EXECUTE on public.is_vendor_platform_identity in prepared 0061. The helper remains restricted; no PUBLIC/anon grant was added and the view identity filter remains. A regression first reproduced the backend permission failure, then passed after this grant. It also verifies vendor identity filtering under authenticated and service_role queries and continued anon denial. The 0061 checksum/bytes are refreshed; 0070's earlier signup correction remains unchanged. Earlier '0061 uncorrected' entries describe the prior state and are superseded here.

There are now two locally corrected migration files in the existing 15-file package: 0061 (backend helper grant), 0070 (signup compatibility). They are not separate production patches and the handle_new_user extract must not be run separately. The anonymous direct-view access disposition, backup/restore, deployed-code pairing and native/provider acceptance gates remain open. No production changes or application permission is implied.

0076 was prepared during the service-based staff assignment implementation recorded on 1 December 2026 in vendor-platform-service-staff.md. It adds one service-role-only owner-scoped read function for assigned/available serving staff on a selected published service, with readiness and bounded pagination. Existing 0071 functions perform assignment writes. It adds no tables, Auth/Storage triggers, login/reset rules, cron or staff photo check-in. It remains in the 15-file application order after 0075.


## Milestone2 automatic release prepared — 2 December2026

Current inventory77forward references/16vendor candidates includes new0077_vendor_automatic_release.sql after0076. No earlier migration was changed by this milestone. It adds default-off per-shift policy/outcome state, permits NULL audit actor only with explicit automatic provenance, shares private publication/materialisation cores with manual wrappers, enforces DB-clock windows and policy-enabled acceptance locking, revokes bypass cores, and bounds email submissions to3lifetime attempts including audited safe manual retries. No native Auth/Storage schema, employee booking/check-in data, report/cron configuration or production objects changed. Full evidence/review/caller setup/limits: [milestone2 report](vendor-platform-revision-milestone-2.md). Staff photo attendance remains planned (tentative next0078). Backup/deployed pairing/native acceptance remain pending; existing guest-auth issue remains separately tracked per user deferral, not a new SQL dependency.


## Staff camera attendance prepared locally — 2 December 2026

Latest package: **78 forward references /17 vendor candidates**, adding prepared0078 after0077. Earlier77 hashes are unchanged by this milestone. Attendance/private photos are locally implemented and policy/runtime default off, not applied remotely.0078 adds four attendance/reservation/policy/audit tables, private service-role RPCs and a separate restrictive Storage bucket policy; it replaces vendor_meal_scan only to gate staff new confirmations, leaving owner/office/history/reversal/billing rules intact. No Auth/signup trigger, old meal data, existing cron or scheduler configuration changes. Retention is unset and activation requires compatible deployed API/UI, native Auth/Storage/concurrency/device/runtime checks, approved retention and a monitored bounded cleanup caller. No migration application or production action is authorized. Current walkthrough, exact database effects, cleanup command and limitations: [Staff camera check-in](vendor-platform-staff-checkin.md). Earlier dated package counts/"planned attendance" statements describe their checkpoints, not the latest candidate inventory.

## 10 December 2026 — office scanner roster addition

Prepared **0079_office_meal_roster.sql**, ordered after 0078: one read-only, service-role-only RPC using the existing office scanner/session guard and current published manifest. It returns a full paginated booking roster with authorised employee name/code, office status, unavailability flags, separate published booked/extras counts and latest 50 reversal notes. It creates no tables, changes no existing function, and performs no application-data writes. Earlier migration contents remain unchanged. Inventory now includes 79 forward references / 18 vendor candidates. No production SQL was applied. The dated combined SQL in `rollout-runs/2026-12-07` predates 0079 and has not been regenerated; deployment packaging must include 0079 explicitly after the original prerequisites. See `vendor-platform-office-scanner-roster.md` for API/UI verification and limitations.

## 10 December 2026 — vendor full-roster comparison

Prepared **0080_vendor_comparison_roster.sql** after 0079: one service-role-only, read-only RPC for a single date/meal, including current published bookings with neither-side confirmation. Existing report policy/session/vendor ownership/staff assignment guards apply. No tables, writes or replacement functions. Snapshots protect pagination from changed rows. Earlier migration contents remain unchanged. Inventory now contains 80 forward references / 19 vendor candidates. Nothing was applied to production. The dated December 7 combined rollout SQL does not include 0079/0080; include both in future reviewed packaging. See `vendor-platform-vendor-comparison-table.md`.

Admin clarification, 10 December: prepared/unapplied 0080 now accepts optional vendor_id filtering after existing authorised scope resolution. This lets admin/office reuse the daily comparison table while keeping vendor ownership/staff assignment restrictions intact. No additional migration number, table, write or production application. Inventory/checksum for 0080 updated.

Prepared0079 overview refinement: returns full-roster per-category check-in/not-checked-in counts, frozen revision booked/extras quantities, server-clock scan status and updated time. No new tables/functions or writes beyond the already prepared read-only RPC; its inventory checksum was updated. No production SQL applied.
