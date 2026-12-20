# Production migration rollout checklist — prepared, not authorized

This is the current17-candidate checklist for the frozen6December web baseline. It supersedes older15/16-file counts and “attendance/automation excluded” rollout wording. **No production step below has been executed.** The next user action is the two read-only pre-install queries, not migration0061 or0070.

## A. Before any change

- [ ] Project owner confirms the intended Supabase project reference `bshwmjrkweedetraukem`; no agent direct connection is assumed.
- [ ] Run [schema drift SELECT](pre-install-schema-read-only.sql) and [bucket/history SELECT](pre-install-buckets-read-only.sql) in that dashboard. Return both JSON cells; a “query succeeded/ROLLBACK” message alone is not the result. Source definitions should be checked/redacted for secret literals before sharing.
- [ ] Compare to2December evidence: all32 baseline columns still present, view/trigger/function source/grants reviewed, no partial vendor installation/collisions; review native varchar compatibility rather than altering Auth columns. Any new object, source or privilege drift is investigated before applying.
- [ ] Reconcile application migration history if it now exists; if absent, review actual objects/definitions and prior manual changes. An empty history table does not prove the SQL is missing. Do not stamp/relabel versions to satisfy tooling.
- [ ] Approve intentional restriction of direct anonymous internal-view reads after checking deployed web, employee mobile and direct clients. Current guest screens use backend APIs; this is not proof that all deployed consumers do.
- [ ] Confirm recent recoverable database/Auth backup and separate Storage object-byte recovery scope, timestamp, restore operator, process and acceptable recovery time/data loss. Existing function source copies are not a database backup. Do not test a destructive restore on the only production project.
- [ ] Record current production frontend/backend revisions, origins/routing, all active office-scan/report readers, current migration/cron owners, native privilege/executor context and maintenance contact/window.
- [ ] Confirm frozen package hashes with verify-baseline.py. Choose compatible deployment order and source/artifact pairing. Git HEAD alone is insufficient because feature code is uncommitted.
- [ ] Approve exact missing candidate files and hashes; record human executor. Default is no migrations applied, but fresh inspection must confirm that state.
- [ ] Keep new runtime flags and SQL activation policies off. No new public vendor accounts, native test identities/messages/files/scan cutover or workers before their separate approved acceptance stage.

**STOP** if any item is unresolved. Schema preparation can continue; production installation remains on hold. The separate existing guest-auth identity-reuse defect must be addressed/dispositioned before broad/public activation; it is not an extra SQL prerequisite and is not silently fixed by this package.

## B. Choose and record deployment order

Recommended installation boundary: preflight/backup → controlled schema installation with features off → compatible backend and frontend → existing-app smoke tests → isolated vendor/native acceptance → approved staged activation.

A pre-schema compatible code deployment is an alternative only if separately validated that disabled features make no missing-schema calls and old routes stay intact. The plan does not assume that from mocked tests. No application deployment is authorized here.

Schema installation still changes shared objects while features are off:0061 wraps ordinary views/RLS and removes the old vendor-cap trigger;0067/0070 touch native Auth/shared signup and status triggers;0068/0078 add private Storage restrictions;0072 adds the legacy meal-checkin guard. Flags do not undo those changes. Choose a low-traffic window without active meal-service/cutover transitions and monitor locks; do not disable triggers/RLS or alter managed ownership to get installation through.

## C. Exact ordered candidates and old-database impact

Run only separately approved **missing full files** from `supabase/migrations`, individually, in this order. Each file has its own BEGIN/COMMIT; do not wrap all files in an outer transaction. Record results in a dated working copy of migration-execution.csv outside this frozen package. A failure in fileN does not undo successfully committed files1…N−1. Stop and inspect actual state; do not blindly rerun.

