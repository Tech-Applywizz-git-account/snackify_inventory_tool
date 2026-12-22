# Revised milestone 4 — useful workspaces by role

Local implementation, 1 December 2026. This milestone builds useful role home pages on the existing vendor workflows. Automatic count release (milestone2) remains deferred. No production project was inspected or changed; no remote SQL, accounts/password resets, Auth settings, real notifications, cron, mobile, commits or deployment were performed.

## In simple terms

Each person now opens a home page showing their relevant work and links to the correct existing screen. Opening or refreshing a workspace changes nothing and sends no email. Existing approval, scanning and financial rules remain authoritative.

| User | Useful home content | Where the action happens |
|---|---|---|
|Admin / leadership|Selected-day setup/publication/response/email exceptions; monthly invoice status; setup links|Daily meals, Weekly setup, Businesses, existing finance and operations screens|
|Vendor owner|Own published services and response/preparation tasks; own scanner; staff onboarding counts; monthly invoices and statement|Services for acceptance/preparing/dispatched; scanner for confirmations; existing Staff/Invoices/Statement pages|
|Vendor staff|Only assigned published services and permitted scanner links; guidance when permission or assignment is missing|Assigned services/scanner; required first password change remains restricted; no finance or owner management|
|Office boy|Office scanner links, selected-day office/vendor totals, delivery work|Office scanner/comparison and existing delivery screen; corrections/reversals keep their existing permission/reason checks|
|Facility manager|Delivery results and pending delivery work|Deliveries; no scanning, allocation or finance access|
|Finance|Selected-month invoice queue, submitted/returned/approved counts, exact outstanding balance and payments links|Existing invoice reconciliation/payment screens; no scanner or allocation authority|
|Ordinary employee|No vendor management workspace|Existing employee booking flow remains separate|
|Legacy vendor|No new platform workspace from the legacy role alone|Existing authenticated legacy entry remains separate|

Owners can scan their business's eligible services without a staff assignment. Staff need **both scanning permission and an active service assignment**. These home pages do not grant either permission. Office and vendor scans remain independent; billing continues to use the published count/rate revision, never scan totals.

## What changed on screen

| Before | After | Purpose |
|---|---|---|
|Internal Overview was mainly a numbered section directory|Role-specific Next actions and status cards, followed by Quick links|See useful work before choosing a section|
|Owner home mainly showed profile/account details|Service tasks, scanner readiness, staff onboarding and monthly finance added|Connect the business home to daily work|
|Staff could be redirected straight to Assigned services|A staff workspace remains available as Overview|Explain permission/assignment setup and offer eligible scanners|
|Task links could lose their date/month|Destination forms initialise from validated task context|Open the relevant day or billing month|
|A late owner profile response could restore details after denial|Owner context reads use generations; workspace denial invalidates pending reads|Keep revoked details cleared|
|Disabled operations could still be suggested as tasks|Preparation/dispatch and delivery tasks use the destination's existing gates|Avoid offering unavailable operations; readable delivery history remains available|

The existing Snackify header, role navigation, account menu and return navigation remain. Cards use compact green/slate styling, readable meal/date labels, keyboard focus indicators and a single-column layout on narrow screens. Existing detailed controls, camera handling and login/mode-switch behavior are reused.

## Dates, limits and failure behavior

- **Workspace date** defaults to today in IST. Service/assignment/delivery cards cover that day plus six days (at most14 lunch/dinner slots). Change the date to review another window.
- Scan comparison totals cover the **selected day only**. Finance covers the **selected calendar month**, not all-time outstanding balances.
- Next actions show at most10 items; the invoice queue contributes at most5 items. Labels explain the limits. Open the full destination for the complete list.
- The read-only API is `GET /api/vendor-platform/workspace?date=YYYY-MM-DD`. It validates identity/session and authoritative profile/membership, internal MFA level, current staff restrictions and feature gates. It rechecks access after gathering the data.
- Staff/office/facility DTOs exclude financial fields, invoice documents, employee contacts and credentials. Owners are scoped to their one business. Finance does not gain allocation/scanner rights.
- Responses are `no-store`; changing filters, refresh, focus and access errors invalidate old workspace reads. A401/403 clears workspace data; owner-context denial also clears the older profile cards.
- Disabled/unavailable sections are labelled. A failed finance read does not become a zero balance. A valid empty service list is different from a failed section; one copy limitation is recorded below.
- The workspace itself creates no draft, publishes no count, records no scan, accepts no revision, grants no access and prepares/sends no notification. Mutations stay on existing screens with their own current guards/version checks.

## Migration and existing database impact

New **prepared only** file: `supabase/migrations/0075_vendor_role_workspaces.sql`. It adds three read-only, service-role-only functions for authoritative workspace context, monthly finance summary and owner staff-onboarding counts. It does not alter existing tables, RLS, Auth/Storage triggers, roles, published/billing history, bookings, legacy scans or cron.

