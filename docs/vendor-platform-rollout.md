# Vendor rollout preparation — draft, not permission to migrate

Status25 November2026: M5 Stage1 local preparation. **No remote history read, migration application, native account/settings change, real notification, cron configuration or deployment was performed.** Use the local walkthrough to collect workflow questions; it does not require the user to certify SQL/security correctness. Finalise the package after technical preflight and an agreed controlled real-test plan. M5 Stage2 and final web signoff remain pending.

## What has actually been inventoried

[JSON inventory](vendor-platform-migration-inventory.json) and [SHA-256 manifest](vendor-platform-migration-inventory.sha256) currently record76 local forward SQL files, including15 vendor candidates through0076 (the original Stage1 package contained73/12). Baseline files are history references, not a list to execute. Remote applied state is explicitly unknown for every entry. Rollback files and backend/spikes SQL are excluded.

Local verification, from repository root:

```sh
shasum -a 256 -c docs/vendor-platform-migration-inventory.sha256
```

The 12 vendor candidates were subsequently reformatted and annotated on25 November2026; hashes are refreshed and baseline SQL is unchanged. See [existing database and legacy compatibility impact](vendor-platform-migration-impact.md). If any SQL changes again, regenerate/review the inventory; do not apply a stale checksum package. No old migration was renamed or rewritten during Stage1.

## Migration-history blockers to resolve before approval

There are duplicate baseline numeric prefixes in this checkout:

| Prefix | Files requiring reconciliation |
|---|---|
|0041|0041_guest_meal_columns.sql;0041_meal_booking_night_shift_report_cron.sql|
|0045|0045_preferred_name_self_edit.sql;0045_token_price_db_only.sql|
|0046|0046_cafeteria_card_alnum.sql;0046_token_item_water.sql|

This is not proof that the deployed database is wrong. It means a version number alone cannot establish which local effect was applied. Read-only inspection was requested on 1 December 2026; compare actual migration history/names and schema objects against each file before proposing any installation. Do not rename/replay/stamp existing migrations just to make history look tidy.0063 is absent locally; do not invent or renumber it. Never run a wildcard over this directory.

0061 declares baseline migrations through0060 as prerequisites. Verify their actual effects individually, especially profiles/role/trigger definitions, booking IDs/preferences,0054 check-ins,0056–0058 legacy vendor behavior and0059 meal blocking. A missing dependency can cause errors; installing every file blindly can also duplicate/conflict with existing objects or change unrelated schedules.

## Candidate forward order, only after reconciliation

| File | Declared dependencies / material effects |
|---|---|
|0061_vendor_business_memberships.sql|Verified baseline through0060; businesses/memberships/profile-trigger behavior; no silent legacy conversion|
|0062_vendor_service_allocation.sql|0061; schedules, revisions, published counts/rates/extras, outbox|
|0064_vendor_owner_fulfilment.sql|0061/0062; preparation/dispatch history per revision|
|0065_vendor_operations_delivery.sql|0061/0062/0064; internal observed delivery result/history|
|0066_vendor_count_email.sql|0061/0062; count notification task/delivery state, no scheduler configuration|
|0067_vendor_owner_session_security.sql|0061/0062/0064 and native Auth schema/privileges; session admission/recovery/password-trigger behavior|
|0068_vendor_invoices.sql|0061/0062/0064/0065/0067; immutable financial snapshots and private invoice Storage policy/bucket|
|0069_vendor_payments.sql|Approved invoice/session/delivery schemas through0068; audited external payment metadata/proofs|
|0070_vendor_staff_access.sql|0061/0067 and current profile/native trigger schema; phone-only staff credentials/admission/reset guards|
|0071_vendor_staff_assignments.sql|0062/0067/0070; explicit grants, assignments, transactional scope|
|0072_vendor_meal_scan_sides.sql|0054/0059/0062/0067/0070/0071; immutable publication roster, side state/events, legacy cutover/projection|
|0073_vendor_scan_reporting.sql|0070/0071/0072; scoped comparison read RPCs and default-off reporting policy|
|0074_vendor_weekly_lifecycle.sql|0062; weekly default lifecycle, readiness and materialisation wrappers|
|0075_vendor_role_workspaces.sql|Prior service/staff/finance schema; service-role workspace summary reads|
|0076_vendor_service_staff_read.sql|0070/0071 and service context; service-role owner staffing read only|

