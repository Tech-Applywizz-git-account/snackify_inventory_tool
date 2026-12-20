# Staff milestone M2 — scanning permissions and service assignments

Completed locally on 2026-11-24. This milestone prepares access rules and an assigned-service view. **It does not implement meal scanning, scan reversals, office/vendor scan records or count-comparison reports.** Those remain M3/M4. Billing stays based on published count/rate/extras snapshots.

## What is implemented

- Owner opens **Staff → Permissions and services**, selects a date range and configures scanning access for that business's staff member.
- `scan_meals` and `reverse_own_scans` are separate grants, both initially false. Reverse-own requires scanning permission; turning scanning off clears the reversal selection. A staff member cannot grant their own permissions.
- Owner explicitly assigns or removes individual materialised meal services. Assignment can be prepared before publication. Staff receives it only when scanning permission is on, assignment is active, the service is published and their account/session/business remain valid.
- A scanning grant alone is insufficient; an assignment alone is insufficient. Removing either blocks the next scope check and removes service data on the next list refresh. Staff list refreshes on focus and supports an explicit refresh action; this is not a push-disconnect notification.
- Owners have implicit same-business scanning scope without creating staff rows or assigning themselves. Scope helpers verify their own active profile, membership, native-session approval and business. The actual owner scanner remains M3.
- Staff sees **Assigned services** in their navigation, with published revision/date/shift, business name and final meal quantities. Unit rates, amounts, invoices, payments, attachments, employee contacts and booking rosters are not returned by these new staff reads.
- Staff password-change-only sessions, inactive accounts, foreign businesses/services and unknown native admissions stay denied. Owner-only count responses/dispatch and all financial APIs remain owner-only; this feature does not grant those actions.
- Commands have optimistic versions, required reasons, request-key replay and immutable audit events. Exact replay returns the saved result without changing current access; UI reloads current server state after writes. Stale edits require review.
- Service reassignment automatically deactivates/version-bumps existing staff assignments. Moving the service away and back cannot revive an old grant; owner must explicitly reassign it after review.

## Access and integrity details

Permissions are per staff account; assignments are per staff/service. There is no blanket future-service grant. Owners remain constrained to their own business. Disabled staff can have grants/assignments removed, but new active grants require an active staff identity. M1 resets/deactivation/session-generation rules remain authoritative; a reset does not bypass permission checks.

Owner service/access reads use a dedicated helper that locks/revalidates owner profile, membership and business rows after the existing native owner admission guard. Staff uses the existing M1 credential/status-trigger locking protocol: a guard retains the credential lock while any profile/member/business deactivation must invalidate that credential before committing. Permission and assignment rows and the service row are also held for the scope decision. Avoid adding inverse-order source-row locks to staff scope, which would conflict with the M1 AFTER triggers.

The service-only `vendor_assert_scan_scope(actor, session, service)` and `vendor_assert_scan_reversal(actor, session, service, recorded_actor)` are future write-transaction helpers, not public scan endpoints. M3 must call the guard and persist the actual event **in the same SQL transaction**, obtain recorded actor/side/service from the persisted record, and add QR/booking/manifest/window eligibility checks. A separate preflight call or cached response is not authorisation for a later write. Staff reversal helper permits only their own actor and requires the separate grant; owner can authorise same-business vendor-side corrections once actual records exist.

Published status is disclosed to staff only after grant and assignment checks. Owners may configure draft services, but no draft quantities/rates are exposed to staff. Missing access is not represented as an authorised zero-meal service. A valid full staff account with scanning disabled receives explicit false permission flags and an empty service list; per-service scope checks are denied.

## Paths and contracts

| Path | Purpose |
|---|---|
| `/vendor/staff/:staffId/access` | Owner permission and assignment management |
| `/vendor/assigned-services` | Full staff session's assigned published services |
| GET `/api/vendor-platform/staff/:id/permissions?from=YYYY-MM-DD&to=YYYY-MM-DD` | Owner current grants plus business service/assignment choices |
| PUT `/api/vendor-platform/staff/:id/permissions` | `{expected_version,scan_meals,reverse_own_scans,reason}` |
| PUT `/api/vendor-platform/staff/:id/services/:serviceId` | `{expected_version,active,reason}` |
| GET `/api/vendor-platform/assigned-services?from=YYYY-MM-DD&to=YYYY-MM-DD` | Current staff grants and minimal assigned-service summaries |

Both date endpoints require explicit valid dates, an end date on or after the start date, and at most62 inclusive days. At most two date/shift services exist per date, so the bounded response includes all matching choices. New writes require Idempotency-Key. Per-actor write throttle40/15 minutes applies; existing M1/native login limits remain unchanged. Approve operational values before activation. All responses are no-store and direct anon/authenticated access to new tables/functions is denied.

