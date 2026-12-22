> **Current6December baseline:** [Frozen source and17-file rollout package](releases/vendor-web-2026-12-06/README.md). No production SQL applied. Older dated counts below are historical; use the current package for fresh read-only checks, exact order and gates.

# Vendor database package — corrected locally, 2 December 2026

**Latest local package: 77 forward references /16 vendor candidates through0077.** Automatic release is now locally implemented; no migration or scheduler was applied. Earlier dated findings below are retained history; see [milestone2](vendor-platform-revision-milestone-2.md) for current behavior and launch gates.

## Simple answer

The shared signup correction is in **0070**. Its exact function is also supplied in [handle-new-user.sql](vendor-platform-handle-new-user.sql) for review/copying. **Updating that function alone is not installation of vendor support.** It relies on the new tables and the full migration installs additional guards, trigger wiring and grants. Do not run the extract separately on the current pre-feature production database, and do not execute it again after full 0070.

The current candidate package contains 16 files below, including new0077 automatic release. No production connection, SQL execution, account creation, password change, policy activation, deployment, email or cron change was performed in this task. The earlier signup correction changed0070 and the later backend grant correction changed0061; this milestone adds0077 without further rewriting those prior files. 0063 is absent;0077 is automatic release, not staff photo attendance.

## Corrected account creation

- Ordinary company signup retains the staff default and existing leadership special case. Ordinary Gmail signup retains its three-profile allowance.
- Ordinary Gmail counting excludes **all profiles with role vendor**, including inactive/legacy vendor profiles. It does not delete, relabel or recount by current active membership. Existing non-vendor Gmail profiles still consume the ordinary allowance. No manual production role cleanup is included.
- Vendor email identities are admitted using trusted `raw_app_meta_data.role=vendor`, preserving the existing server-created legacy-vendor route as well as the new platform owner adapter. New platform owners additionally carry `vendor_platform=true` and begin inactive until acceptance. External Gmail owners bypass the ordinary allowance.
- A user-editable `raw_user_meta_data` role cannot confer vendor access. Only the trusted backend admin adapter may set the app metadata. The trigger recognises that provisioning result; it does not independently prove an invitation was delivered or accepted. Existing API admin checks and membership/acceptance remain mandatory.
- Phone-only staff requires both trusted vendor/platform metadata and an existing matching pending create operation for the phone. Staff starts inactive with NULL email. Supabase manages passwords; native no-SMS behavior is still unverified.
- Vendor creation refuses existing non-vendor profile conversion and duplicate profile email ownership. Ordinary upsert preserves an existing profile role, name/email when already present, and active status. No automatic employee/vendor conversion is performed. Same-email conflicts in Supabase Auth are also checked by the existing backend/provider flow.
- The function uses an empty search path and qualified application references. Ordinary Gmail count/check takes a transaction advisory lock to serialise competing checks; true multi-connection/native Auth verification remains pending. Trigger callers outside this path that manually edit profiles are not governed by that signup allowance.

## Exact candidate order — not authority to apply now

