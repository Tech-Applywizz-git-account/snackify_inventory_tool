# Revised milestone 1 — weekly defaults and UI foundation

1 December 2026. Implemented locally only. User authorised this milestone; revised milestones2–6 are not started. No production SQL, configuration, accounts, notifications, cron, mobile, commits or deployment changed.

## In simple terms

Weekly setup is now a compact list with **Current / Upcoming / History**. You open the form when adding/editing a default instead of always seeing a large form. You can end a current arrangement or cancel one before its first applicable meal date. Existing services and their published/financial history stay recorded.

| Before | After | Why |
|---|---|---|
|All schedules mixed together|Current, Upcoming and History with counts|Find the arrangement relevant now|
|Permanent large form beside list|Add/edit form opens on demand; daily counts remain below|Separate setup from operational review|
|Raw date strings and prominent versions|Readable dates, first applicable service when different, no-end-date text; version in details|Understand dates without interpreting database metadata|
|Only Edit default|End current, cancel upcoming, view historical details|Stop future applicability without deleting evidence|
|No draft readiness explanation after setup changes|Affected draft count and explicit refresh warning; stale publication blocked|Avoid sending from cancelled/outdated configuration|
|Oversized setup controls|Scoped compact Snackify-style form/table spacing and mobile rows|Improve daily readability without redesigning all role workspaces|

## Lifecycle rules and decisions

- Upcoming means **before the first matching weekday**, not simply before the date-range start. A Monday arrangement whose range starts Tuesday remains upcoming until its first Monday and can be cancelled before then.
- Current means the first applicable date has arrived and its inclusive end date has not passed. Current is the default tab even if it is empty; upcoming arrangements are separate.
- History includes expired and cancelled records. It is read-only in this workflow; references/audit are preserved, not hard-deleted.
- **End default** requires a reason and a shorter inclusive final date, today or later in IST. It cannot backdate or extend an arrangement. It moves to History after that date passes.
- **Cancel default** requires a reason and is available only before its first applicable meal date. It frees the range for a replacement while preserving existing service/history records.
- A current arrangement's dates cannot be changed through ordinary Edit. Use End default. Its vendor identity cannot be swapped in place: end/cancel, add the new non-overlapping arrangement, then explicitly refresh affected unpublished drafts.
- Rates/extras/timings remain editable for applicable defaults with version checks; historical published services retain their own snapshots.
- Future date edits must keep the first service in the future. Date ranges with no matching weekday are rejected by UI and database, and overlap protection excludes cancelled records.
- Inactive vendors remain visible as warnings. They cannot be used to materialise or publish a new service. Replacing an inactive vendor uses the same explicit lifecycle flow.
- Lifecycle requests have replay keys and expected versions. A repeated identical request does not create another lifecycle action; altered key reuse/stale versions fail.
- Calendar checks are taken after row locks; a wait crossing IST midnight must not use a pre-lock cutoff. Real multi-connection/midnight contention still needs Stage2 acceptance.

## Published data and drafts

End/cancel changes only schedule lifecycle/version and records the audit/request receipt. It does not delete dated services, reverse scans, recalculate invoices/payments or hide published counts from an owner. An already published service can retain audited count revisions from its frozen basis.

For an unpublished draft: the existing snapshot remains visible, but the source change is flagged. Use a valid replacement where required and **Refresh weekly defaults**, review bookings again, then publish. Cancellation does not silently change its vendor. The backend rejects publication from a cancelled/outdated/out-of-range source even through direct API calls.

Independent generation guards protect daily load/review/publish and weekly-change refreshes. A delayed response for serviceA cannot overwrite serviceB after the date/shift has changed.

## Local review

Open http://127.0.0.1:5190/local-role-login with:

- Email: `admin@example.com`
- Password: `LocalAdmin123!`

Then choose **Allocation & counts** from Vendor navigation. The older http://127.0.0.1:5190/vendor-local.html administrator entry remains available. All credentials are fictional; normal5173/4000 and production do not accept them.

The clean demo includes:

- Current Monday lunch arrangement for Demo Staff Kitchen.
- Upcoming Wednesday arrangement with dates relative to today's local IST date.
- Historical ended Monday and cancelled Friday arrangements.
- Existing2099 services, staff/scanning comparisons and December invoice examples from the previous review package.

Review in this order:

1. Confirm Current opens first; inspect readable dates and View details.
2. Open Upcoming and History; only applicable defaults offer edit/end/cancel actions.
3. Add a fictional default and try an invalid range that contains no selected weekday; it must be rejected.
4. End a current arrangement with a reason. It remains current through its final date.
5. Cancel an upcoming arrangement; see it in History. If it has a draft, read the warning and verify publication remains blocked until an explicit valid refresh.
6. To replace a vendor, end/cancel the old arrangement, then add the new one with non-overlapping dates. Check that published counts/invoices remain unchanged.
7. Check narrow-screen rows, keyboard tabs and form focus. Do not use real recipients, phone numbers or employee tokens in this demo.

Start two separate terminals from repository root:

```sh
node backend/local/vendor-milestone.mjs
```

