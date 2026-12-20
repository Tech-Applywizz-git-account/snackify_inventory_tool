# Milestone 2 — manual review, then automatic count release

2 December 2026. **Implemented and verified locally; production installation/activation and stakeholder acceptance remain pending.** No production SQL, account/password/provider setting, real email, cron configuration, mobile change, commit or deployment was performed.

## In simple terms

1. A confirmed weekly default supplies the vendor, meal date/shift, rates, extras and timings.
2. The existing publication time becomes the review-window start when automatic policy is enabled. Admin can load/review the service and click **Publish now** during that window.
3. After the cutoff, an authorised worker publishes a valid still-unpublished service. An already-published service is skipped; rejected services are not silently republished.
4. Missing/stale setup or an unsafe/missed deadline shows **Needs attention** instead of publishing an invented zero count. An explicit draft refresh can recover stale setup within late grace.
5. Owner and internal notification jobs use the same frozen published revision. Publication is committed before queue preparation; a queue/provider problem does not undo it. The portal remains available.
6. Existing background email processing sends due jobs. There are at most three total attempts, with candidate waits of five and fifteen minutes for safe temporary failures. Permanent/uncertain delivery stops. Safe admin retry requires a reason and available budget; it cannot reset attempts. After three attempts, the task stays stopped for review.

## Example timings — candidates, not production approval

|Stage|Lunch example|
|---|---|
|Review opens|20:30 IST, previous day|
|Automatic cutoff|21:30 IST, previous day (3600-second review duration)|
|Late worker grace ends|21:45 IST (900 seconds)|
|Owner response deadline|22:30 IST candidate, explicitly later than cutoff plus grace|

The lunch form's candidate response default is now22:30 rather than21:30, so it does not collide with automatic release. Existing saved defaults are not rewritten. If a saved response deadline is too early, publication holds until reviewed configuration/draft refresh. Other shift values remain editable candidates; confirm each shift/date/working-day convention before activation. Employee booking cutoffs are unchanged and the review window does not reopen employee booking.

Manual publication ends review for that version. Before acceptance, publishing a reviewed correction creates an audited new revision and new version-specific email tasks. A stale vendor acceptance fails and must reload the current version. Ordinary publication of accepted counts is blocked for policy-enabled services. Disabling release policy preserves the prior manual/historical revision behavior; financial locks and audited adjustments remain independent. No new post-acceptance exception/revision workflow is added here.

Editing continues through existing weekly/default and explicit draft-refresh workflows; no arbitrary employee-count override or new dated-service reassignment editor was introduced. Publishing rechecks actual booking counts and retains the immutable roster. A new vendor revision does not rewrite approved/paid invoices.

## Database changes — prepared0077, not applied

[0077_vendor_automatic_release.sql](../supabase/migrations/0077_vendor_automatic_release.sql) follows0076. Inventory now77 forward references and16 vendor candidates. Prior SQL files, including corrected0061/0070, were not rewritten by this milestone.

- Adds `vendor_release_policy` per shift, default disabled, with bounded review/grace seconds; candidate defaults3600/900.
- Adds current per-date/shift release outcome/held reason and publication method.
- Extends new vendor service event/request audit rows with explicit manual/automatic provenance. Actor ID is nullable only for automatic events; manual events still require a real profile. No fake admin/system Auth account.
- Introduces private shared materialisation/publication cores, checked manual wrappers, default-off status/worker RPCs, and revokes prior callable publication cores to prevent bypass.
- Preserves short booking/profile/preference publication locks, service row/version guards, weekly readiness and existing manifest/outbox triggers. A publication that races another checks again under the service lock and does not create a second revision.
- Uses database time for enabled publication windows, including the final recheck after waiting. Ahead-of-time application clocks cannot open/close the review window.
- Caps SQL email claims/finishes at three lifetime attempts and adds an audited safe operator retry command. Direct clients cannot execute worker/private cores.
- Changes no native Auth/Storage schema, existing profiles/bookings/check-ins, invoice history or cron schedules in this migration. Earlier package shared-object effects still require the existing preflight/backup/compatibility gates.

The staff-photo attendance plan's tentative next number is now0078, subject to rechecking. No attendance migration or feature was created.

## Runtime and background operation