|Order|Full file|Purpose / material effect|
|---|---|---|
|1|[0061_vendor_business_memberships.sql](../supabase/migrations/0061_vendor_business_memberships.sql)|Businesses, memberships, restrictive legacy-table policies and wrappers around existing public views.|
|2|[0062_vendor_service_allocation.sql](../supabase/migrations/0062_vendor_service_allocation.sql)|Weekly services, dated services, frozen count/rate revisions and outbox.|
|3|[0064_vendor_owner_fulfilment.sql](../supabase/migrations/0064_vendor_owner_fulfilment.sql)|Owner response/preparing/dispatched history.|
|4|[0065_vendor_operations_delivery.sql](../supabase/migrations/0065_vendor_operations_delivery.sql)|Internal delivery-result records and audit.|
|5|[0066_vendor_count_email.sql](../supabase/migrations/0066_vendor_count_email.sql)|Email tasks, attempts and delivery/retry state; no cron configuration.|
|6|[0067_vendor_owner_session_security.sql](../supabase/migrations/0067_vendor_owner_session_security.sql)|Owner admission/recovery state and native password-change trigger.|
|7|[0068_vendor_invoices.sql](../supabase/migrations/0068_vendor_invoices.sql)|Invoice snapshots/adjustments/files and private invoice bucket policy.|
|8|[0069_vendor_payments.sql](../supabase/migrations/0069_vendor_payments.sql)|Audited external payment/proof/clearance records.|
|9|[0070_vendor_staff_access.sql](../supabase/migrations/0070_vendor_staff_access.sql)|Corrected shared signup; reserved phone staff creation, password/reset/session/status guards.|
|10|[0071_vendor_staff_assignments.sql](../supabase/migrations/0071_vendor_staff_assignments.sql)|Staff grants and individual service assignments.|
|11|[0072_vendor_meal_scan_sides.sql](../supabase/migrations/0072_vendor_meal_scan_sides.sql)|Publication roster, independent scan sides and explicit legacy cutover safeguards.|
|12|[0073_vendor_scan_reporting.sql](../supabase/migrations/0073_vendor_scan_reporting.sql)|Scoped scan comparison reads.|
|13|[0074_vendor_weekly_lifecycle.sql](../supabase/migrations/0074_vendor_weekly_lifecycle.sql)|Weekly end/cancel/readiness and materialisation controls.|
|14|[0075_vendor_role_workspaces.sql](../supabase/migrations/0075_vendor_role_workspaces.sql)|Role-specific workspace summary reads.|
|15|[0076_vendor_service_staff_read.sql](../supabase/migrations/0076_vendor_service_staff_read.sql)|Owner service-staff list read.|
|16|[0077_vendor_automatic_release.sql](../supabase/migrations/0077_vendor_automatic_release.sql)|Default-off timed fallback, system publication provenance, shared private cores and lifetime email attempt budget.|

Keep filenames and transactions intact. Never run all baseline files, rollback files, experimental spike SQL, or a wildcard `db push`. Do not replay 0056/0057/0058: the vendor enum already exists, and the actual production signup customization is the baseline preserved by corrected 0070. 0060 signatures are present, but absence of application migration history means actual dependencies must be assessed from schema effects, not just version numbers. Existing prepared files use CREATE statements and are not a blanket rerunnable script.

## Review evidence and limits

The two user-supplied production exports show no feature entry tables/functions, vendor enum present, eight required relations present, relevant meal/profile constraints, no invoice bucket collision, and native Auth table privileges for postgres. They are supplied results for the expected project, not a direct live agent connection. The actual production signup source was reviewed; no production employee/Auth/session rows were requested or copied.

The local compatibility fixture executes all 15 candidates in order against a deliberately small PostgreSQL-compatible baseline including the real role enum values and simulated Auth/Storage schemas. It tests the implemented signup branches, ordinary Gmail allowance, vendor bypass/exclusion, user-metadata spoof rejection, reserved staff phone matching, profile conflicts and ordinary-role preservation. It is not a clone/restore of production and cannot establish managed Supabase privileges, real Auth API behavior, every existing view access path or multi-connection races.

## Before any application

1. Confirm the intended production project is `bshwmjrkweedetraukem` and that its schema has not changed since the supplied checks. Review any newly discovered partial objects/errors rather than replaying files blindly.
2. Confirm backup freshness, recoverability, who can restore and an agreed maintenance window. A source-function copy is not a database/Auth/Storage backup. No destructive rollback recipe or data-loss approval is implied.
3. Confirm compatible backend/frontend versions, project/API pairing and secret configuration. Local in-memory demo accounts are not production credentials. All backend instances must support the active-office scan reader before any per-service cutover.
4. Verify the exact local hashes with `shasum -a 256 -c docs/vendor-platform-migration-inventory.sha256`. The manifest includes baseline references; it is NOT the execution list. Use only the reviewed missing candidate order above.
5. Obtain approval for the exact application package. Apply one full reviewed missing file at a time under the approved role, record success and stop on an error. Prior files commit separately; do not retry the whole directory. If partial application occurs, inspect actual schema first. Do not stamp or rename history.
6. Keep feature policies/runtime flags disabled for installation. These do not prevent global trigger/view changes, so smoke-test existing flows before activating features. Managed Auth/Storage owner privileges can still fail despite local tests; stop rather than weakening security.

