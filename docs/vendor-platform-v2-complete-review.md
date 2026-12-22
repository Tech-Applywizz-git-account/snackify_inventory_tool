# Vendor v2 — complete local workflow review

8 December 2026. The approved parallel-route usability work is ready for review across owner, vendor staff, company administration, office scanning, facility delivery and finance. This is a local implementation with simulated accounts/data, not production acceptance. No Git commit, dependency installation, migration, production Auth/data, notification provider or cron change was made.

## Start here

Complete populated comparison preview: **http://127.0.0.1:5195/**. Its memory-only API runs on **4015**. The previous preview at 5190/4011 was not stopped, reseeded or reset.

- Owner/staff sign in: http://127.0.0.1:5195/app/vendor/login.
- Company roles sign in: http://127.0.0.1:5195/local-role-login.
- After sign-in, open http://127.0.0.1:5195/app/v2 to enter your role's v2 workspace.
- Existing login destinations intentionally remain baseline screens. The direct links below open the right review dates/months after login.
- On a phone, Menu opens the role navigation. The avatar/account menu contains Open current version and Sign out. See [Option 1 navigation update](vendor-platform-v2-navigation-option1.md) for the latest header and verification.

| Person | Fictional login | Password |
| --- | --- | --- |
| Owner | staff-demo-owner@example.com | StaffOwnerPassword123! |
| Staff | +91 and 9900000101 | StaffDemoPassword123! |
| Leadership/admin review | admin@example.com | LocalAdmin123! |
| Office | office@example.com | LocalOffice123! |
| Facility | facility@example.com | LocalFacility123! |
| Finance | finance@example.com | LocalFinance123! |
| Other business owner | other-owner@example.com | OtherOwnerPassword123! |

These are local fixture credentials only. One browser profile shares its current session across both versions; use separate browser profiles/incognito windows for simultaneous role review. A mode change/sign-out clears the shared session. The company-role helper simulates verified access; it does not prove Outlook/MFA authentication.

## Review slowly, in this order

### 1. Owner — daily meal work

Open http://127.0.0.1:5195/app/v2/vendor?from=2099-11-25&to=2099-11-25.

The selected date is fictional. Do not click Today expecting this 2099 fixture to remain selected. Today correctly uses real IST; there is no hidden demo-date fallback.

Expected example: Demo Staff Kitchen, Lunch, 3 employee bookings + 2 extras = 5 meals. Vegetarian 4 × ₹100 = ₹400; non-vegetarian 1 × ₹125 = ₹125; total ₹525.

- A singleton service opens automatically. With multiple services, choose one from the list.
- Read the current count/revision; Accept count or reject with the required reason.
- After acceptance, mark preparing, then dispatched. The progress strip and next-action message change accordingly.
- Manage serving staff in this service. Staff can be changed after dispatch with the required audit reason; owner scanning remains available without an assignment.
- Scan vendor meals opens that service directly. Return retains its service ID/date.
- Staff attendance/photos, preparation/delivery history and older revisions are secondary expandable sections.
- Use Show next 7 days or Choose a date range for other services.

Review question: can the owner tell what to prepare and what to do next without visiting account management?

### 2. Staff — check in and scan

Sign in as Staff, then open http://127.0.0.1:5195/app/v2/vendor/staff-home?date=2099-11-25.

- The service is already assigned and scanning permission is enabled.
- Check in and scan opens the selected scanner without another service picker.
- Capture a fresh camera photo and confirm it. The simulated staff clock is fixed at 25 November 2099, 1:01 pm IST, within the 1–2 pm service.
- No gallery upload or manual attendance fallback. If the camera is denied, meal scanning stays blocked.
- After confirmation, use QR camera or expand Enter a meal token instead. Manual token entry confirms a meal; it does not bypass photo attendance.
- Use the existing local helper http://127.0.0.1:5195/vendor-local.html?next=%2Flocal-scan-fixtures for fictional tokens in a separate browser profile. Choose the 25 November 2099 service. Do not use real employee tokens.
- Expand Recent confirmations and corrections for permitted audited reversals. The demo staff does not have reversal permission by default.

This demo starts with two office and two vendor confirmations already recorded to make comparison visible. Existing records do not remove the staff member's attendance requirement for new scans.

### 3. Office — independent meal confirmations

Sign in using the company-role helper, then open http://127.0.0.1:5195/app/v2/vendor-office/scan?date=2099-11-25.

- Open scanner for the published Lunch service.
- Office scanning does not require vendor-staff photo attendance.
- Office confirmations and vendor confirmations remain separate even for the same booking.
- Return to the service list and open Compare office and vendor scans. The selected service/date are retained.