Only missing reviewed changes may be applied after explicit authorisation. Files already applied must not be rerun merely because they appear here. Verify actual schema when history was managed manually or does not match this repository. JSON records exact local hashes/bytes; database application was not inspected or claimed.

## Configuration worksheet — approve values before activation

No secret values are included. Never paste service keys/passwords into the review log.

| Area | Configuration / required decision |
|---|---|
|Normal API/web|Correct SUPABASE_URL/ANON_KEY/SERVICE_ROLE_KEY and frontend API/project pairing; approved public app/redirect URLs. Review demo credentials cannot be used here.|
|Platform|VENDOR_PLATFORM_ENABLED; VENDOR_PLATFORM_APP_URL|
|Operations|VENDOR_SERVICE_ALLOCATION_ENABLED; VENDOR_SERVICE_FULFILMENT_ENABLED; VENDOR_SERVICE_DELIVERY_ENABLED|
|Owner Auth|VENDOR_OWNER_SESSION_GUARD_ENABLED; VENDOR_OWNER_RECOVERY_ENABLED; SQL vendor_auth_policy.enabled. Direct native recovery/password/refresh bypass must be checked.|
|Staff Auth|VENDOR_STAFF_ENABLED; VENDOR_STAFF_PROVIDER_VERIFIED; VENDOR_STAFF_PASSWORD_MIN_LENGTH; VENDOR_STAFF_TEMP_SECONDS; VENDOR_STAFF_SESSION_SECONDS; SQL vendor_staff_policy.enabled. Approve phone policy, strength/expiry/session/rate values. The provider-verified flag must not be set from local mocks.|
|Assignments|VENDOR_STAFF_ASSIGNMENTS_ENABLED; SQL vendor_staff_assignment_policy.enabled|
|Scanning|VENDOR_MEAL_SCAN_SCHEMA_READY; VENDOR_MEAL_SCANNING_ENABLED; SQL vendor_meal_scan_policy.enabled; existing QR key handling; explicit per-service opening/closing/reversal UTC instants and late-night policy|
|Comparison|VENDOR_SCAN_COMPARISON_ENABLED; VENDOR_SCAN_REPORT_MAX_DAYS; VENDOR_SCAN_REPORT_MAX_PAGE_SIZE; SQL vendor_scan_report_policy enabled/max_days/max_page_size. Hard ceilings62 days/200 rows are limits, not approved production choices.|
|Invoices/payments|VENDOR_INVOICES_ENABLED; VENDOR_INVOICE_BILLING_BASIS_CONFIRMED; VENDOR_INVOICE_MAX_BYTES; VENDOR_PAYMENTS_ENABLED; VENDOR_PAYMENT_PROOF_MAX_BYTES; private bucket vendor-platform-invoices and effective restrictive policies, integrity checks and provider permissions|
|Count email|VENDOR_COUNT_EMAIL_ENABLED, VENDOR_COUNT_EMAIL_SECRET, VENDOR_PLATFORM_APP_URL, VENDOR_COUNT_EMAIL_SENDER, VENDOR_COUNT_EMAIL_MAX_ATTEMPTS, VENDOR_COUNT_EMAIL_RETRY_SECONDS, VENDOR_COUNT_EMAIL_LEASE_SECONDS, VENDOR_COUNT_EMAIL_TIMEOUT_MS and VENDOR_COUNT_EMAIL_COEXISTENCE_CONFIRMED contract in countEmailRuntime.js; existing internal TO/CC settings and approved sender/provider. No existing cron is changed or configured in this phase.|
|Operations/support|Retention, privacy, audit access, account-conflict resolution, escalation/held-reset handling, log redaction, historical mapping/cutover owner, allowed invoice/proof limits|