## Existing-app impact and post-install checks

- 0061 wraps five current public views with a vendor identity filter and security barrier; it does not set security_invoker. Existing authenticated/anonymous access paths need checking, including whether changed function execution privileges affect a former anonymous path. It also adds restrictive policies to existing RLS tables and removes the old vendor-cap trigger if present.
- 0067/0070 install shared Auth/profile/session guards. Verify existing employee login/signup, ordinary Gmail signup policy, legacy vendor access and profile creation. Native reset/recovery/password/refresh/session revocation remains unverified. Do not mark phone authentication provider-verified based on local fixtures.
- 0068/0069 require effective private invoice/proof storage access tests. Do not make buckets public to work around failures.
- 0072 installs publication roster capture even with feature writes off and introduces legacy write guards. Installing it does not itself approve cutover, historical provenance mapping or scan windows. After any cutover, retain the compatible active-office reader on every backend even if new writes are disabled or code is rolled back.
- Existing meal reports/cron schedules are untouched by these files. The old report does not call the new vendor email endpoints automatically. New publication/email/retry invocation, operational times, destinations and coexistence need separate approved configuration. Automatic count release milestone 2 remains deferred.
- Validate ordinary employee booking/QR, old check-in and internal reports first. Then use explicitly approved isolated test identities/dates to validate owner invitation/acceptance, staff creation/reset/deactivation, assignments, service revisions, both scan sides, financial history and private files. Suppress real notifications. Fix findings before stakeholder acceptance/mobile.

Retained: dispatch without staff, audited changes after dispatch, owner scanning, separate office/vendor counts and published-count billing. Staff photo attendance is not in this package; mobile remains last.

## Cleanup

All compatibility databases were in-memory and closed by tests. No production test accounts/data were created. Test logs remain under /tmp. Existing uncommitted work is preserved. No commits or deployment were made.


## Final local verification — 2 December 2026

- Backend `npm test`: **408 passed, 0 failed**. The final run used local loopback permission for isolated HTTP tests. No production requests were made by this correction.
- New signup compatibility tests: **5 passed**, after observing three expected failures against the old 0070. They execute the whole 15-file candidate order using a fixture with the production enum values.
- Focused signup plus weekly lifecycle tests: **12 passed**.
- Initial full run exposed four localhost-bind EPERM failures and one date-dependent weekly fixture failure. Loopback permission resolved the HTTP setup issue. The fixture now selects a future Wednesday/Friday and sets the matching weekday, so its first service really is in the future even when today is Wednesday. No 0074 scheduling SQL was changed.
- All **76** manifest checksums and byte lengths verified; only the 0070 migration hash changed. Each of the 15 candidate files retains its BEGIN/COMMIT transaction boundary. The exact function extract matches the function in 0070. `git diff --check` passed.
- No frontend behavior changed, so no additional frontend build/browser run was required for this SQL correction. Native Auth/provider, true concurrency, managed privileges, production backups and stakeholder acceptance remain unverified.

Changed files: prepared 0070; new signup regression test; the date-dependent weekly test fixture; function extract; package/impact/rollout/issue-log/next-steps documents; inventory and checksum entry. The other 14 candidate migrations and baseline migration SQL were not modified.


## Remaining catalog review prepared — 2 December 2026

See [the dependency/shared-object review](vendor-platform-database-compatibility-review.md) and [the remaining single-result SELECT](vendor-platform-database-remaining-check.sql). Covers 32 required columns, existing trigger interactions, selected helper sources, effective role/schema/owner privileges, view dependencies and feature-object collisions not fully established by the earlier exports. Prepared and validated locally only; user execution/result review pending. No migration code or production object was changed in this review. The first two supplied exports remain targeted evidence, not a full production schema dump or native-provider acceptance.

## Application hold after third metadata review — 2 December 2026

