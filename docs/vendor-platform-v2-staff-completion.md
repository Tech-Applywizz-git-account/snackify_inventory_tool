# V2 staff workflow — local completion and review guide

8 December 2026. First slice only: parallel staff work → photo attendance → scanning. No Git commit, migration, production account/data/configuration change, real notification or new dependency. Owner/admin/office/finance redesigns and invoice decisions remain pending.

## Open the two versions

Use the simulated review frontend at http://127.0.0.1:5190 and API at port 4011. API /health must identify simulated-supabase. The current review has a fictional 25 November 2099 lunch, with the simulated service clock fixed at 1:01 pm IST, within the 1–2 pm service.

1. Open http://127.0.0.1:5190/app/vendor/login and choose Staff.
2. Use country +91, phone 9900000101, password `StaffDemoPassword123!` (fictional local account only).
3. Existing login still opens the current staff landing. It is intentionally unchanged.
4. Open http://127.0.0.1:5190/app/v2/vendor/staff-home?date=2099-11-25.
5. Choose Check in and scan. Take a newly captured camera photo and confirm it. A working camera and browser permission are required; no gallery fallback.
6. After server confirmation, use the QR camera or expand Enter a meal token instead. Fixture tokens are available through the existing local scan helper; do not use real employee tokens.
7. Expand Recent confirmations and corrections for scan evidence and permitted reasoned reversal controls.
8. Use Back to my services to retain the date. Open current version returns to the matching baseline list/scanner.

Both routes use the same account and records. A successful scan is visible in the other version; it is not a separate test database or a data undo. Owner login remains `staff-demo-owner@example.com` / `StaffOwnerPassword123!`, but this first v2 slice does not provide an owner redesign. It explains that and links to the current owner workspace.

## What changed

| Before | After | Why |
| --- | --- | --- |
| Overview, assignments and scan-service lists provide overlapping starts. | V2 staff landing lists the selected day's assignments with one Check in and scan action. | Avoid repeated service selection. |
| Range filters are prominent for daily work. | Today, Tomorrow and a single explicit work date in the URL. | Faster daily entry; history/reload/back retain context. |
| Scanner exposes manual input and full recent history immediately. | Camera/attendance stay visible; manual entry and corrections are expandable. | Less competing information on phones. |
| Blocked scanner requires interpreting several sections. | Clear attendance/access/window guidance and retained existing server checks. | Explain what the staff member needs to do. |

Assignment list does not claim the scanner is ready until service-specific attendance/time checks run. Photo attendance is once per service. Owner assignment workflow, reversal permissions, office/vendor independence and billing rules were not modified.

## Files and isolation

New frontend module: `frontend/src/features/vendorPlatform/v2/` contains Frame, StaffWork, StaffScanner, Pages, policy and scoped stylesheet. Scanner is an isolated derivative of the current scanner; the current scanner and shared attendance/camera helpers are unchanged. This deliberate duplication protects baseline UI but means future security/contract fixes must be assessed for both scanners.

Only captured existing source file changed: `frontend/src/App.jsx`, with one lazy declaration and two additive routes. Baseline feature components, backend and dependency manifests match the pre-edit snapshot. Importing v2 does not redirect baseline entry points. V2 stylesheet rules are scoped beneath vendor-v2 or uniquely prefixed classes.

## Local snapshot / getting back

Snapshot: `/Users/kodamsai2gmail.com/.codex/visualizations/2026/11/23/01a20706-6215-7893-af6f-e4f1ee4a793e/vendor-v2-baseline-2026-12-08/`.

Contains source.tar.gz, SHA256 manifest.json and scope README. 264 captured files restored into a temporary directory and all hashes matched before implementation. No environment files, node_modules, uploaded images or backend utility scripts. This is not a full-repository or database backup. Source retains existing uncommitted work.

For ordinary comparison, just open the current route—no restoration needed. To remove this slice later, remove the two v2 App routes and their lazy import plus the isolated new v2 module. Compare App.jsx against the captured copy before editing. Do not blindly restore the entire archive over later work; extract to a temporary directory and compare first. Keep snapshot outside the served app and do not publish it.

## Verification

- Node policy/context tests: 2 passed. Observed failure before policy implementation, then success.
- Dedicated Playwright suite: 9 passed in 14.1 seconds against disposable localhost ports 4014/5194, fictional accounts and memory storage only.
- Cases: assignment→scanner with retained date/reload/back; attendance unlock and scan visible in baseline; denied camera and closed service; stale date response/newer access denial; owner/anonymous restriction and logout; mobile fit; mandatory password change; checked-in/window-blocked guidance; internal role restriction.
- Frontend build passed. Existing chunk-size and Browserslist warnings remain.
- Whitespace diff check passed. Snapshot comparison found only App.jsx changed among the 264 captured files.
- Mobile work/scanner screenshots inspected at 390px; no horizontal overflow. Durable screenshots: docs/assets/vendor-v2-staff/.
- Independent source reviewer found no critical/important code issues. A misleading already-checked-in blocked message was reproduced with a failing browser test, corrected, and covered by the final passing suite.

Initial browser run failed because a lazy route declaration preceded the React import under the development transform; moved it after imports and reran successfully. Not a backend or database failure.

## Limits and next work

- Existing login, password-change and baseline comparison destinations intentionally remain outside v2; password-only users cannot bypass required change.
- Today's date is real IST, while demo meals are in 2099. The direct review link selects the demo date explicitly; no hidden date fallback.
- The new list defaults to one day. Upcoming services require Tomorrow/date selection; a richer owner/upcoming workspace is later.
- Native Supabase/session revocation, physical camera/device behaviour and real migrated storage remain unverified. Camera tests use a synthetic browser video stream, not proof of attendance/liveness.
- V2-specific late scanner-write and late camera-permission navigation races were not separately exercised in this suite; the scanner retains baseline generations and unchanged tested camera/attendance helpers. Do not describe this as complete production acceptance.
- No office-scanner cutover, legacy record migration, scheduler or email changes.

Next suggested slice: owner service workspace, keeping service context while accepting latest counts, assigning serving staff, preparing and dispatching. Finance-generated invoice work remains a separate decision.