Local fixture values/passwords/windows are deliberately fictional. They do not approve real policy values. Published-count billing, independent office/vendor confirmations, India default and owner-managed staff were already chosen; preserve those decisions.

## Important effects even while flags are off

False runtime flags are not a substitute for database review.0061/0067/0070 change profile/native-auth trigger behavior.0068 restricts direct Storage access to a private bucket.0072 captures manifests for genuinely new publications unconditionally and takes publication locks; old revisions are not silently backfilled. Existing company/legacy workflows and actual migration-role privileges must be checked before applying these changes.

0072 cutover is per service, with explicit audit approval. Review `vendor_scan_import_review` output, classify only trusted contemporaneous office provenance or explicit unclassified records using the audited import command, and block unmapped/ambiguous data. Do not infer historical role/shift from today's profile. Approve windows and expected version before `vendor_scan_cutover`. Do not transfer evidence silently across businesses.

After any cutover, **keep VENDOR_MEAL_SCAN_SCHEMA_READY=true** so existing serving/attendance consumers read active office state, including reversal. Turning new scan/comparison writes off must not restore reversed original rows. This dependency applies to code rollback too.

## Stage2 procedure — not executed

1. Obtain approval for the specific project, read-only applied-history/schema inspection, backup plan, final hashes/files, configuration values and controlled test identities/data. Being the only production project does not imply blanket permission.
2. Inspect migration history/schema metadata without exporting accounts, password hashes or tokens. Identify duplicate-version effects and unknown/missing prerequisites. A history table may not exist for manually applied SQL; absence of history is not proof that schema effects are absent.
3. Take and verify an appropriate database/Storage/Auth recovery backup with the project owner, restore plan and restore authority. Record retention/recovery point and a maintenance/impact window. Do not promise that dropping new tables reverses native Auth or financial history safely.
4. Apply only approved missing forward changes in reviewed order, under the authorised migration role. Stop at unexpected objects/dependencies/errors; do not stamp/retry the whole directory. Check native auth.sessions/users privileges/triggers and private Storage policies explicitly.
5. Keep operational feature policies/flags disabled until their acceptance gates pass. Review trigger effects and smoke-test existing employee/legacy behavior under an approved safe plan; do not silently change global Auth/provider settings.
6. Run the separate real acceptance matrix: no-SMS phone/password, first change, reset/deactivation/direct SDK recovery/refresh, native session rejection, real multi-connection races, private files, camera/devices, report compatibility and financial invariants.
7. Test only explicitly approved isolated identities/service dates/bookings with notification suppression and no effect on real employee meals/attendance/invoices. If a synthetic booking or provider check cannot be safely isolated, stop that case and mark unverified. Do not build custom Auth or create real employee accounts to bypass a blocker without a separate design/approval.
8. Log evidence/fixes, clean up/revoke only approved test identities, preserve referenced audit/financial records and complete role-by-role manual signoff. Enable only verified features with approved values. Mobile remains unstarted until web signoff.

## Rollback/stop plan

- Stop feature entry/writes through reviewed flags/policies, preserving the active-office reader after cutover.
- Revoke compromised/test access using the approved native/application contract; preserve evidence. No automatic table/history deletion or unaudited payment/scan changes.
- Keep a code version compatible with the applied schema/projection. A pre-cutover code rollback that reads raw legacy rows is unsafe after reversals/cutover unless explicitly handled.
- Native trigger/Auth and Storage changes need their own reviewed recovery procedure/privileges. Destructive restoration and data-loss tradeoffs require explicit project-owner approval.
- Recheck normal employee/legacy functionality, notifications suppression and finance locks before reopening. Record what remains disabled/unverified.

See [manual review and credentials](vendor-platform-web-e2e-checklist.md), [issue log](vendor-platform-issue-log.md), [proposed workflow](vendor-platform-approved-workflow.md) and [Stage1 evidence](vendor-platform-m5-stage-1.md). No item in this draft authorises remote execution.

## Revised milestone1 checkpoint — 1 December2026