```sh
cd frontend
npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5190 --strictPort
```

Once on a newly restarted, empty API, from repository root:

```sh
node backend/local/seedWebReviewDemo.mjs
```

The main seed now also loads the weekly lifecycle examples. Do not seed twice on the same running API. Restarting4011 clears only local memory; setup/verification sessions are signed out. Normal user servers are not stopped or reconfigured.

## Schema/API changes — prepared, not applied

New file: `supabase/migrations/0074_vendor_weekly_lifecycle.sql`. Requires review of actual earlier schema/history through0073 before remote installation. Earlier migrations were not rewritten by this milestone.

It adds cancellation metadata and a private idempotent request table, replaces vendor schedule list/save/overlap/materialisation functions, wraps the existing vendor service document and adds a first-publication source guard. Existing document/save helpers are not directly executable by client/service roles. It adds no Auth, Storage, meal_checkins or cron changes. Prior0061/0070/0072 effects still require the existing rollout review.

New endpoint: `PUT /api/vendor-platform/admin/weekly-schedule/:id/lifecycle`, admin/leadership only, idempotency key, reason, expected version and end/cancel command. New schedule metadata includes lifecycle/vendor status/first service date/affected draft count. Draft documents expose schedule readiness warnings. Both updated code and0074 are needed for normal non-mocked operation.

Inventory/checksums now include13 vendor candidates and74 forward SQL files; remote applied state remains unknown. See [migration impact](vendor-platform-migration-impact.md) and [rollout](vendor-platform-rollout.md). This report is not permission to migrate.

## Verification

Final post-review checks: **381/381 backend tests,29/29 browser tests, production web build, migration checksums and whitespace checks passed**. The build retains existing Browserslist/chunk-size warnings. Desktop/mobile screenshots were inspected. Tests include SQL-backed lifecycle and permissions, immutable snapshot preservation, browser end/cancel/invalid-date/stale-command paths, keyboard/mobile checks, a deliberately delayed weekly response and cancellation after scan/invoice/payment completion. Real Supabase, true multi-connection contention, device cameras and production email are not established by these local checks.

Fresh review found three important issues: edit bypass, wrong-service late response and pre-lock date capture. Each was reproduced with a failing regression, corrected in one fix pass and included in the final suite. The no-first-service-yet policy edge was resolved explicitly rather than leaving a default impossible to withdraw.

## Decisions made during implementation

1. Continued in the existing `sk-kodam` checkout because the vendor foundation is mostly untracked. Preserved other work, no commits. Cost: scoped edits/review rather than separate-branch isolation.
2. Chose prepared0074 after locally verifying0073 was latest; remote history remains unknown. End cannot backdate/extend; cancellation uses the first actual service date. This supersedes the initial effective-from-only cutoff after review exposed a no-withdrawal edge. Cost: a different business policy would require an explicit forward revision.
3. Replacement is two explicit steps (end/cancel and add), with explicit draft refresh. Cost: more operator actions, while preventing silent historical vendor changes.

## Deferred minor limitations

- After a stale ordinary Edit save, the list refreshes but the editor keeps the old version. Reopen Edit from the updated row before retrying.
- End default can still be offered when already ending today, and the date picker allows the unchanged existing end date. The backend safely rejects these as not a shortening; no data changes.
- Browser free-date fixture search assumes a clean API; a manually added open-ended Wednesday can prevent finding a free date. Run tests on a fresh empty isolated API, then restart/reseed for user review.

These are not production acceptance claims. Remaining major gates: native Auth/session behavior, exact migration-history reconciliation/approval, existing employee/legacy smoke tests, real database concurrency/devices and final web workflow signoff.

## What is next

Stop at milestone1 for your review. Milestone2 is automatic internal review → buffer → final vendor release/email. Buffer length, reviewer authority, other-shift times, late-run rules and old-report coexistence still need confirmation before that work. No automatic publication/email scheduling, complete role dashboards, invoice-PDF generator or mobile work was added here.

## Files changed and cleanup

- Backend: `allocationService.js`, `allocationRepository.js`, `allocationRouter.js`; prepared0074; new `backend/tests/vendorWeeklyLifecycle.test.js`.
- Frontend: new `WeeklyDefaultsView.jsx`; extracted `ServiceViews.jsx`; lifecycle method in `allocationClient.js`; scoped `vendor.css`; new `weekly-defaults.spec.js`, existing allocation/editor and paid-history regression journeys updated.
- Review harness: `vendorOperationsStore.mjs` loads0074 into memory; new `seedWeeklyDefaultsDemo.mjs` called by the existing main seed.
- Documentation: milestone report, revised plan/spec checkpoint, impact/rollout, checklist/issue log, migration inventory/checksums and local progress ledger.

Final clean seed and actual-App smoke check passed: Current contains the Monday default, Upcoming opens, History contains cancellation. The browser verification session signed out. Test records were discarded by restarting only4011 before reseeding.4011/5190 are left running for review. Temporary logs/screenshots are under `/tmp`; generated Playwright artifacts remain ignored. All prior uncommitted work remains; no commits, migrations, deployment or next milestone were performed.