The normal backend needs the reviewed schema through0075 to serve these new summaries. Local review executes the candidate in memory. **Nothing was applied remotely.** Before any real deployment, separately reconcile actual project history, review dependencies/privileges and approve the exact missing migration package. Do not blindly run every local SQL file. Current inventory:75 forward files,14 vendor candidates; duplicate baseline prefixes0041/0045/0046 and missing-number0063 remain history-review gates, not automatic fixes.

All earlier SQL hashes remain unchanged in M4. See [impact guide](vendor-platform-migration-impact.md), [inventory](vendor-platform-migration-inventory.json) and [rollout](vendor-platform-rollout.md).

## Verification and review

This document is a local implementation handover, not production/native acceptance.

- Baseline before M4:387 backend tests and33 browser journeys/build passed.
- New context/summary tests first failed for the missing implementation, then passed. New role-home browser checks first failed for missing cards, then passed.
- Independent read-only review found three Important issues: disabled fulfilment task, disabled delivery task, out-of-order owner context restoration. All three were reproduced before the single fix pass. Two smaller items are deferred below.
- Exact balances are exercised above JavaScript safe integer precision. Tests also cover staff permission revocation/deactivation, password-only access, forged/ordinary/legacy roles, owner isolation, internal MFA, unavailable sections and date/month links.
- Existing backend/browser journeys retain employee/legacy entry separation, staff reset/first-change, owner response/preparing/dispatched, separate scans/reversal, invoice reconciliation and payments. These use synthetic identity, embedded PostgreSQL and mocked providers.

Final post-fix results: **396/396 backend tests,39/39 browser journeys, frontend production build, whitespace check and75/75 migration checksums passed.**

Commands (from repo root unless noted):

```sh
DOTENV_CONFIG_PATH=/dev/null SUPABASE_URL=http://127.0.0.1:1 SUPABASE_SERVICE_ROLE_KEY=dummy-no-network SUPABASE_ANON_KEY=dummy-no-network node --test backend/tests/*.test.js
# From frontend:
npx playwright test --config vendor-platform.playwright.config.js
npm run build
# From repository root:
git diff --check
shasum -a 256 -c docs/vendor-platform-migration-inventory.sha256
```

The first sandboxed full run had loopback-listener permission failures; the authorised loopback reruns passed. During the fix pass, a duplicate cleanup fragment caused a JSX parse error; it was removed, then the build and full39-browser suite passed. No production code guard was relaxed for either environment/test failure.

Build warnings about browser-data age and large chunks remain; they do not establish a new functional failure. Real Supabase phone/password without SMS, recovery/direct-SDK behavior, native refresh/revocation/trigger privileges, real database lock contention, physical camera acceptance and real notification delivery remain unverified launch gates. No mocked result sets `VENDOR_STAFF_PROVIDER_VERIFIED` in a real environment.

## Local review and credentials