Initial comparison example: published 5; office 2; vendor 2; matched 1; office-only 1; vendor-only 1. Extra meals do not receive invented employee booking tokens. The old Vendor check-in page remains unchanged on its baseline route; this preview does not perform a database cutover.

### 4. Company admin — daily exceptions and occasional setup

Open http://127.0.0.1:5195/app/v2/vendor-operations?from=2099-11-25&to=2099-11-25.

- Services with non-informational issues appear first.
- Open the relevant count review. Publishing updates portal visibility; email delivery is a separate status.
- Existing acceptance/revision locks remain. No email worker, auto-release scheduler or cron configuration is enabled by using v2.
- Businesses provides owner invitations and existing management/recovery functions using the same APIs.

Then open http://127.0.0.1:5195/app/v2/vendor-weekly.

- Current, Upcoming and History remain separate; the seeded dataset has examples of each.
- Add/Edit uses four sections: When, Supplier, Pricing/extras, Release/service times.
- Read the final summary and confirm the review before saving. Changing a field clears that confirmation.
- Operational times remain explicit candidates requiring confirmation; the form does not configure a cron job.
- End/cancel retains published history and existing audited lifecycle rules.

Review question: does occasional setup stay understandable without overwhelming daily meal operations?

### 5. Facility — delivery confirmation

Open http://127.0.0.1:5195/app/v2/vendor-deliveries?from=2099-11-25&to=2099-11-25.

Pending confirmations appear first. Select a service, record delivered/not delivered with the required observation reason. Corrections remain role-limited and retain history. This is a whole-service result, not a delivered-quantity input, and is separate from vendor dispatch. Facility users do not get scan or finance authority.

### 6. Finance and owner — invoice/payment/statement

The official invoice-generation decision is still open. This slice **retains vendor-issued invoice upload**; it does not introduce auto-numbering, tax calculation or app-issued invoices.

Owner: http://127.0.0.1:5195/app/v2/vendor/invoices?month=2099-12.

- Review eligible published services and expected totals.
- Select all eligible services or select individual services; upload the vendor's document and enter its number/date/total.
- Submit for company review. The selected invoice/month are kept in the URL.
- Existing invoice numbers are normalised by the backend; the PDF number entered by the vendor is not generated by v2.

Finance: http://127.0.0.1:5195/app/v2/vendor-finance?month=2099-12.

- Awaiting review is the default list; choose All invoices to see other statuses.
- `demo-m5-open` is submitted for ₹525. Select it to see claim versus expected amount, attachment and current service checks.
- Approve or return with the existing rules. Approved amounts remain locked.
- Open payment record retains invoice/month. Record a payment already made externally—no bank transfer occurs in the app.
- `demo-m5-paid` is an approved, fully paid ₹525 example. Use it to inspect history without creating another payment.

Finance payments: http://127.0.0.1:5195/app/v2/vendor-payments?month=2099-12.

Owner statement: http://127.0.0.1:5195/app/v2/vendor/statement?month=2099-12.

Example partial payment: approved ₹525 − recorded ₹262.50 = outstanding ₹262.50. Payments are attached to invoices; statement month means invoice billing month, even when payment date is in another month. Back to this invoice returns to the same invoice/month. Adjustments and payment reversals remain reasoned, audited actions.

### 7. Owner ratings

Open http://127.0.0.1:5195/app/v2/vendor/meal-ratings?from=2099-11-25&to=2099-11-25.

126 fictional employee reviews demonstrate average versus individual scores, filters, comments and pagination. Attribution is simulated, not a real migrated employee-review query. Staff does not receive ratings or finance access.

## What improved

| Before | V2 | Why |
| --- | --- | --- |
| Staff has overlapping starting pages. | Date-focused assignments → direct check-in/scanner. | Fewer repeated choices. |
| Owner service has competing history and actions. | Progress/next action, current counts, response/preparation/dispatch, serving staff; histories expand. | Keep daily work inside a service. |
| Navigation loses version or record context. | Version-aware links and service/month/invoice context, with reload/back support. | Less searching and re-entry. |
| Office service picker is a general date range. | Today/Tomorrow/work-date service cards and direct comparison links. | Faster frequent scanning. |
| Delivery list mixes pending and completed records. | Pending first; result/correction history secondary. | Find work needing action. |
| Weekly form reads as one long technical form. | Four grouped settings and a mandatory plain-language review summary. | Easier to understand what is being saved. |
| Finance details have limited task framing. | Awaiting-review filter, claim/expected summary and invoice-linked payment navigation. | Clear decision and next step. |
| Many links compete on a phone. | Role menu and consistent compact Snackify styling. | Keep the page focused on the task. |

