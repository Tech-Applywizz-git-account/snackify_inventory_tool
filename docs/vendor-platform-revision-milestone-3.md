# Revised milestone 3 — manual daily meal operations

Local implementation, 1 December2026. User explicitly deferred milestone2 and authorised milestone3 with manual publication. No production database/configuration/accounts, migrations, real notifications, cron, mobile, commits or deployment changed. Milestone4 is not started.

## What it does

Admin/leadership now have **Daily meals** and **Weekly setup** as separate navigation entries. Daily meals defaults to today and supports date/shift filters, Today/Next7days/Past7days, explicit loading of an uncreated service, manual count review/publication and status/exception tracking.

| Before | After | Why |
|---|---|---|
|Weekly configuration and publication combined as the main destination|Separate Weekly setup and Daily meals navigation/pages|Keep regular setup out of daily work|
|Pick a date and interpret a loaded document|Date-based service table with vendor, current/published counts and next step|See work and configuration gaps together|
|Publication could be mistaken for email/acceptance/delivery|Separate publication revision, owner response, preparation, delivery and email columns|Avoid inferring one event from another|
|No common daily issue list|Expandable issues, count-read failure warnings and permitted next actions|Show rejection, missing setup, stale draft, overdue response, changed bookings and email failures|
|Large forms for routine work|Compact Snackify-style filters/table, responsive mobile service rows and selected review panel|Open detailed controls only when needed|

A visible **Automation not enabled** banner states that publication is manual. There is no buffer countdown,9:30PM release claim, scheduler or held-worker status. Those belong to optional milestone2, not this build.

## User flow

1. Employee booking/QR stays unchanged. Admin onboards owners and configures defaults through Weekly setup.
2. Admin/leadership open Daily meals, choose dates and meal shift, then Apply filters. Maximum range31calendar dates.
3. Existing services show current booking/extras quantities and the separately frozen published total/revision. Current bookings can differ from published counts; a warning prompts review rather than rewriting publication or billing.
4. A matching default without a dated service offers **Load counts**. This explicitly materialises a draft. Merely opening/refreshing/filtering the page creates nothing and sends nothing.
5. **Review counts** opens the existing guarded count-review controls. Review current count, enter a publication reason and Publish count. The final mutation rechecks current counts and versions. Another admin publishing/changing counts makes a stale attempt fail; reload/review before retrying.
6. The summary refreshes after publication. This makes the revision visible to the owner; it does not mean email was sent, the owner accepted, preparation started or delivery occurred.
7. Vendor rejection shows its reason and **Review rejection**. Existing preparing/dispatched and office delivery remain distinct read facts; operational changes use their existing authorised pages/actions.
8. Failed/disabled/unprepared email status is explicit. **Sent means provider accepted, not inbox receipt.** Existing email worker invocation/coexistence is not wired by this milestone. Inspect email status in the review panel; only the isolated legacy harness offers captured-email testing controls.
9. Missing/ambiguous/inactive/unconfirmed setup links to Weekly setup. Stale draft warnings require an explicit valid refresh; weekly changes do not silently rewrite a dated/published service.

Published-count billing, immutable approved/paid history, independent scan sides, owner/staff permissions and native-provider launch gates are retained. No staff/office/facility/finance role gained allocation access.

## Local review

Open http://127.0.0.1:5190/local-role-login:

- Email `admin@example.com`
- Password `LocalAdmin123!`

Use **Daily meals** or **Weekly setup** in Vendor navigation. The actual app routes are `/app/vendor-operations` and `/app/vendor-weekly` in the isolated review; normal app routes omit `/app`. Review home also links to them. Existing `/vendor-schedule` remains a compatibility route for the older combined screen; it is no longer the primary navigation entry.

All data/accounts are fictional and only work in the isolated4011/5190 preview. The initial Today view may show missing weekly setup because the prepared operational examples deliberately use2099 dates. That is an actionable setup state, not a claim that real employees have no bookings.

Review these exact dates with **Lunch**:

| Date | Prepared example |
|---|---|
|25Nov2099|Published5(3booked+2extras), awaiting owner response; independent office/vendor scans already present|
|2Dec2099|Accepted, dispatched, office delivered; submitted invoice example|
|9Dec2099|Accepted/dispatched/delivered; approved/paid invoice example|
|16Dec2099|Other business, visible to internal admins; isolated from the main owner|

Check:

- Today then a fixture date; counts/status change only after applying filters or the quick action.
- No weekly form is embedded in Daily meals; Weekly setup has no publication panel.
- Opening/refreshing summaries does not create drafts or emails.
- Review an existing count; distinguish current bookings from the published snapshot and email status.
- A rejected count shows its reason/next action; failed refresh clears old data instead of leaving apparently current rows.
- Finance, office, facility and external accounts cannot access the new endpoint/route directly.
- Check narrow-screen rows and keyboard focus into/closing the count review panel.

Start servers in separate terminals from repository root:

```sh
node backend/local/vendor-milestone.mjs
```

```sh
cd frontend
npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5190 --strictPort
```

On a newly restarted, empty API, from repository root:

```sh
node backend/local/seedWebReviewDemo.mjs
```

Do not seed twice on a populated API. Browser regression tests run on a fresh empty API, then reset/reseed for human review. Normal4000/5173 servers are separate and untouched.

