# Revised milestone 5 — local workflow review and next-step guide

Prepared1 December2026. **Local technical review package; user/stakeholder acceptance and real verification remain pending.** Milestone2 automatic release is deferred. Publication is manual. No production database, account, Auth setting, migration, real notification, scheduler, mobile, commit or deployment was changed.

## Start in simple steps

1. Open [local review home](http://127.0.0.1:5190/). The new **Start your review** panel explains the roles and demo dates.
2. First review **Admin → Owner → Staff/Office → Finance**, using the same dates below. Log out through Account menu between accounts.
3. Check whether the workflow matches the real work. Record confusing actions, missing business rules or incorrect counts. You do not need to certify authentication/security yourself; those remain engineering/live-test gates.
4. After feedback and fixes, separately approve the exact-project database-history inspection and migration preparation. **Do not run all local SQL files now.** Actual migration/configuration/test-data changes need their own approval.

Use **25 November2099** for published meals/scanning; **2 December2099** for a submitted December invoice; **9 December2099** for a paid example. The2099 dates are deliberately fictional. Today may be empty or show missing setup.

## Accounts — fictional local review only

Internal roles: [local role sign-in](http://127.0.0.1:5190/local-role-login). External owner/staff: [actual web Vendor access](http://127.0.0.1:5190/app/vendor/login).

|Role|Identifier|Password|
|---|---|---|
|Leadership|admin@example.com|LocalAdmin123!|
|Admin|platform-admin@example.com|LocalPlatformAdmin123!|
|Owner|staff-demo-owner@example.com|StaffOwnerPassword123!|
|Other owner|other-owner@example.com|OtherOwnerPassword123!|
|Staff|+919900000101|StaffDemoPassword123!|
|Office|office@example.com|LocalOffice123!|
|Facility|facility@example.com|LocalFacility123!|
|Finance|finance@example.com|LocalFinance123!|

For staff, select **Staff**, keep India +91, and enter **9900000101** in Phone number. No SMS is sent. These credentials do not exist in production. `employee@example.com / LocalEmployee123!` is a local permission-denial fixture, not a full live employee login/booking demonstration.

## Review slowly, by role

|Order / user|Open and do|What should be true|
|---|---|---|
|1. Admin / leadership|Overview → Workspace date25Nov2099 → Refresh → Review daily meals. Open Weekly setup separately.|A published Lunch service exists for Demo Staff Kitchen. Opening/refreshing creates no draft or email. Current bookings, frozen published count, owner response, dispatch, delivery and email remain separate. Another meal can correctly show missing setup.|
|2. Owner|Sign in → same Workspace date → Services → select Lunch.|Latest published revision is visible. In the untouched seed it awaits response. Owner may accept/reject with the existing rules, then prepare and dispatch after acceptance. A new revision needs fresh review; accepting an old revision must fail.|
|3. Staff|Sign in → same Workspace date → assigned scanner.|Only assigned/permission-enabled services appear. No acceptance/dispatch, invoice/payment or staff-management access. First-password-change accounts are restricted. Owner can scan their own business without a staff assignment.|
|4. Office|Overview → same date → Office scanner / Scan comparison.|Office confirmations and vendor confirmations are independent. Owner/staff share one vendor count. A duplicate on the same side does not increase the count. Reversals keep an audit reason and existing permissions.|
|5. Facility|Overview → delivery work.|Delivery status work only; no scanner/allocation/finance authority. There is no delivered-quantity form. Office receipt is distinct from vendor dispatch; corrections keep their existing role restrictions.|
|6. Finance|Overview → Workspace date2Dec2099 → Review monthly invoices / balances.|December has a submitted example and a separate approved/paid example. Review invoice attachment and published-basis reconciliation. Approved history is locked; corrections use audited adjustments. Recording a payment records an external payment, not a bank transfer.|
|7. Owner and other owner|Owner invoices/statement → December; then log out and sign in as other owner.|Owner sees only their business. The other owner must not see the main business's services, staff, scans or finance.|
|8. Return / logout|Use navigation, Back to Snackify for internal roles and Account menu → Sign out.|Role-specific navigation remains clear. External access does not require Employee/Invoice enrollment. Employee/Vendor mode changes still sign out rather than change identity roles.|

### Understand the sample counts

The standard seed's25Nov2099 service has **3 booked meals +2 extras =5 published meals**. Vegetarian4 ×₹100 and non-vegetarian1 ×₹125 gives **₹525**. Initially office2 and vendor2 are confirmed, with matched1, office-only1 and vendor-only1. These are independent totals, not5 delivered meals. Extras do not invent booking tokens.

Billing uses the published quantities/rates, **not either scan count**. The combined automated scenario deliberately verifies published5 against office2/vendor2 and still expects₹525. Its matched total is2 because that test scans a different pattern from the standard manual seed.

To try tokens, the separate local administrator helper **Fictional scan tokens** can load the selected service date. It is a local-only testing aid. Camera decoding on real devices remains unverified. In the seeded service some tokens are already confirmed, so a same-side duplicate can correctly say Already confirmed.

### Invitations, staff resets and rejected counts

- Existing seed accounts let you review quickly. To review invitations, admin can create a new fictional owner and use the **local invitation inbox**; no real email is sent.
- Staff creation/reset generates a temporary password shown once; the owner does not choose it in that form. Staff must change it and sign in again. A lost temporary password needs another audited reset. Do not paste passwords/tokens into feedback.
- Staff need both scanning permission and a specific service assignment. Deactivation/reset must deny old access; native Supabase behavior remains a separate real check.
- Rejecting a count does not erase it. Admin reviews and manually publishes a new revision. Old decisions/history remain recorded. A previously opened revision cannot be accepted after it is superseded.
- Approved/paid invoice history stays frozen even if a schedule or later operational revision changes. Monthly invoice upload/reconciliation already exists; automatic invoice-PDF generation is not added.

## Count emails — important remaining configuration

**Publishing the count makes it visible in the portal. It does not, by itself, run the email worker or configure a scheduled caller.**

The existing old internal count-report cron remains untouched. It does **not currently invoke** the new vendor email endpoints automatically. The existing prepared email integration requires an approved caller plus approved configuration. Do not assume that merely keeping the old cron enabled sends vendor emails.

|Existing backend endpoint|What it does|Caller/timing status|
|---|---|---|
|POST `/api/cron/vendor-meal-count` with `{"meal_date":"YYYY-MM-DD","shift":"day"}` or`night`|Finds an already-published revision, prepares separate owner/internal tasks using the same frozen snapshot and attempts due sends. Does not publish counts.|Invoke after each approved manual publication/revision. Exact caller and timing are a launch gate; not configured here.|
|POST `/api/cron/vendor-email-retry` with `{}`|Processes due safe retries/expired leases within existing bounds. Does not revise counts or publish services.|Approved periodic/reliable caller and frequency remain a launch gate. Not configured here.|

Both use the dedicated `VENDOR_COUNT_EMAIL_SECRET` Bearer header and the existing disabled-by-default feature/configuration gates. Provider, sender, portal URL, internal Meal bookings report TO/CC/fallback, retry/lease/timeout values and old-report coexistence need review. Never put a real secret into screenshots or this document.

Local review uses **Capture local count emails** on the compatibility allocation page or the isolated helper to capture synthetic messages; this proves application task logic, not a live provider or scheduler. The normal web client does not expose that local helper. The old internal report and the new internal final-count copy must have an approved coexistence policy to avoid confusing duplicate reports.

Successful jobs are not repeated. Revised emails are labelled with the new revision. Temporary definite failures retry only when due; ambiguous delivery stays for manual review rather than risking duplicate sends. Sending failures preserve published counts. Status Sent means provider acceptance, not proof the recipient read the message.

No automatic8:30/9:30 release, editing buffer, late-worker hold or new review/release endpoint is claimed. Those remain optional milestone2. Telegram/Teams and new response/dispatch/delivery notifications are not added by M5.

## What was checked

|Area|Evidence / scope|
|---|---|
|Combined manual workflow|`frontend/tests/vendor-platform/web-review.spec.js`: configure/publish fixture → acceptance/preparing/dispatched → owner/staff/office scans → comparison → delivery → invoice approval/payment → schedule cancellation preserving history → staff reset/deactivation|
|Published billing and financial lock|Same combined case explicitly asserts5 published versus2 scans on each side,52500paise, approved edit409 and preserved invoice/scan history|
|Rejection, current revision and emails|New combined browser case retains rejected revision, rejects stale acceptance409, captures matching owner/internal copies and exactly2 messages per revision despite repeat calls; checks revision2 in the actual owner UI|
|Simple review entry|New local-home browser case first failed for missing guide, then passed after adding the local-only Start your review panel; includes390px overflow check|
|Email failures/retries|Existing embedded-PostgreSQL/provider-mocked `vendorCountEmail.test.js`, router and Graph tests: temporary/ambiguous outcomes, duplicate/obsolete jobs, leases, inactive owners, secret/config guards and legacy cron pass-through|
|Role/security/exception coverage|Existing suites retain all-role workspaces, ordinary/legacy denial, business isolation, required first change/reset/deactivation, missing/stale weekly configuration, publication conflicts, scan reversal/duplicate/cutover, invoice return/adjustments and native-session guard logic with mocked Auth|

M5 is principally verification, guidance and rollout preparation. Existing behavior passing a newly added cross-step assertion did not require a new backend implementation. The guide test's initial failure was an intended RED; an early navigation in the new email journey was a test synchronization issue, fixed by waiting for login navigation before opening Services. No production guard was relaxed.

Final local checks: **396/396 backend tests,41/41 browser journeys, frontend build, whitespace checks and75/75 forward SQL checksums passed.** The browser suite was rerun after the one fresh-review test-strengthening pass. The existing frontend build remains current because the review changed only tests/docs, not runtime code.

The fresh source review found no Critical issue. Its Important finding was incomplete acceptance evidence; the new scenario now isolates a stale revision using the current version, accepts revision2 from the owner UI, preserves revision1 rejection, and matches exact published lines for one owner/one internal copy per revision. Those stronger checks passed the already-existing backend; no fictitious product defect or backend fix is claimed. Guided entry had a genuine missing-heading RED→GREEN check.

Commands (repository root unless noted):

```sh
DOTENV_CONFIG_PATH=/dev/null SUPABASE_URL=http://127.0.0.1:1 SUPABASE_SERVICE_ROLE_KEY=dummy-no-network SUPABASE_ANON_KEY=dummy-no-network node --test backend/tests/*.test.js
# From frontend:
npx playwright test --config vendor-platform.playwright.config.js
npm run build
# From repository root:
git diff --check
shasum -a 256 -c docs/vendor-platform-migration-inventory.sha256
```

Logs: `/tmp/vendor-revised-m5-{backend,browser,build,checksums}.log`. Logs can be cleared by the operating system; this handover retains the results. Browser-data age and existing large-chunk build warnings remain. Durable screenshots of the new guide: [desktop](assets/vendor-m5/review-home.png), [mobile](assets/vendor-m5/review-home-mobile.png). Both were rendered and inspected;390px had no horizontal overflow. Some initial targeted browser work overlapped while diagnosing the new case; final full suites used one browser worker against a freshly restarted API. Final results do not rely on that diagnostic run.

## What changed / database impact

- `frontend/local/vendor-milestone.jsx`: local-only guided review panel, fictional dates and role entry. No actual product page/navigation/auth rule changed.
- `frontend/tests/vendor-platform/web-review.spec.js`: stronger published-basis/locked-invoice checks and two M5 acceptance journeys.
- This report, revision plan/spec, checklist, proposed workflow, issue log, impact/rollout guide and inventory review metadata.
- **No new or modified SQL, backend feature, Auth setting, role rule, provider or cron.** The existing inventory remains75 local forward files /14 vendor candidates through0075. No remote history was inspected or file applied.

The earlier migration impact remains significant:0061 shared view/RLS changes and old vendor-cap removal;0070 global signup-trigger replacement and Auth/profile/member invalidation;0068 Storage rules;0072 roster/publication locking and legacy scan cutover restrictions;0074 weekly lifecycle;0075 read-only role summaries. Read [migration impact](vendor-platform-migration-impact.md) and [draft rollout](vendor-platform-rollout.md). Local files are not a list of missing production migrations. Duplicate0041/0045/0046 and absent0063 require actual-history reconciliation, not renaming/replay/invented files.

## Remaining gates — not certified by M5

|Gate|What still needs evidence/approval|
|---|---|
|User/stakeholder acceptance|Role-by-role business-fit feedback; final workflow approval remains blank|
|Migration preparation|Exact project/history read-only authority; reviewed missing file/hash/dependency list, backup/recovery and compatible backend rollout plan|
|Real changes|Separate approval for migration, feature flags/Auth settings, controlled accounts/services and suppressed/approved messages|
|Native Auth|Phone/password without SMS, first change/reset, old credentials/sessions, recovery/direct-SDK bypasses, refresh/logout/mode switching and employee auth compatibility|
|Real DB/Storage|Native privileges/triggers/policies, multiple-connection races/revocation/locks, attachments/proofs and historical classification/cutover|
|Devices|Physical supported-device camera/scanning acceptance|
|Operations|Real shift/cutoff/response/windows, operational/password/session/rate/reporting limits, retention, destinations, email caller/retry cadence and report coexistence|
|Final release|Controlled real smoke tests, issue fixes, stakeholder web signoff; mobile only afterward|

Mocked native-auth and embedded-PostgreSQL passes do not set the real `VENDOR_STAFF_PROVIDER_VERIFIED` gate. A user saying the page looks good is not security certification. Existing employee booking and QR behavior is not redesigned; seeded bookings are not proof of real employee booking writes in the deployed application.

### Known limitations retained for feedback

- M1: stale weekly edits need reopening; redundant end-date/current-day end input is safely rejected. Browser date-search fixtures require a clean isolated API.
- M3: for an old pre0074 in-place vendor swap, the daily summary can show the source schedule's current vendor status instead of the historical service vendor's status. Mutation guards still check the actual vendor; review old data during history reconciliation.
- M4: an unavailable service read can show generic empty wording above its explicit error; some setup exceptions lead through Daily meals before Weekly setup.
- New action screens are linked from home instead of duplicating detailed controls. Day/week/month summaries and5/10-item previews are bounded; select other dates or open full lists.

M5 source-review minor: the local panel says email/scan helpers are “below” although controls are on linked helper pages, and two phone/date phrases need spacing. Use the explicitly named destinations in this guide. This copy-only finding is deferred.

No previously reported minor is silently marked fixed. They do not replace the launch gates above.

## Record your feedback

|Role / page|Date or invoice|What you tried|Expected|Observed|Severity / screenshot|Status|
|---|---|---|---|---|---|---|
|Pending user review||||||Pending|

Use fictional data in screenshots. Do not include passwords, bearer tokens, secret keys or real employee information. You can simply report: “Owner → Services →25Nov2099 → I expected…, but…”.

## Run / restore the isolated review

From repository root, in separate terminals:

```sh
node backend/local/vendor-milestone.mjs
```

```sh
cd frontend
npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5190 --strictPort
```

On a **fresh empty** local API only, seed once from repository root:

```sh
node backend/local/seedWebReviewDemo.mjs
```

API4011 and frontend5190 are separate from normal4000/5173 servers. Restarting4011 erases this fictional database and invalidates its sessions; seed once again afterward. Repeated seeding into populated memory is unsupported. Run browser suites against an empty API before seeding the manual demo, because captured-email assertions share the test inbox.

Only the isolated4011 API was restarted after final tests, removing synthetic test records and temporary sessions. The standard review seed was restored once in empty memory; its existing cleanup revokes setup sessions. API4011 and frontend5190 are left running. Normal4000/5173 servers, both repositories and pre-existing uncommitted changes were preserved. Screenshots are saved inside `docs/assets/vendor-m5/`, not temporary storage. No real provider/worker, production record, SQL application, commit or deployment was touched. The ignored progress ledger is retained because this shared work is not committed.

## Decisions made

|Decision|Why|Cost / practical limit|
|---|---|---|
|Preserve current dirty sk-kodam checkout|Keep prior untracked foundation/user work|Scoped review instead of a new isolated branch|
|Manual M5 adaptation; M2-only cases explicitly deferred|Matches the user's prior decision|Does not certify automatic review/buffer/release/late-worker behavior|
|Reuse/extend existing suites; local-only guide|Review current functionality instead of rebuilding it|Native employee/Auth/provider/device/concurrency acceptance remains separate|
|Keep recorded minors visible rather than redesigning during M5|Bound this review to material workflow defects|Known copy/navigation/edit limitations remain for feedback|
|Strengthen test evidence without inventing a product RED/fix|The backend already passed the stricter acceptance/email assertions|This improves coverage, not a new backend feature or bug-fix claim|
|Retain source/live/human boundaries after review|The reviewer checked source rather than deployed providers/devices or user acceptance|Local review is not launch readiness|

## After this milestone

**Next action for you:** review Admin first at25Nov2099, then the owner for the same service, and record feedback. After corrections and agreement, proceed to separately authorised database-history/migration preparation and real verification. Apply only the exact approved missing migrations. Keep the old employee/legacy paths under smoke test before cutover. Final web approval precedes any mobile implementation. Production acceptance and the original overall M5 Stage2 are still pending.

## Review feedback — service-based staff assignment (planning only)

The owner requested assignment/change controls on the selected meal service, keeping Dispatch separate and supporting audited replacement after dispatch. [Design](superpowers/specs/2026-12-01-service-staff-assignment.md) and [implementation plan](superpowers/plans/2026-12-01-service-staff-assignment.md) prepared. Service-based assignment is now locally implemented; see [handover](vendor-platform-service-staff.md). Services is the routine assignment entry, with Staff-page assignment kept for compatibility.0076 is prepared only, not applied remotely. The planning step itself made no SQL changes.

## Review feedback — staff service photo check-in (planning only)

User confirmed: assigned staff checks in once with a photo per meal service, before scanning and only inside the configured service window. The captured vendor owner can view the image; other vendors cannot. [Design](superpowers/specs/2026-12-01-staff-service-checkin.md) and [implementation plan](superpowers/plans/2026-12-01-staff-service-checkin.md) prepared separately. No code/schema/Storage setting changed. Current preview still has no attendance/photo prerequisite. Inclusion at the end of v1 or in v2, retention and operational activation remain undecided.