## Safety, preservation and implementation

- Baseline source components and production backend/SQL files are unchanged. Manifest comparison against the pre-v2 snapshot identifies only App.jsx among its 264 files as changed, containing two lazy imports and three additive route registrations.
- V2 derivatives live in frontend/src/features/vendorPlatform/v2/. Shared API clients, identity provider, photo attendance and camera-session helpers retain their baseline implementations. This protects the current UI, at a maintenance cost: shared security/contract fixes must be considered for both screen versions.
- Explicit role/session/MFA/capability guards protect direct routes; backend authorisation still decides every read/write.
- Both versions use the same data within a preview. Switching versions does not undo scans, invoices or payments. Use Open current version to compare, not to roll back data.
- Source snapshots outside the served app: `vendor-v2-baseline-2026-12-08` (264 files, restored/hash-verified) and `vendor-v2-staff-complete-2026-12-08` (272 files, restored/hash-verified), under `/Users/kodamsai2gmail.com/.codex/visualizations/2026/11/23/01a20706-6215-7893-af6f-e4f1ee4a793e/`. They exclude environment files, dependencies, private uploads and backend utility scripts. They are not full repository/database backups.
- To remove v2 later, compare App.jsx with the snapshot and remove its additive v2 registrations/module. Extract snapshots into a temporary directory first; never overwrite later work blindly.
- New backend/local/seedV2ReviewDemo.mjs only composes existing fictional seed scripts for a separate empty loopback memory API. It refuses port 4011, production mode, a non-simulated health response or nonempty captured inbox; it never resets existing review data.

## Verification and fixes

- 19 Playwright checks passed against disposable ports 4014/5194 in 31.2 seconds.
- 3 Node policy/context tests passed.
- Frontend production build passed; existing large-chunk/Browserslist warnings remain.
- Owner acceptance → preparing → dispatch, office/vendor scan independence, weekly summary/save, vendor upload → approval → partial payment → statement, date/deep-link reload, baseline comparison, direct role denials, staff attendance/camera/time controls and mobile fit covered.
- Payment test confirms persisted net paid and outstanding balances through the real simulated API, not just a success message.
- Independent source review identified an invoice delayed-read/denied-download race and lost owner scanner return ID. The financial race was reproduced with a failing test, then fixed by invalidating pending reads/admissions; the final suite passes. Owner return now includes the service ID, with a browser assertion. The assigned-services alias is usable and tested.
- Desktop/mobile screenshots saved under docs/assets/vendor-v2-complete. Owner, weekly and finance captures visually inspected; 8 captures report no document-level horizontal overflow. Tables may scroll horizontally within their own container on phones.
- Initial checks also found and fixed owner scanner incorrectly taking the staff-only gate. Weekly/vendor selector and invoice-normalisation test assumptions were corrected to match actual accessible names/backend behaviour.

## Limits and remaining decisions

This completes the parallel-route workflow comparison, not the entire production vendor rollout. Native phone/password, recovery/session revocation, database cutover/redesign, real Storage, concurrent SQL and physical-device camera acceptance remain unverified. No migrations were applied. Automatic release/email implementations and configurations are unchanged; no scheduler/provider was configured. Employee booking and mobile application code are unchanged.

Review-only choices retained: login/password pages stay baseline, the owner work page and Services both lead to the service workspace, and the weekly form remains one grouped form rather than a multi-step wizard. A single day is the fast path; history is explicit. These are reviewable design choices, not stakeholder approval.

Finance still needs a decision on vendor-issued versus app-issued official invoice, supplier/tax/numbering requirements and final business signoff. Current billing remains published preparation quantities/rates/extras; scans never recalculate it. Approved/paid history remains locked, with audited adjustments/reversals.

## Restart commands

Run from the repository root, in separate terminals:

```sh
VENDOR_LOCAL_API_PORT=4015 node backend/local/vendor-milestone.mjs
```

```sh
cd frontend
VENDOR_LOCAL_API_PORT=4015 npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5195 --strictPort
```

Only after starting a NEW empty memory API, run from repository root:

```sh
VENDOR_LOCAL_API_PORT=4015 node backend/local/seedV2ReviewDemo.mjs
```

Stopping/restarting this API deletes its memory-only state and check-in images. The seeder refuses an already populated preview. Test command: from frontend, `npx playwright test --config vendor-v2.playwright.config.js`; its disposable ports do not touch review data.