## Backend/API and schema

New read endpoint: `GET /api/vendor-platform/admin/daily-operations?from=YYYY-MM-DD&to=YYYY-MM-DD&shift=all|day|night`. Admin/leadership only, existing AAL rules retained, private/no-store response. It returns manual/deferred metadata, bounded service summaries, separate counts/statuses, issues, existing service document and permitted next-action hints. These hints do not replace transactional API authorisation.

It reuses existing weekly/service/preview/email-status RPCs, with read fan-out bounded to4workers and31days. There is no GET materialisation, publication, email preparation or sending. Missing/read-failed counts remain unknown, not plausible zero. Current-revision email tasks are filtered so old failed/obsolete jobs do not colour the latest revision's state. If preview returns a newer revision than the initial list, the row uses that newer service's facts consistently.

**No new migration file is required for milestone3.** The prerequisite prepared schema through0074 still needs the existing separate approval/reconciliation/application process before normal real-environment operation. Existing migration hashes were checked; no SQL file was edited here. Normal code alone is not a substitute for installing required earlier schema.

## Verification and limits

**Final post-review checks:387/387 backend tests,33/33 browser tests, frontend production build, migration checksums and whitespace checks passed.** Existing Browserslist/chunk-size build warnings remain. Desktop/mobile layouts and the clean seeded actual-App view were visually inspected. New coverage includes read-only summary, role/range denial, current/published distinction, current-revision mail failure, unavailable counts, newer preview consistency, manual browser publication/rejection, stale publication conflict, separate setup navigation, explicit draft loading and mobile/error states.

Status-rendering tests use a local response fixture for failed-email presentation; they do not send real mail or establish provider delivery. Backend status transformation and existing notification tests cover separate logic. Live Supabase Auth, physical cameras, true multi-connection races and production migration compatibility remain unverified.

The overview is a set of bounded reads, not one cross-service atomic snapshot or a push feed. Refresh to see other users' changes; mutation endpoints still revalidate versions/counts transactionally. Owner and staff access, scan cutover and finance eligibility use existing rules rather than inferred summary statuses.

## Implementation decisions

1. Continued in the existing checkout to preserve the untracked vendor foundation; no commits. Cost: scoped changes/review instead of branch isolation.
2. Implemented the user-approved manual adaptation of milestone3, omitting all milestone2 timing/worker stages. Cost: automation integration and final regression remain later work if milestone2 is chosen.
3. Reused read RPCs rather than preparing a new schema. Cost: bounded per-service reads and a non-atomic overview; authoritative mutations remain guarded.
4. Kept `/vendor-schedule` for old links/tests while primary navigation uses separate daily/weekly pages. Cost: the older combined screen remains accessible as a compatibility entry.

## Next

Review milestone3 locally before expansion. Milestone4 is useful role-specific workspaces; milestone2 remains deferred and optional for this version. Neither deployment nor production migrations nor the next milestone are authorised by this handover.

## Fresh review and remaining minor

Fresh review found two important issues. The maximum accepted date could make string-based date iteration repeat indefinitely; a Worker-isolated regression safely reproduced it, and bounded integer iteration now terminates. Refresh could restore older actionable rows under different visible filters; the browser regression reproduced it, and Refresh now uses the visible filters. Both were corrected in one fix pass; final full-suite evidence follows below.

**Deferred minor:** for historical data created before0074, an in-place vendor switch on a weekly source can cause the overview to associate that source's current vendor status with an older service's vendor.0074 prevents new in-place vendor switches. Actual publication/mutation guards still validate the service vendor, but the legacy inactive-status warning should be checked during history reconciliation before production use. No historical data was altered to hide this limitation.

## Files changed and cleanup

- Backend: new `dailyOperationsService.js`, route/factory wiring in `allocationRouter.js` and `router.js`, new `vendorDailyOperations.test.js`, navigation test expectations updated.
- Frontend: new `DailyOperationsView.jsx`/`WeeklySetupView.jsx`, new routes in `App.jsx`/`Pages.jsx`, new daily client method, navigation policy, reusable embedded count editor in `ServiceViews.jsx` and scoped daily CSS.
- Local harness: imports/routes/review-home links in `frontend/local/vendor-milestone.jsx`; uses the same normal API factory. Existing clean seed/credentials remain usable.
- Browser tests: new `daily-operations.spec.js` and updated navigation journey. No SQL migration, native authentication, scan/billing policy, worker or cron source changed.
- Documentation: this report, manual-M3 scope checkpoint, review checklist/issue log and rollout clarification. Migration file hashes remain unchanged.

Final cleanup resets only the isolated4011 API to discard test records, restores the fictional main seed, signs out setup/verification sessions and leaves4011/5190 running for review. Temporary logs/screenshots are under `/tmp`; ignored Playwright output remains local. Existing uncommitted work and normal4000/5173 servers are preserved. No production or next milestone actions were performed.

## Completion checkpoint

Clean main seed restored successfully. Actual app role-login→Daily meals verified published5/current bookings3+extras2 on25Nov2099, distinct Accepted/Dispatched/Delivered on2Dec2099, and separate Weekly setup. Verification browser signed out.4011/5190 are running for user review. No new migration or SQL edit; all existing manifest hashes verified. Milestone2 remains deferred; milestone4 is not started.