## Local review

Open http://127.0.0.1:5190/app/vendor/login. All credentials below are fictional and exist only until this preview API restarts.

**Owner**

- Choose Owner.
- Email: `staff-demo-owner@example.com`
- Password: `StaffOwnerPassword123!`
- Open **Staff → Permissions and services** for **Demo Staff**.
- Set both From date and Through date to **25 November 2099** (`2099-11-25`). Review the published lunch assignment, toggle scanning/reversal grants with a reason, remove/reassign the service.

**Staff**

- Choose Staff; country code stays **+91**.
- Phone number: `9900000101` (full identifier `+919900000101`).
- Password: `StaffDemoPassword123!` (already changed through the controlled fixture flow; not a temporary password).
- Open **Assigned services**, set both dates to **25 November 2099**.
- Use a separate browser context/window from the owner, or sign out between accounts. After owner revokes access, refresh the staff list to verify it disappears. Re-enable permission and assignment to restore access.

The clean demo starts with one published service, scanning grant enabled, reverse-own disabled and one active assignment. There is no Scan button yet. Only published quantities are shown; no employee token or roster is included. The isolated loopback API4011 and frontend5190 remain running for review. Native identities/passwords/session maps, SQL and invitation inbox are simulated; no real Supabase, SMS, email or production data was used.

## Migration/configuration — not applied remotely

Prepared `supabase/migrations/0071_vendor_staff_assignments.sql` requires reviewed0062/0067/0070 and their dependencies. It adds the assignment policy, grants, assignment records, audit/request history, private scope/read/write functions and service-move invalidation trigger. It does not change invoice/payment schemas or historical office scan records. Earlier migration files were not rewritten for M2.

Runtime `VENDOR_STAFF_ASSIGNMENTS_ENABLED` defaults off and requires the existing staff-enabled/provider-verified/session prerequisites. SQL `vendor_staff_assignment_policy.enabled` also defaults false. Neither production flag/policy was enabled here. The verified-native-phone flag remains a pending real-provider gate from M1; mocks do not satisfy it. Do not activate flags against an older/unapplied schema.

Before enabling: approve/apply exact migration dependencies after backup and separate authorisation; verify real Postgres/native session privileges and trigger behavior, actual provider phone/password/reset checks, role-management integrity, operational date/rate limits and retention. No new cron, message sender, camera package or authentication infrastructure is needed for M2.

## Validation

- 7 M2 SQL/service/router checks pass: owner implicit scope, grant/assignment combinations, defaults and separate reversal permission, exact retries/stale writes, immediate next-check revocation, foreign scope denial, restricted/inactive sessions, unpublished/foreign/moved services, immutable audit/direct-role denial and disabled endpoints.
- Local transaction tests verify required relation locks are retained, including owner profile/member/business rows and staff credentials/permission/assignment/service rows. These are not a two-connection live Postgres concurrency proof. That remains a launch check before M3 writes are enabled.
- 20 full local browser journeys pass, including owner permission/assignment edits, staff-only quantities, revocation/removal/reassignment, default-off reversal grant, privacy/self-escalation denial and mobile width; existing M1/login/recovery/finance/navigation journeys still pass.
- Full backend:341 tests,332 pass,9 unchanged baseline failures documented in earlier milestones (legacy onboarding mocks, localhost redirect expectation, enrollment status and reminder-time cases). No new failures.
- Web build passes with existing Browserslist/bundle-size warnings; `git diff --check` passes. Owner desktop and staff mobile screenshots inspected.
- Fresh read-only review identified the owner status-locking distinction; owner helper was tightened and re-reviewed with no remaining actionable issues. Staff retains the M1 status-trigger lock protocol; no redundant/inverse source locks were introduced.

## Files, cleanup and remaining milestones

New0071; staffAssignment repository/service/router; StaffAccessViews; backend/browser assignment tests. Updated staff gateway/runtime wiring, client/navigation/role-capability fields, owner/staff pages/routes and isolated local SQL harness; plan/checklist/report. Existing uncommitted work preserved. No dependencies/lockfile edits, commits, deployments, mobile, cron, production account/data/auth changes or remote migration application.

Disposable test databases close; temporary browser contexts close; generated screenshots are ignored fictional artifacts. Test preview data was reset after verification and replaced with the small demo above; only local verification sessions were revoked during fixture cleanup. No temporary password is saved in this report. Known non-temporary demo passwords are valid only in the disposable local provider.

Next milestone after review: **M3—vendor owner/staff scanner plus independent office scanning, duplicate protection, audited corrections and legacy compatibility**. M4 comparison reports and M5 controlled rollout/manual provider checks remain planned. Billing stays based on published quantities sent to the vendor, never scan totals.