Open [review home](http://127.0.0.1:5190/). Internal roles use [local role sign-in](http://127.0.0.1:5190/local-role-login); owner/staff use [actual web Vendor access](http://127.0.0.1:5190/app/vendor/login).

All accounts below are fictional and only work in the seeded, isolated local review API:

|Role|Identifier|Password|
|---|---|---|
|Leadership|admin@example.com|LocalAdmin123!|
|Admin|platform-admin@example.com|LocalPlatformAdmin123!|
|Owner|staff-demo-owner@example.com|StaffOwnerPassword123!|
|Other owner|other-owner@example.com|OtherOwnerPassword123!|
|Staff|+919900000101|StaffDemoPassword123!|
|Finance|finance@example.com|LocalFinance123!|
|Office|office@example.com|LocalOffice123!|
|Facility|facility@example.com|LocalFacility123!|

Staff login defaults to India(+91); enter9900000101 in the national-number field. No SMS is sent. The employee fixture `employee@example.com / LocalEmployee123!` is for access-denial checks, not a complete real employee login demo.

Review slowly:

1. Admin/leadership: Overview → select25 November2099 → Refresh → Next actions / Daily meals. Follow Review daily meals and check that the same date is selected. Weekly setup remains separate.
2. Owner: Overview →25 November2099 → inspect response/scanning/staff tasks → follow a task. That service is awaiting response; accepting and preparing/dispatched still happen on Services with the current revision.
3. Staff: Overview →25 November2099 → open the assigned vendor scanner. No invoice/payment controls or data should appear. Compare with owner permission/service setup.
4. Office: Overview →25 November2099 → inspect office scanner and separate comparison counts. Facility should show delivery work without scanners or finance.
5. Finance/owner: select2 December2099 → inspect December invoice status → follow the monthly link. Seeded December includes a submitted invoice and a separate paid example. Invoice details show published-basis reconciliation; no new automatic PDF generation is introduced.
6. Other owner: check that main business services/staff/invoices stay hidden. Log out through Account menu between roles. The review helpers/banner are local-only, not production navigation.

The seed uses far-future dates to keep fictional service windows stable. Dates are intentional, not real operational settings. Scanning still requires eligible token/window/cutover setup; the isolated seed supplies fictional fixtures only.

Run from the repository root in separate terminals:

```sh
node backend/local/vendor-milestone.mjs
```

```sh
cd frontend
npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5190 --strictPort
```

On a **fresh empty** isolated API only, seed once from the repository root:

```sh
node backend/local/seedWebReviewDemo.mjs
```

Do not seed repeatedly into populated memory. Restarting the API resets its database and invalidates its fictional sessions; seed again once. These review servers use4011/5190 and are separate from normal4000/5173 app servers. Running the normal FE/BE commands does not populate this synthetic review environment.

## Files changed for M4

Existing uncommitted feature work was preserved. These are M4 areas, not a claim that every dirty file belongs to M4:

- New backend: `backend/src/features/vendorPlatform/workspaceService.js`, `workspaceRepository.js`; prepared0075 SQL; `backend/tests/vendorWorkspace.test.js`.
- Backend wiring: vendor platform `router.js`, exact staff GET admission in `staffRouter.js`, `backend/src/server.js`, local `vendor-milestone.mjs` and `vendorOperationsStore.mjs`.
- New frontend: `WorkspaceViews.jsx`, `workspaceClient.js`, `workspaceFilters.js`, `workspace.css` in `frontend/src/features/vendorPlatform/`.
- Frontend home/client/navigation wiring: `Overview.jsx`, `Pages.jsx`, `Views.jsx`, `StaffViews.jsx`, `navigationPolicy.js`, `client.js` and `frontend/local/vendor-milestone.jsx`.
- Initial task-context filters only: `ServiceViews.jsx` owner services, `DeliveryViews.jsx`, `InvoiceViews.jsx`, `StatementView.jsx`, `MealScanView.jsx` service list, `StaffAccessViews.jsx` assigned services, `ScanComparisonView.jsx`, `DailyOperationsView.jsx`.
- Tests: new `revised-workflow.spec.js`; workspace/scanner assertions in `scanning.spec.js`; staff-home expectations in `staff.spec.js`, `scan-comparison.spec.js`, `vendorNavigationPolicy.test.js`.
- This handover, revision plan/spec, checklist, issue log, rollout, impact guide and migration inventory/checksums.

## Decisions retained and limitations

|Decision made|Reason|Cost / what to watch|
|---|---|---|
|Keep the existing dirty `sk-kodam` checkout|Preserve the shared, untracked feature foundation used by prior milestones|Review is scoped by files/ledger instead of an isolated new branch|
|Prepare0075 read-only summary functions|Authoritative scope and compact summaries without loading private invoice documents|Normal dashboards need separately reviewed/applied0075|
|Use day/week/month cards and bounded previews|Useful dates and finite response size|Select other dates/months or open full lists for other work|
|Link to existing guarded action screens|Keep current permission/version/reason checks|An extra screen is used for detailed acceptance/preparation/correction/payment|
|Retain native/live/deployment gates after source review|The reviewer did not run native acceptance; scope remains local|Mocks/source review cannot establish real readiness|

Deferred minors:

- If a services/assignment/scanning read fails, a generic no-services sentence can appear above the explicit unavailable notice. No scanner permission or finance zero is fabricated, but the wording could be clearer.
- Ambiguous defaults and unconfirmed weekly timing can lead through Daily meals before Weekly setup. The existing daily page still offers its setup action; this is an extra navigation step.

Previously reported M1/M3 limitations remain in their reports: stale weekly edit reopening/redundant end-date input and the pre0074 in-place vendor-change status warning. Production history, safe test data, notification destinations/limits, timing and rollout approvals remain open. No unresolved operational value is silently adopted from the fictional seed.

## Cleanup and next step

Only the isolated4011 API was restarted to remove accumulated browser-test data and temporary visual-review sessions. The standard fictional review package was then seeded once; seed cleanup revokes its setup sessions. Local API4011 and review frontend5190 are left running. Normal4000/5173 servers and both repositories' pre-existing work were preserved; no background production worker was started.

All seven roles were checked through the actual App at1440px desktop and390px mobile: correct workspace/context, no page errors, no horizontal overflow, and logout. Desktop and mobile viewport screenshots were inspected; a full-page Chrome stitching artifact was checked against a single DOM header and normal scrolled viewport captures. A visual-only assertion initially used an uppercase invoice identifier even though existing normalisation stores it lowercase; the corrected check passed. No application behavior was changed for that assertion.

Test logs and screenshots are in `/tmp/vendor-revised-m4-*` and `/tmp/vendor-m4-*`; they contain fictional data only. Build output is generated by the normal frontend build. No commits, pushes, database application or deployment were made. The ignored progress ledger is retained because the shared work is still uncommitted.

Next is separately approved **revised milestone5: combined local workflow review and the rollout/checklist package**, adapted to manual publication while milestone2 remains deferred. After user/stakeholder feedback and fixes, separately approved real migration/native verification and web signoff follow. Mobile stays last. This handover authorises none of those later steps.

## Saved screenshots

Recaptured from the fictional local preview on1December2026 and saved inside the project rather than temporary storage: [owner workspace](assets/vendor-m4/owner.png), [staff workspace](assets/vendor-m4/staff.png), [finance workspace](assets/vendor-m4/finance.png). These are screenshots of the current local UI; older chat messages cannot be edited to replace their missing temporary images.