|Order|File|What it changes / checkpoint|
|---|---|---|
|1|0061_vendor_business_memberships.sql|New businesses/memberships/audit and identity barrier. **Existing:** removes old3-vendor cap trigger; restrictive policies on current public RLS tables; wraps every current ordinary public view with identity filtering/security barrier (not security_invoker). Backend service-role/authenticated helper grant corrected. Direct anon view access changes; existing client acceptance required.|
|2|0062_vendor_service_allocation.sql|New weekly defaults, dated services, immutable count revisions, requests/events/outbox; reads existing bookings/preferences. No automatic account conversion or employee booking rewrite.|
|3|0064_vendor_owner_fulfilment.sql|New preparing/dispatched event history and extensions to vendor service functions introduced above.|
|4|0065_vendor_operations_delivery.sql|New whole-service delivery/correction history; replaces newly introduced vendor document/publication functions, not employee booking quantities.|
|5|0066_vendor_count_email.sql|New snapshot/lease/retry email tasks and vendor-service publication guard; no email provider or scheduler configured.|
|6|0067_vendor_owner_session_security.sql|New owner admission/recovery/audit/policy. **Existing:** encrypted_password update trigger on auth.users. Owner policy defaults off; actual provider/session acceptance required.|
|7|0068_vendor_invoices.sql|New files/invoices/immutable versions/approvals/claims/adjustments. **Existing managed Storage:** private vendor-platform-invoices bucket/policy. Review existing matching bucket before execution; never make it public or skip policy steps.|
|8|0069_vendor_payments.sql|New payment/proof/reversal/reference/reconciliation records and invoice extensions. No money transfer or legacy finance import.|
|9|0070_vendor_staff_access.sql|New staff bootstrap/reset/session/audit/policy. **Existing:** replaces shared handle_new_user/on_auth_user_created, adds native password and profile active/role triggers. Preserves ordinary company/Gmail3 allowance excluding vendor profiles; trusted invited Gmail vendors bypass it; phone staff remain separate; no silent role conversion. No separate handle_new_user patch afterward.|
|10|0071_vendor_staff_assignments.sql|New service assignments/scan permissions/reversal permissions/audit/policy; invalidates assignments when new vendor-service business changes. Policy off.|
|11|0072_vendor_meal_scan_sides.sql|New publication roster, independent office/vendor scans, import/cutover/audit/active-office projection. **Existing:** guard trigger on meal_checkins; publication SHARE locks on bookings/preferences/profiles. Policy off and no cutover/import performed merely by installation. Legacy impact must be reviewed per date/service.|
|12|0073_vendor_scan_reporting.sql|New bounded scan-comparison/reporting functions/policy. No invoice count changes.|
|13|0074_vendor_weekly_lifecycle.sql|New weekly cancel/end/history/request state, readiness/publication wrappers; changes objects created by this package. Published/approved financial snapshots remain saved.|
|14|0075_vendor_role_workspaces.sql|Three scoped read functions for role-specific overview; no account/finance writes.|
|15|0076_vendor_service_staff_read.sql|One owner-scoped bounded serving-staff read; existing0071 performs writes.|
|16|0077_vendor_automatic_release.sql|New default-off per-shift release policy/run state; private shared publication/materialization cores and guarded manual/automatic paths; auto-source-only nullable actor fields in new vendor tables; bounded count-email attempts. No caller/cron activation.|
|17|0078_vendor_staff_service_checkin.sql|New attendance policy/upload reservations/confirmed/audit, private RPCs and separate private bucket restriction. Replaces vendor_meal_scan introduced by0072 to gate **staff new confirmations only**, including deadline recheck; owner/office/replay/reversal/history unchanged. Retention NULL/off; no attendance backfill or cleanup caller. Existing bucket-name collision intentionally stops installation.|

The frozen manifest supplies exact hashes. There is no0063; historical duplicates0041/0045/0046 are not renamed or replayed. Do not run all78 inventory references, rollback files, backend/spikes experimental SQL, standalone handle_new_user extract or a directory-wide db push.

## D. After schema installation, before vendor activation