Prepared endpoints:

|Endpoint|Purpose|
|---|---|
|`POST /api/cron/vendor-count-release`|Date/shift fallback publication, or recovery of idempotent notification queue preparation for an already-published service. Body only `{ "meal_date":"YYYY-MM-DD", "shift":"day" }` (or `night`). No caller actor ID, time or recipients.|
|`GET /api/vendor-platform/admin/release-status?meal_date=YYYY-MM-DD&shift=day`|Admin-only read status/deadline/method/reason; no publication side effect.|
|Existing `POST /api/cron/vendor-email-retry`|Send due pending/safely retryable notification jobs. Bounded work per call; exhausted tasks stay stopped.|
|Existing `POST /api/cron/vendor-meal-count`|Existing explicit date/shift preparation-and-send path; unchanged old-report separation.|
|`POST /api/vendor-platform/admin/services/:id/count-email-retry`|Admin-only queue request for one safe failed job with `job_id`, audited `reason` and Idempotency-Key. Does not send synchronously or reset the budget.|

New release worker requires its own at-least32-character Bearer secret, not query-string authentication. No secret values are supplied in this report. Runtime requires `VENDOR_PLATFORM_ENABLED`, `VENDOR_SERVICE_ALLOCATION_ENABLED`, `VENDOR_AUTOMATIC_RELEASE_ENABLED`; SQL `vendor_release_policy.enabled` must also be enabled for the shift. Defaults are off. Missing release schema is shown unavailable rather than silently enabled.

Email continues to require its existing approved sender/provider/portal URL/internal TO-CC/coexistence/lease/timeout configuration. `VENDOR_COUNT_EMAIL_MAX_ATTEMPTS` must be1–3 (candidate3); higher values now fail configuration. `VENDOR_COUNT_EMAIL_RETRY_SECONDS=300` gives candidate five/fifteen-minute waits; explicit provider Retry-After can require longer (bounded to existing one-day ceiling). A lower configured attempt budget can stop earlier. No provider configuration was changed. SQL and UI retain a hard maximum of3.

Publication calls queue-only preparation, never transport. `count_published` outbox survives queue failure. A subsequent date/shift release invocation for the published service retries idempotent queue preparation; it does not republish. The existing count endpoint can also prepare the current published revision. Queue configuration failures are not counted as provider submissions. Send attempts remain bounded and unknown submission outcomes never automatically resend.

### What must be scheduled later

**No caller/scheduler was configured. Keeping the old internal report cron alone does not enable this milestone.**

- Choose an approved caller that can POST a computed meal date/shift with the dedicated release Bearer secret. It must handle working-day/date/shift conventions explicitly.
- Invoke around each configured cutoff, with bounded repeated invocations within the approved late grace for recovery. A one-minute cadence is a candidate, not a configured schedule or production default. Do not silently release after the grace; that needs admin review.
- Invoke the existing email-retry endpoint periodically using its separate existing secret (candidate once/minute) so initial queued jobs and delayed retries are processed. A periodic caller is not an infinite per-notification retry: jobs stop at their budget/permanent/unknown outcome.
- Confirm coexistence with the unchanged old internal report, final owner/internal emails, recipients and times before real sending. No preliminary internal report was added or old report modified here.
- Review/release-time GETs do not create drafts. Admin may explicitly Load counts before publishing. At fallback, the worker may materialise an absent draft from a valid weekly default; it never silently refreshes a stale existing draft.

## Local review

All data/Auth/email/Storage are simulated in memory. Use the isolated preview, never the normal production-env server to run these fixtures.

From repository root, separate terminals:

```sh
node backend/local/vendor-milestone.mjs
```

From `frontend`:

```sh
npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5190 --strictPort
```

Then from repository root:

```sh
node backend/local/seedAutomaticReleaseDemo.mjs
```

The seed refuses any backend whose fixed loopback health response is not `simulated-supabase`. It prints the fictional meal date, owner credentials and review/automatic clock values. It sends no real mail. Sign in at http://127.0.0.1:5190/local-role-login using `admin@example.com / LocalAdmin123!`; open Daily meals and choose the printed date/Lunch.