Prepared candidate0074 follows verified0061–0073 and adds weekly default lifecycle/readiness metadata only. No remote application occurred. Review [milestone1 report](vendor-platform-revision-milestone-1.md) and the added impact section before finalising any package. Earlier12-file/73-file counts above describe the original Stage1 inventory; the refreshed manifest now includes13 vendor candidates/74 forward files. Existing Auth/Storage/cutover and duplicate-history gates are unchanged. No new scheduler, automatic count release or role dashboard is enabled by this milestone.

## Revised milestone3 — no new SQL

The manual daily summary/page reuses existing reviewed schema/RPCs through0074 and adds no migration. Existing hashes remain unchanged. Normal operation still requires the earlier approved schema/configuration gates; local success is not a migration authorisation. No scheduler/provider configuration or automatic count release is introduced. See vendor-platform-revision-milestone-3.md, including the legacy pre0074 vendor-status warning and live-verification limits.

## Revised milestone4 — role workspaces and prepared0075

Role-specific home summaries add the read-only `GET /api/vendor-platform/workspace?date=YYYY-MM-DD` endpoint and prepared0075 context/finance/staff summary functions. Apply only the separately approved missing migration package after actual-history reconciliation, before exposing the matching normal workspace backend. Local memory tests are not native Auth or production acceptance. Current manifest:14 vendor candidates,75 forward files; earlier SQL hashes unchanged. See vendor-platform-revision-milestone-4.md and the0075 impact section. Existing activation flags remain gates; no cron, automatic count release, staff phone-provider verification or mobile rollout is implied.

## Revised M5 — manual review package and exact remaining operations

M5 changes no migration or backend/provider/cron configuration. Current75-file/14-candidate hashes are verified locally; remote history remains unknown. [Revised M5](vendor-platform-revision-milestone-5.md) separates portal publication from email preparation/delivery: POST `/api/cron/vendor-meal-count` processes an already-published date/shift, and POST `/api/cron/vendor-email-retry` processes due safe retries. Both need dedicated bearer authentication and approved sender/provider/limits/TO-CC/coexistence settings. The old internal report cron does not invoke these endpoints; an approved caller must be selected and verified separately. No cadence or new timetable was configured. M2 automatic review/buffer/release is not implemented. Preserve old report/check-in behavior and the compatible active-office reader during any eventual approved cutover. Local business review can precede technical preflight; real stakeholder acceptance can follow controlled real installation/testing. Neither path is permission to run all SQL.

## Service-based staff assignment — local panel / prepared0076

Current inventory76forward files/15vendor candidates includes prepared0076 read-only service-staff RPC. Apply only the exact approved missing package after actual-history reconciliation; no remote application occurred. Existing Staff/Dispatch/scan/financial behavior remains, with service-side assignment UI reusing existing writes. Staff photo attendance remains unimplemented; no new caller/cron/Auth/provider/Storage setting here. See vendor-platform-service-staff.md for local evidence, limits and user review.

## Database preparation resumed — 1 December 2026

The user reports that none of the feature SQL has been applied. This is recorded as user-provided history, not a verified schema result. Both local client configurations point to project `bshwmjrkweedetraukem`; no database connection, management token, linked CLI project or dashboard session is available to this session. Local checksum verification passed for all 76 forward files. No remote SQL was run and no migration file was edited in this preparation step.

Start with [the database handover](vendor-platform-database-next-steps.md) and its single-result read-only catalog check. Existing migration-history reconciliation, backup, Auth/Storage compatibility and controlled real-test gates remain open. Keep dispatch without staff and audited staff changes after dispatch as agreed; staff photo attendance is excluded from this 15-file package.


## Corrected signup / full package — 2 December 2026

Prepared 0070 now preserves the production ordinary Gmail allowance while excluding vendor profiles and retaining trusted vendor provisioning. No other migration code changed in this correction. Manifest/hash entry refreshed for 0070 only. Use [the corrected 15-file handover](vendor-platform-database-package.md), not the standalone function extract, for eventual approved installation. The exact extract is for review and already included in full 0070; do not apply it independently or replay baseline signup migrations. Live/provider/backup/deployment gates remain pending.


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
