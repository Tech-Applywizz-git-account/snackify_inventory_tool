# Vendor production installation checklist — current frozen package, 6 December2026

**Current authoritative package:** [6December frozen baseline and rollout](releases/vendor-web-2026-12-06/README.md). Its17-file checklist, blank execution record, operations decisions, native acceptance and fresh read-only queries supersede old counts/exclusions below. No SQL/deployment approval is implied. The prior checklist is preserved in that package as a historical record.

## Current status

**Do not apply this checklist yet.** It is the concrete runbook for later approval, not an instruction to run SQL now. Local 0061 service-role and 0070 signup corrections are prepared. Guest screens use backend APIs rather than direct anonymous view reads, but an existing guest-login identity reuse issue was reproduced during this review and remains unresolved. Production backup/restore readiness and actual deployed versions are unconfirmed.

Nothing was applied or deployed while preparing this runbook. No production identities, passwords, orders, notifications or settings were changed. No schema changes or Auth-provider settings are authorised by a passing local test.

## Before installation — record these answers

- [ ] Expected project reference `bshwmjrkweedetraukem` confirmed by project owner.
- [ ] Guest identity issue acknowledged and separately scheduled for correction before public activation; it is not a schema dependency; see [guest review](vendor-platform-guest-compatibility.md).
- [ ] Anonymous internal-view restriction accepted as intentional for the current API-based guest flow; verify any historical/deployed/direct clients before signoff. Do not grant broad PUBLIC/anon execution as a workaround.
- [ ] Recent successful backup/restore point: **UNCONFIRMED**. Record timestamp, mechanism, retention and scope. Confirm the backup includes the database/Auth state needed to recover and preserve the current signup function/trigger definitions in the recovery documentation. A function source copy alone is not a backup.
- [ ] Restore operator, procedure, recovery time and acceptable recovery point/data-loss window: **UNCONFIRMED**. Do not rehearse restoration on the only production database.
- [ ] Storage recovery scope confirmed separately. Database backups contain Storage metadata, not actual stored object bytes. Follow [official Supabase backup guidance](https://supabase.com/docs/guides/platform/backups); this review has not verified project plan or backup entitlement.
- [ ] Maintenance/low-traffic window and operations contact: **UNCONFIRMED**. Pause admin configuration changes and avoid active meal-service/cutover transitions during installation.
- [ ] Exact reviewed release artifact/backend/frontend pairing: **UNCONFIRMED**. Current local branch `sk-kodam`, HEAD `450f4b6`, contains uncommitted work; this HEAD alone does not identify the reviewed feature implementation or prove what is deployed. No commit/build/deployment was created by this runbook task.
- [ ] Migration executor is the reviewed database role/context (the supplied checks used postgres), with managed Auth/Storage permissions. Use the supported approved execution context. Do not change native table ownership, grant reserved roles, disable triggers or weaken RLS to work around a failure.
- [ ] Exact hashes match `docs/vendor-platform-migration-inventory.sha256`. It lists78 forward references but only the17 candidates below belong to this application plan. Do not execute the baseline reference list.
- [ ] Schema has not drifted or partially installed since the supplied catalog exports. Investigate unexpected objects rather than renaming/stamping history or rerunning the package.
- [ ] No secrets in review logs. No native test identity, email, booking, scan, invoice or file operation without an explicitly isolated approved plan and notification suppression.

## Deploy/install sequence — only after the above and approval

1. Finalise/test the exact compatible application artifact. Deployment itself requires its own explicit authorisation; it was not requested by preparing this runbook.
2. Keep vendor runtime flags and database policy activation disabled initially. Do not set VENDOR_STAFF_PROVIDER_VERIFIED from mocked checks. Do not enable recovery/scanning/email merely because SQL installed. Keep existing QR secrets and report schedules intact.
3. A pre-schema application deployment is acceptable only if reviewed code with those flags disabled makes no missing-schema calls and preserves old routes. Otherwise keep the old version serving while SQL is installed, then deploy the compatible reviewed version before feature activation. Record the chosen order; it is **not yet validated against production**.
4. Record the pre-install database/catalog state and agreed backup restore point. Revalidate package hashes from repository root:

   ```sh
   shasum -a 256 -c docs/vendor-platform-migration-inventory.sha256
   ```

5. Execute each full approved missing file below one at a time. Do not execute the separate handle_new_user extract: full 0070 already includes it and its trigger/grants. Each file has its own BEGIN/COMMIT. Record file, checksum, executor, timestamp and result. Stop on any error. Previously successful files remain committed; inspect actual state before continuing. Do not blindly rerun files or ignore object-exists errors.

|Order|Full file|Checkpoint after success|
|---|---|---|
|1|0061_vendor_business_memberships.sql|Businesses/memberships created; wrapped views preserve backend service-role reads; employee/internal access checked; external vendor identity barrier retained. Anonymous restriction explicitly documented.|
|2|0062_vendor_service_allocation.sql|Allocation schema/functions present; no automatic materialisation/publication/email has been scheduled.|
|3|0064_vendor_owner_fulfilment.sql|Fulfilment history/functions present; no real owner action invoked.|
|4|0065_vendor_operations_delivery.sql|Delivery schema/functions present; no existing delivery/history conversion.|
|5|0066_vendor_count_email.sql|Email tasks/functions present; no caller, sender or cron activation.|
|6|0067_vendor_owner_session_security.sql|Owner policy remains disabled; native password trigger exists under intended owner. Verify existing auth flows under approved smoke plan.|
|7|0068_vendor_invoices.sql|Invoice schema and private bucket/policy present. If bucket/policy/native privilege step fails, stop. Never make the bucket public or skip the restriction.|
|8|0069_vendor_payments.sql|Payment metadata/proof functions present; no money moved or invoice/payment history imported.|
|9|0070_vendor_staff_access.sql|Corrected shared signup/trigger/grants installed; ordinary rules/vendor exclusion retained; staff policy remains disabled. Check existing signup/login under approved test plan.|
|10|0071_vendor_staff_assignments.sql|Assignment schema/functions present; assignment policy remains disabled.|
|11|0072_vendor_meal_scan_sides.sql|Roster/scanning/legacy guard present; scan policy remains disabled; no cutover/import performed. Existing non-cutover office scanning/report reads checked.|
|12|0073_vendor_scan_reporting.sql|Comparison functions present; report policy remains disabled.|
|13|0074_vendor_weekly_lifecycle.sql|Weekly lifecycle/readiness functions present; no old published/financial snapshot rewrite.|
|14|0075_vendor_role_workspaces.sql|Three role-workspace read functions present with intended grants.|
|15|0076_vendor_service_staff_read.sql|One owner-scoped service-staff list function present with service-role execution only.|
|16|0077_vendor_automatic_release.sql|Release policy stays disabled per shift; actor-provenance checks/private cores installed; email budget capped at3; no scheduled caller activated.|
|17|0078_vendor_staff_service_checkin.sql|Attendance policy disabled/retention unset; private photo bucket/RPCs and staff-only new-scan prerequisite; no photo backfill, cleanup caller or activation.|

All files are in `supabase/migrations`. The [package guide](vendor-platform-database-package.md) links them individually. There is no 0063;0077 is automatic release and0078 is staff camera attendance, both prepared only and no instruction to replay 0056/0057/0058 or baseline SQL, repair history, use rollback files, run experimental spike SQL or do a wildcard db push.

## Post-install — existing app first

Use an approved isolated smoke plan; do not alter real employees/orders to obtain evidence. If a case cannot be isolated safely, mark unverified and keep the related rollout held.

- [ ] Existing employee and legacy-vendor sign-in/session behavior.
- [ ] Existing account creation policy, ordinary Gmail allowance, company signup and guest-only identity handling (provider verification requires approved test accounts).
- [ ] Cafeteria catalog, self-pickup status, guest order placement and own-order tracking; protect internal/vendor account emails from guest session issuance.
- [ ] Inventory, forecasts, spending report, request queue and office leave through actual authorised APIs.
- [ ] Employee meal booking/QR, existing office check-in and old internal reports without any service cutover.
- [ ] No old cron/time/configuration changes or real test notifications. Preserve current recipient settings.

## Vendor activation — separate acceptance, not automatic

Only after installation and existing-flow acceptance should approved values/policies be enabled incrementally for isolated test identities/dates. Follow the [real workflow checklist](vendor-platform-web-e2e-checklist.md). Verify owner invitation/acceptance, company/vendor identity conflicts, owner recovery/reset/native refresh/session invalidation, phone-only staff no-SMS/first-change/reset/deactivation, assignments, publication/revisions, preparation/dispatch, both independent scan sides and reversals, invoice lock/adjustment/payment/private files. Native behavior and real multi-connection races remain unverified by local tests.

Scanning requires explicit per-service trusted historical provenance/roster review, approved scan/reversal windows and cutover; installation does not perform these. Before any cutover, every deployed backend must support active-office reads. Thereafter keep VENDOR_MEAL_SCAN_SCHEMA_READY=true on readers, even if new scan writes are disabled or application code is rolled back. Do not fall back to raw check-in rows after reversals.

Email endpoints process already-published services and retries; installation is not scheduled publication or email delivery. Do not configure/alter old cron jobs. Operational callers/cadence/coexistence/senders/recipients require separate decisions. Automatic release and staff attendance are prepared in0077/0078 but remain separately gated/off. Mobile integration may begin after the shared core/native acceptance gates; stakeholder feedback can then be gathered in mobile without requiring all web cosmetic polish first.

## Stop/recovery

Stop on unexpected objects, privileges, source drift, locks/timeouts, failed existing flows or privacy failures. Keep activation off, capture a redacted error/file/checksum and inspect committed state. Do not drop new tables/history, run blanket rollback scripts, change managed ownership, stamp history or restore production without an approved recovery decision. Restoration can affect new real work since the backup; it is a project-owner action. After scan cutover, preserve compatible readers even during rollback. No destructive recovery action is authorised here.


## Latest package addition — 2 December2026

Automatic release is now implemented locally with prepared0077; candidate order is16files/77forward references. Keep SQL policy and VENDOR_AUTOMATIC_RELEASE_ENABLED off during installation; do not configure a scheduler from this runbook. See vendor-platform-revision-milestone-2.md for the secret POST endpoint, manual review/cutoff/grace/response rules, email caller/cadence launch gates and system actor provenance. All earlier native/backup/deployment gates remain. Guest-auth issue is tracked separately per user deferral, not a reason to replay or add baseline SQL.


## Staff camera attendance prepared locally — 2 December 2026

Latest package: **78 forward references /17 vendor candidates**, adding prepared0078 after0077. Earlier77 hashes are unchanged by this milestone. Attendance/private photos are locally implemented and policy/runtime default off, not applied remotely.0078 adds four attendance/reservation/policy/audit tables, private service-role RPCs and a separate restrictive Storage bucket policy; it replaces vendor_meal_scan only to gate staff new confirmations, leaving owner/office/history/reversal/billing rules intact. No Auth/signup trigger, old meal data, existing cron or scheduler configuration changes. Retention is unset and activation requires compatible deployed API/UI, native Auth/Storage/concurrency/device/runtime checks, approved retention and a monitored bounded cleanup caller. No migration application or production action is authorized. Current walkthrough, exact database effects, cleanup command and limitations: [Staff camera check-in](vendor-platform-staff-checkin.md). Earlier dated package counts/"planned attendance" statements describe their checkpoints, not the latest candidate inventory.
