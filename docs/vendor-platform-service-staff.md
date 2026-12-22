# Service-based staff assignment — local handover

1 December2026. Local implementation of the approved service-based assignment plan. **No production database/configuration, remote migration, real account/reset, notification, cron, mobile, commit or deployment was changed.** Staff photo check-in remains a separate unimplemented proposal.

## In simple terms

The owner can now assign/change staff **inside the selected meal service**. Staff accounts, passwords and general scanning permissions stay on Staff. Dispatch stays a separate action and works without staff assignments, because the owner can scan directly.

1. Sign in as owner → Services → select the meal service.
2. Find **Serving staff** near the count/progress controls.
3. Use **Assign staff**. Ready people can be selected; unavailable accounts show why setup is needed.
4. Select a person, enter an assignment reason and confirm. Each change is saved separately.
5. Mark preparing/dispatched as before. After dispatch, **Change staff** opens the same assignment controls.
6. For replacement, add the new person, then use **Assigned staff** to remove the previous person with a reason. Prior scans remain recorded; removed staff cannot make new scans for that service.

Assignments are optional for Dispatch. No automatic weekly assignment, whole-team atomic Save, global permission grant, owner self-assignment or staff attendance check-in was added.

## Local review

Open [review home](http://127.0.0.1:5190/) or [Owner/staff sign-in](http://127.0.0.1:5190/app/vendor/login). Owner: `staff-demo-owner@example.com / StaffOwnerPassword123!`.

Choose **25 November2099** on the workspace, open Services and select Lunch. The standard seed has **Demo Staff** already assigned. It has scanning permission. **2 December2099** is an accepted/dispatched/delivered example for checking Change staff without first changing the25Nov service.

Staff: `+919900000101 / StaffDemoPassword123!` (Staff mode, India+91, national number9900000101). Staff sees its assigned service/scanner and no owner management or financial data. Full role credentials and manual workflow are in [M5 guide](vendor-platform-revision-milestone-5.md).

- **Assigned staff** shows the current team, including anyone whose access became unavailable. Assigned count and ready-account count are distinct; scanning still needs the approved window/token/cutover.
- **Assign staff / Change staff** shows additional people, with25 rows per page and Load more when needed; maximum50 rows per request. No partial page is presented as the whole team.
- **Set up [name]** opens existing staff setup, keeps the meal date and offers **Back to meal service** to reopen that same owned service. It does not silently enable permission or finish a required password change. Disabled/reset accounts may need account management on Staff first.
- Every assign/remove requires a3–500-character reason and saves one action. A lost response can retry the same action safely. Stale409 requires a fresh review and confirmation.
- Loading/unavailable reads do not display zero staff or an empty-team claim. Revoked access clears names/actions. A late service detail cannot restore the cleared service; focus during progress updates does not leave Dispatch stuck.
- Same-business count revisions keep service assignments but retain the existing fresh acceptance rule. A business change keeps the existing assignment invalidation rule. Account reset/deactivation/permission removal still overrides any saved assignment.

The seed uses fictional2099 dates and simulated identity/storage. These credentials never work in production. Do not set native-provider verification flags from this demo.

## API and schema

New owner-only read: `GET /api/vendor-platform/services/:id/staff-assignments?list=assigned|available&limit=25&cursor=<UUID>`. It verifies current native/application owner/session/business scope, requires a published service, returns bounded whitelisted name/state/permission/assignment data and no-store headers. It exposes no phone, credentials, financial/employee contact data or other business's staff. Staff/employee/legacy/finance/office/facility/admin roles do not acquire access.

Existing `PUT /api/vendor-platform/staff/:staffId/services/:serviceId` is reused with `{expected_version,active,reason}` and Idempotency-Key. The expected version belongs to the assignment, **not service progress**. Existing audit, locking, idempotency, permission and scanner rules remain.

Prepared only: **`supabase/migrations/0076_vendor_service_staff_read.sql`**. It adds one service-role-only read function. No existing tables, mutation functions, Auth/Storage trigger/policy, account/session rule, counts, billing or scheduler change. Earlier SQL files and their hashes remain unchanged. The normal panel needs the approved matching read migration/backend; missing schema shows unavailable, not a fake empty team. Local tests load it into memory only.

Inventory now76 forward local SQL files /15 vendor candidates. These are not missing-production-file counts. Remote history remains unchecked, including duplicate0041/0045/0046 and absent-number0063. Apply only the separately reviewed/approved missing package after exact-history/backup/configuration preparation; no file was applied here.

## Changes / responsibilities

|Area|Files|
|---|---|
|Bounded owner read|`backend/src/features/vendorPlatform/staffAssignmentService.js`, `staffAssignmentRepository.js`, `staffAssignmentRouter.js`; prepared0076; `backend/local/vendorOperationsStore.mjs`|
|Service panel|New `frontend/src/features/vendorPlatform/ServiceStaffPanel.jsx`, `serviceStaff.css`; `staffClient.js` factory shared by real/local clients|
|Navigation and request safety|New `serviceStaffLinks.js`; `ServiceViews.jsx` owner selection/panel and generation-guarded reads/progress; `StaffAccessViews.jsx` same-service return link/range|
|Tests|New `backend/tests/vendorServiceStaff.test.js`, `vendorServiceStaffRouter.test.js`, `frontend/tests/vendor-platform/service-staff.spec.js`, its fixture helper|
|Handover|Plan/spec checkpoints, migration inventory/hash/impact/rollout, workflow/M5/checklist and issue log|

Pre-existing uncommitted changes, favicon and saved screenshots were preserved. No production dependency, native session infrastructure or staff photo feature was installed.

## Verification

Final post-review results: **403/403 backend tests,48/48 browser journeys, frontend build, whitespace check and76/76 migration checksums passed.** The previous396/41 totals were the pre-feature baseline. Both Important review findings were reproduced RED, fixed in one pass, then the focused7 and complete48 browser suites passed. Native and human acceptance remain pending.

Build still reports existing browser-data age/large-chunk warnings. They are not new functional failures. Logs are `/tmp/vendor-service-staff-{backend,browser,build,checksums}.log`; temporary logs may be cleared by the system, so this report retains results.

Durable screenshots: [selected service](assets/vendor-service-staff/service-view.png), [assigned team](assets/vendor-service-staff/assigned.png), [after-dispatch change](assets/vendor-service-staff/change-after-dispatch.png), [mobile](assets/vendor-service-staff/mobile.png). Seeded desktop/mobile views were rendered and inspected, with no page errors or horizontal overflow. The after-dispatch screenshot is an unsubmitted form; assignments were not changed by screenshot capture.

Observed test-first checks:

- Read API/RPC/router absent → intended failures → scoped read passes, including direct wrong-role/tenant/native-session restrictions, unpublished service, read-only behavior, bootstrap/held/permission-missing accounts and keyset paging.
- Missing Serving staff UI → intended browser failures → actual owner journey passes with optional empty-team Dispatch, audited post-dispatch replacement, safe lost-response replay, old staff denied and previous scan evidence retained.
- Malformed boolean/array numeric query reproduced → strict query validation passes.
- Held successful progress detail after staffing403 reproduced service restoration → parent request generations now keep it cleared.
- Focus during held progress read reproduced permanently disabled Dispatch → progress and focus revalidation are coordinated.
- Existing scan/office/assignment/financial history and employee/legacy regressions retained; same-business revision keeps assignment version independent of service version. The combined prior M5 workflow still proves published5 versus2 scans per side bills52500paise and paid history survives cancellation.

Commands: root dummy-env `node --test backend/tests/*.test.js`; frontend `npx playwright test --config vendor-platform.playwright.config.js` and `npm run build`; root `git diff --check` and `shasum -a 256 -c docs/vendor-platform-migration-inventory.sha256`. All operational testing is local; embedded PostgreSQL and simulated Auth cannot establish native lock contention, Supabase phone/recovery/session behavior, Storage privileges or physical camera acceptance. Existing email caller/coexistence/configuration, real migration and human signoff gates remain open. No cron/provider change was made.

One fresh read-only review found no Critical issue and two Important refresh defects. Both were reproduced before the one fix pass: focusing during a pending service-open read could leave all actions disabled; a refreshed unavailable person could retain an earlier Assign confirmation. Latest refresh now releases the selection busy state, and pending confirmations are reconciled against refreshed version/active/eligibility. All7 focused browser cases pass after the fixes, including unchanged-intent lost-response retries.

Deferred minor: if the assignment feature is disabled, Services hides this panel without inline availability guidance. Check the existing staff/provider/assignment enablement gates; missing schema alone instead produces an explicit unavailable read. Native provider verification is still pending and must not be enabled from mocks. Existing M1/M3/M4/M5 limitations remain in their reports.

The reviewer checked source and focused coverage only. Full-suite execution is verified separately by the author; real native concurrency/Auth/Storage/device/deployment and user acceptance remain unverified.

## Decisions and limits

|Decision|Reason|Cost / practical limit|
|---|---|---|
|Keep existing dirty sk-kodam checkout|Preserve shared untracked foundation and user work|Scoped review instead of isolated branch|
|New prepared0076 read, existing0071 writes|Bound the service-centric list without changing authorization/mutation semantics|Matching normal backend needs separately approved schema|
|Guard parent reads/progress as well as child panel|Otherwise delayed parent data could restore a denied service or leave Dispatch stuck|Small shared-flow refactor, covered by failing-then-passing regressions|
|Retain native/deployment gates after source review|Reviewer did not run live/provider/device verification|Local/source acceptance is not production readiness|

General permissions remain separate. Replacements are separate audited add/remove actions; a temporary overlap is possible by design. To avoid a gap, add replacement first. Native in-flight scans serialize under existing locks; an already committed scan is not erased by later removal. No atomic all-team swap or new financial effect is claimed.

## Cleanup and local server state

Restarted only the isolated4011 API after automated tests, cleared synthetic fixtures/sessions, seeded the standard review dataset once, and revoked setup/visual-review sessions. Review API4011 and frontend5190 are left running. Normal4000/5173 servers and pre-existing work were preserved. No real data, remote schema/configuration, provider, cron, commit or deployment was touched. The ignored progress ledger remains because work is uncommitted.

## Next

Review this service flow and report role/date/action/expected/observed behavior. After feedback/fixes, choose whether optional automation or staff photo attendance belongs in this version; otherwise proceed to separately approved database-history/migration preparation and controlled real verification. Final web signoff precedes mobile. No later feature or real rollout is started by this handover.


## Staff camera attendance prepared locally — 2 December 2026

Latest package: **78 forward references /17 vendor candidates**, adding prepared0078 after0077. Earlier77 hashes are unchanged by this milestone. Attendance/private photos are locally implemented and policy/runtime default off, not applied remotely.0078 adds four attendance/reservation/policy/audit tables, private service-role RPCs and a separate restrictive Storage bucket policy; it replaces vendor_meal_scan only to gate staff new confirmations, leaving owner/office/history/reversal/billing rules intact. No Auth/signup trigger, old meal data, existing cron or scheduler configuration changes. Retention is unset and activation requires compatible deployed API/UI, native Auth/Storage/concurrency/device/runtime checks, approved retention and a monitored bounded cleanup caller. No migration application or production action is authorized. Current walkthrough, exact database effects, cleanup command and limitations: [Staff camera check-in](vendor-platform-staff-checkin.md). Earlier dated package counts/"planned attendance" statements describe their checkpoints, not the latest candidate inventory.