Review **Ready for review**, automatic cutoff, **Review counts → Review current count → Publish now**. Check notification status: pending tasks are queued, not delivered. In the local inbox, only explicitly processed messages appear. Owner sees only their published service. To demonstrate fallback instead, leave a new service unpublished and advance the in-memory release clock to the printed automatic time using the local-only `/__local/release-fixture`, then call the release worker with the local-only test secret. Browser tests automate this and verify one publication/two audience tasks, background sending and missing-setup hold. The helper affects only local release time/policy, not native provider time. Restart the local API to clear all fixtures.

A safe local-only example (the fictitious bearer values are embedded solely in the loopback harness; never use them for production):

```sh
# Obtain a fictional admin session from /__local/admin-login in your local review client.
# POST /__local/release-fixture with that session:
# {"enabled":true,"now":"<printed previous-day date>T16:00:00Z"}
# POST /api/cron/vendor-count-release with
# Authorization: Bearer local-release-secret-for-preview-only-12345
# {"meal_date":"<printed meal date>","shift":"day"}
# POST /api/cron/vendor-email-retry with
# Authorization: Bearer local-vendor-email-secret-for-preview-only
# {}
```

Screenshots: [manual review](assets/vendor-automatic-release/manual-review.png), [automatic publication](assets/vendor-automatic-release/automatic-publication.png), [mobile status](assets/vendor-automatic-release/mobile-status.png).

## Verification and fixes

- Backend: **422/422 passed** in final suite; no real provider/database calls by these new tests.
- Browser: **49/49 passed** across the vendor suite, plus the focused desktop/mobile visual scenario passed (1/1).
- Frontend production build passed; existing large-chunk/Browserslist warnings remain.
- New SQL tests exercise manual/automatic timing, duplicate/racing publication, accepted/stale response guards, system audit provenance, missing/stale/expired setup, materialisation, held recovery, RPC ACLs, bounded jobs and safe retries. Full signup compatibility fixture also loads0077.
- Fresh final review found one Important clock-authority defect; regression observed fail then pass after correction. No other Critical/Important findings reported. Local embedded PostgreSQL does not prove true multi-session concurrency.
- Browser uncovered a preview-only inactive owner issue after the earlier0070 change; local acceptance now syncs the identity before setting profile active. Production signup/acceptance code was not changed by this adapter fix.
- Prior browser assertions were updated because publication now queues Pending emails. Main email status shows current revision tasks; earlier revision history remains available separately.

## Remaining limits / launch gates

No live native Supabase authentication, managed installation privileges, physical camera/device, database multi-connection lock/race, real provider delivery, backup restore or actual deployed-version validation was performed. Operational timings, late policy, caller/cadence, recipient/sender coexistence and per-shift activation remain configurable launch gates. Before public vendor activation address the separately tracked guest-auth identity reuse finding; it is not a new SQL dependency. Before installation confirm backup/deployment readiness per the held runbook. Staff attendance/photos and mobile remain unimplemented. No arbitrary booked-count override, new dated service editor, new post-acceptance adjustment flow, automatic invoice PDF or Teams/Telegram meal-count addition.

## Files and cleanup

New SQL0077; automatic-release repository/service/router; email enqueue/retry/budget integration; allocation/daily/runtime wiring; admin release/email UI; local helpers; SQL/runtime/browser regressions; manifest/impact/rollout/install guide/attendance-numbering docs. Earlier migration files are unchanged. All test databases/transport fixtures were memory-only and closed; test-runner servers stop after runs. Temporary preparation scripts removed; logs under /tmp; no real accounts/files/messages needing cleanup. Existing uncommitted work preserved; no commits/deployment/mobile edits.


## Current running local review

Fresh simulated API4011 and no-env frontend5190 are running for review. Open http://127.0.0.1:5190/local-role-login, sign in with `admin@example.com / LocalAdmin123!`, choose **Daily meals → 1 July2099 → Lunch**. This fictional service is in the review window. Owner access is through Vendor access using `release-review-1796205043049@example.com / ReleaseReviewPassword123!`. These credentials exist only in this current local memory process. No real email sent.

The API/preview were intentionally left running; test-runner processes stopped. Restarting clears data and invalidates these fictional sessions; rerun the local seed for a new setup. Prior normal servers were not stopped or replaced.