- [ ] Run [post-install read-only SELECT](post-install-read-only.sql). Expect8 disabled policy rows, attendance retention NULL/lease300, both buckets private, intended table RLS and function grants. Record outputs; metadata is not native API acceptance.
- [ ] Confirm the full17 execution record matches actual installed definitions/privileges and frozen hashes. Do not claim a full file installed because a single sentinel table exists.
- [ ] Deploy only separately approved compatible backend/frontend artifacts and record their revisions/URLs/configuration. No local preview entrypoints, fictional credentials or clock helpers in production.
- [ ] Run existing employee/mobile/legacy authentication, profile/guest isolation, cafeteria ordering/tracking, inventory/forecast/request/leave/spending views, employee meal booking/QR, old office check-in and existing report/print/token-job smoke tests with approved safe accounts only.
- [ ] Preserve existing QR secrets, report recipients and old cron definitions. Any shared-flow failure stops new activation and enters reviewed recovery/forward-fix handling.

## E. Controlled native/vendor acceptance, then mobile

Use [live-acceptance.md](live-acceptance.md) and [operations-decisions.md](operations-decisions.md). Production-only means even localhost code against that project changes real production state. Live tests need explicit approval for designated accounts, clearly marked vendor/service dates, image/document choice, cleanup and notification behavior. Do not alter real bookings just to make a test pass.

1. Owner/native identity and invitation/recovery destination checks; no Invoice/employee account required; conflicts resolved by admin, no dual roles.
2. Approved narrow staff phone/password/no-SMS/native-session probe, then first-change/reset/logout/refresh/recovery/revocation checks. Do not set PROVIDER_VERIFIED from local tests or disable project-wide auth protections to bootstrap the proof.
3. Assignment/preparing/dispatched/replacement, owner scan fallback, service-time photo check-in and owner-only private reads. Confirm reset/deactivation prevents future operations immediately at the API guard.
4. Approve per-service roster/provenance and scan/reversal windows; cut over only the approved service; verify old/current readers, independent counts, duplicate/reversal and cross-tenant denial. No blanket legacy check-in backfill.
5. Invoice/approval/adjustment/payment/hold/private files using published billing, with payment tests explicitly fictional records—not real transfers.
6. Approve timings, safe destinations, retry settings and caller contract before testing release/email workers. Owner invitation/recovery mail is separate from count-email disablement. No old cron changes. Automatic release and its mail worker may remain off during initial manual acceptance.
7. Shared backend/native identity/camera/scanning/files and core workflow pass → mobile integration can start for stakeholder review. Web cosmetic changes can follow separately; core business/API changes get a new baseline/forward migration.

## F. Stop and recovery rules

Stop on unexpected objects/hashes/privileges, schema drift, lock timeouts, native Auth/Storage failures, leaked/private cross-tenant access, broken existing flows or uncertain notification destinations. Record timestamp, file/hash, redacted error and committed execution record. Keep new writes/workers off and preserve evidence.

Disabling runtime flags does not revert the shared signup function, wrapped views, native triggers or installed schema. Do not drop history/tables, run blanket rollback scripts, disable security or restore the only production database without an approved recovery decision. Use an explicitly reviewed forward correction or the project owner's recoverable backup/restore process. After any scan cutover, keep compatible active-office readers/schema readiness on all serving backends even if new scanning is stopped.

## Current completion record

- Local frozen candidate/source checksums and fresh automated evidence: prepared.
- Read-only pre/post SQL syntax and expected fresh policy metadata: verified only in disposable PGlite.
- Latest actual production export:2December; fresh results: **pending**.
- Recoverable backup/Storage scope/restore operator/window: **pending**.
- Actual deployed backend/frontend/artifact pairing: **pending**.
- Production migration execution: **not started**.
- Native test accounts/provider/files/photos/mail/settings/schedulers/deployment: **not authorized/executed by this task**.
- Mobile integration and stakeholder acceptance: **pending**.