The remaining production result has been reviewed. All 32 required columns exist; native email/password varchar differences passed a local full-package check and do not call for Auth schema changes. However, **0061 is not yet corrected for backend service-role reads of wrapped views**: its helper EXECUTE grant omits service_role. A local before/after test reproduced 42501 and an isolated proposed grant restored the read. Anonymous view denial was also reproduced and needs a documented access decision. See [the detailed finding](vendor-platform-database-compatibility-review.md). This blocks recommending application of the 15-file package. No migration SQL changed during this result review; earlier 408 passing tests did not cover this role combination. Do not interpret that earlier result as production compatibility signoff.


## 0061 backend helper grant corrected locally — 2 December 2026

With user approval, added service_role EXECUTE on public.is_vendor_platform_identity in prepared 0061. The helper remains restricted; no PUBLIC/anon grant was added and the view identity filter remains. A regression first reproduced the backend permission failure, then passed after this grant. It also verifies vendor identity filtering under authenticated and service_role queries and continued anon denial. The 0061 checksum/bytes are refreshed; 0070's earlier signup correction remains unchanged. Earlier '0061 uncorrected' entries describe the prior state and are superseded here.

There are now two locally corrected migration files in the existing 15-file package: 0061 (backend helper grant), 0070 (signup compatibility). They are not separate production patches and the handle_new_user extract must not be run separately. The anonymous direct-view access disposition, backup/restore, deployed-code pairing and native/provider acceptance gates remain open. No production changes or application permission is implied.

0076 was prepared during the service-based staff assignment implementation recorded on 1 December 2026 in vendor-platform-service-staff.md. It adds one service-role-only owner-scoped read function for assigned/available serving staff on a selected published service, with readiness and bounded pagination. Existing 0071 functions perform assignment writes. It adds no tables, Auth/Storage triggers, login/reset rules, cron or staff photo check-in. It remains in the 15-file application order after 0075.


### Backend-grant correction final evidence

2 December 2026: focused migration/signup tests **6/6 passed**; backend `npm test` **408/408 passed**, with local loopback permission for isolated HTTP tests; **76/76 hashes** and byte lengths verified; `git diff --check` passed. Current mobile checkout search found no references to the five affected view names, while local backend references use the service client. That search is not proof of deployed/historical client usage, so anonymous access remains an explicit disposition. Only 0061 migration code changed in this grant task, plus its regression, manifest and review docs; prior 0070 correction is retained. Local in-memory databases closed; logs under /tmp; no production connection, account, notification, migration, commit, deployment or running-server change.


## Guest review / installation checklist prepared — 2 December 2026

Current guest order/tracking uses backend APIs, including service-role reads of v_today_leave/v_request_queue; no direct anonymous internal-view read was found in the current guest screens. The specific 0061 backend grant supports that path. A separate existing guest-login non-guest identity-reuse defect was reproduced locally and is recorded as GUEST-AUTH-001. It must be addressed before claiming guest/rollout readiness. No production or application/migration code was changed by this review.

Use [the guest review](vendor-platform-guest-compatibility.md) and [the draft installation checklist](vendor-platform-installation-checklist.md). Checklist remains ON HOLD: guest identity correction, intentional anonymous access disposition, recoverable backup, maintenance window and exact deployed code pairing are not yet signed off. No migration application, native account/notification, cron or deployment approval is inferred.


## Staff camera attendance prepared locally — 2 December 2026

Latest package: **78 forward references /17 vendor candidates**, adding prepared0078 after0077. Earlier77 hashes are unchanged by this milestone. Attendance/private photos are locally implemented and policy/runtime default off, not applied remotely.0078 adds four attendance/reservation/policy/audit tables, private service-role RPCs and a separate restrictive Storage bucket policy; it replaces vendor_meal_scan only to gate staff new confirmations, leaving owner/office/history/reversal/billing rules intact. No Auth/signup trigger, old meal data, existing cron or scheduler configuration changes. Retention is unset and activation requires compatible deployed API/UI, native Auth/Storage/concurrency/device/runtime checks, approved retention and a monitored bounded cleanup caller. No migration application or production action is authorized. Current walkthrough, exact database effects, cleanup command and limitations: [Staff camera check-in](vendor-platform-staff-checkin.md). Earlier dated package counts/"planned attendance" statements describe their checkpoints, not the latest candidate inventory.
