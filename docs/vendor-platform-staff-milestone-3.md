# Staff milestone M3 — independent office and vendor meal scanning

Built locally on 24 November 2026. This is a local implementation milestone, not production acceptance. Migration0072 is prepared and **not applied remotely**. Native Supabase staff phone/password, real multi-connection concurrency and physical-device camera checks remain launch gates. M4 comparison reports and mobile have not started.

## What works

- Owner opens **Scan meals** or **Services → Scan vendor meals**. Owners need no self-assignment, but can scan only their own active business's published services.
- Staff opens **Scan meals**, or a scanner from **Assigned services**. Their current ready native admission, active business/membership/account, scanning grant and service assignment are checked within every scan transaction. Owner and staff share the same vendor-side count.
- Internal admin, leadership and office boy open **Vendor → Office scanning**. The existing meal check-in page also links to this service scanner. Facility managers retain their delivery rights without receiving scanning rights. Internal MFA remains required except the existing leadership exception.
- A booked meal can have one active **office** confirmation and one active **vendor** confirmation, in either order. Repeating the token on the same side returns already confirmed. Attempts are not aggregate counters supplied by the browser.
- The scanner supports the existing signed QR format, camera decoding and manual token paste. Camera denial gives manual-entry guidance. Stop/navigation/access loss/refresh invalidate pending camera startup and late decoder callbacks. Images are not stored; no offline writes are queued.
- A correction reverses an active confirmation with a reason and current state version. Immutable original/reversal events remain. Owner may reverse vendor confirmations for their business; staff needs a separate reverse-own grant and may reverse only their own. Office boy may reverse their own office scans; admin/leadership may correct office scans. Neither side can impersonate the other.
- Request-key retries cannot double count or resurrect a reversed confirmation. Intentional rescan needs a fresh request key. A booking already confirmed under another service/shift on that side fails for review instead of generating duplicate office report rows.
- The scanner shows current office/vendor active totals and the latest100 active confirmations on its selected side. Records excluded by a later count revision remain visible with an audit warning. Broader comparison, differences, unmatched lists, filtering and pagination remain M4.
- Unknown/foreign, unpublished, cancelled, inactive, meal-blocked, wrong-date/choice/shift, stale-revision and closed-window bookings fail closed. Night scans use the booked meal date and explicit approved window, including an approved after-midnight grace period.
- Refresh/access errors clear sensitive scanner state; changing service or identity discards stale responses. No rates, invoice data, employee contact details or phone numbers are included in scanner responses.

## Publication and billing

Every genuinely new publication atomically captures an immutable booking manifest using the same eligible booking basis as its count snapshot. Choice totals must match `booked_qty`; separately published extras do not create fake booking tokens. Replaying an old publication request never manufactures a historical manifest. Existing revisions without a trusted manifest require operational review and cannot silently activate scanning.

Billing remains based on the published quantities/rates/extras sent to the vendor. Scan and reversal functions write only scanner records. The regression test approves a30000-paise invoice, performs office/vendor scans and reversals, and verifies the invoice and frozen invoice versions remain identical. Existing delivery-status holds remain; no delivered-quantity form or invoice recalculation was added.

The clean local demo publishes3 booked meals plus2 extras. There are3 fictional booking tokens; billing uses the published5 meals, regardless of scan totals.

## Compatibility and cutover

### Plain-language rollout example

**Recommended: finish the current meal service in the old system, then start the new scanning system on a fresh meal date.** For example, finish Monday's lunch and dinner using the old workflow. After the separately approved migration, configuration and verification steps, start Tuesday's services with the new workflow before anyone scans Tuesday's meals.

Earlier dates and their old records can stay in the old workflow; converting all historical scans is not required. A fresh date avoids the prepared migration's same-date historical-review gate. Merely choosing a new shift on a date that already has old scans may still require review.

If a service already has old scans and must switch to the new system, review those records first so they are not counted twice or assigned to the wrong side. During that service's switch, coordinate a pause in scanning for the affected service. This does not require stopping all Snackify activity.

**Deploying code does not automatically enable the new scanner or switch existing services.** The migration, required verification, feature settings and explicit per-service activation are separate approved steps. This is rollout guidance only; no production action has been performed.

| Situation | Behavior |
|---|---|
| Schema not applied, new flags off | Existing QR/check-in/report paths retain their original source |
| Schema applied, service not cut over | New manifests prepared; original historical rows remain visible; legacy writes continue |
| Service cut over with trusted manifest/window | New office state is authoritative; legacy `/scan` adapts a uniquely mapped token to the office transaction |
| Legacy vendor scans a migrated service | Denied as office; invited owner/staff uses Vendor access |
| Same-date other shift, proven non-migrated manifest | Legacy permissions/workflow remain available |
| Missing/ambiguous mapping or unreviewed same-date historical rows | Activation/write blocked for review, never guessed from current shift/role |
| Historical office provenance explicitly evidenced | Idempotent audited import preserves the original check-in identity/time; switches projection only at cutover |
| Historical legacy-vendor/unknown provenance | Explicit unclassified record; original0054 history preserved; excluded from new active office counts only after approved cutover |
| Office confirmation reversed | Active office reports lose that confirmation; original history remains; vendor confirmation unaffected |
| Service moved to another business | Existing cutover/manifest binding fails closed; imported evidence is not transferred |

Inventory found all raw `meal_checkins` read consumers: check-in summary, daily meal report, admin meal bookings and meal attendance. Each now selects `vendor_active_office_checkins` when `VENDOR_MEAL_SCAN_SCHEMA_READY=true`. Legacy insert/duplicate lookup stays on the original table before cutover. New office confirmations use a derived SQL view instead of dual-writing old rows, so reversal and active reports agree atomically. Original tokens, meal booking/coin charging and report/email scheduling are unchanged.

`VENDOR_MEAL_SCAN_SCHEMA_READY` is a reader deployment setting: set only after0072 is applied, and **keep it true after any cutover even if scan writes are disabled**. Turning off new writes does not revert report history. No fallback silently reintroduces reversed rows if the projection is unavailable.

## Prepared migration and operational procedure

Prepared `supabase/migrations/0072_vendor_meal_scan_sides.sql` requires reviewed0054/0059,0062,0067,0070,0071 and their actual prerequisites. No earlier migration was rewritten for M3. Do not apply every SQL file by wildcard or use experimental spike migrations.

New private tables store scan policy, manifest headers/booking rows, per-service cutover/window approval, immutable events, active state, request receipts and import provenance. New tables/functions/view deny anon/authenticated direct access. Service-role functions still check the actual actor/session and current scope; callers cannot choose an actor, vendor or side in the request body.

Runtime requires the platform, native owner session guard, staff/provider-verified and assignment prerequisites, plus `VENDOR_MEAL_SCAN_SCHEMA_READY=true` and `VENDOR_MEAL_SCANNING_ENABLED=true`. SQL staff/assignment/scanner policies must also be approved/enabled. Production defaults remain off. The provider-verified flag must not be enabled merely because mocks pass.

After separate migration/rollout approval, the operator must:

1. Back up, inspect actual applied migration history and review the exact dependencies/SQL with the production owner. Apply only the authorised forward files. This milestone did not do this.
2. Keep writes disabled while verifying native roles/session privileges, schema/view availability and the reader configuration across every deployment.
3. Review `vendor_scan_import_review(actor, service)` output. It is read-only and does not classify from today's role/shift.
4. Where trusted matching roster and contemporaneous evidence exist, call `vendor_scan_import(actor, service, legacy_id, 'office'|'unclassified', evidence)`. Classification is immutable/idempotent. Unmapped history is a blocker, not permission to invent a roster.
5. Call `vendor_scan_cutover(actor, service, expected_service_version, opens_at, closes_at, reversal_until, reason)` only with approved explicit UTC instants and reviewed historical rows. Missing windows/roster, stale versions, foreign-vendor evidence and unreviewed same-date history block it. Approval is immutable; window corrections need an explicitly reviewed operational change, not a silent edit.
6. Verify real multi-connection races/native provider behavior and the manual acceptance checklist before enabling writes. Reader projection must remain active after cutover during write rollback.

No cron job, scheduled worker, Telegram/Teams/email notification or custom authentication/refresh infrastructure was added.

## API and navigation

| API | Contract |
|---|---|
| GET `/api/vendor-platform/scan-services?from&to` | Owner business or staff assigned published services, minimal summaries |
| GET `/api/meal-checkin/scan-services?from&to` | Authorised office published-service choices |
| GET `/api/vendor-platform/services/:id/vendor-scans` | Vendor scanner state, totals, window and recent active confirmations |
| GET `/api/meal-checkin/services/:id/office-scans` | Office equivalent |
| POST `/api/vendor-platform/services/:id/vendor-scan` | `{token,expected_revision_id}` plus Idempotency-Key |
| POST `/api/meal-checkin/services/:id/office-scan` | Same shape, side fixed to office by route |
| POST either namespace `/scans/:id/reverse` | `{expected_state_version,reason}` plus Idempotency-Key; persisted scan determines service/actor |

Dates are valid IST meal dates, range at most62 inclusive days. New responses are no-store; scanner mutation throttle120/minute per actor is a configurable rollout value needing approval. Disabled route404, missing session401, forbidden403, unknown/foreign404, invalid input/token400, stale/window/mapping409 and missing configuration422. Unknown operational failures return503 without provider details.

Web paths: `/vendor/scan`, `/vendor/services/:serviceId/scan`, `/vendor-office/scan`, `/vendor-office/services/:serviceId/scan`. The local actual-App adapter adds `/app` to these paths; deployed web does not.

## Local review instructions

The disposable API4011 and frontend5190 use synthetic identities, memory-only SQL and a local inbox. They do not load application env files, Supabase or mail clients. Data resets whenever the preview API restarts.

- Owner: http://127.0.0.1:5190/app/vendor/login → Owner → `staff-demo-owner@example.com` / `StaffOwnerPassword123!`.
- Staff: same login → Staff → +91, national number `9900000101` / `StaffDemoPassword123!`.
- Office/local tokens: http://127.0.0.1:5190/local-scan-fixtures → local admin `admin@example.com` / `LocalAdmin123!`. Load fictional services for `2099-11-25`, prepare lunch and copy a fictional meal token. Use a separate browser context/window for the owner/staff.
- Owner/staff: **Scan meals**, select both dates `2099-11-25`, Open scanner, paste a token. Repeat it, then use the office scanner for the same token; both sides can independently show1.
- Office: local admin navigation **Office scanning**, same date/service. This demo role is leadership with the existing MFA exception; real employee MFA is not simulated proof.
- Owner: reverse a vendor confirmation with a reason. Staff starts with reverse-own disabled; owner may enable it through Staff → Permissions and services. Removing grant/assignment rejects the next staff request and clears scanner data on that response/refresh.

The scanner validation clock is simulated for2099; audit event timestamps still record actual processing time. The seed is reproducible on an empty local API with `node backend/local/seedStaffScanningDemo.mjs` from the repository root. It refuses a server whose health mode is not the simulated local provider. It never prints temporary passwords or tokens and revokes setup login tokens. All displayed credentials are fictional, local-only, non-temporary demo credentials.

## Validation and limitations

- Full backend: **361 tests,352 pass,9 unchanged baseline failures**. Baseline failures remain legacy onboarding mocks (5), localhost redirect expectation (1), enrollment status (1) and reminder timing (2). No new backend failures.
- Full isolated browser suite: **21/21 pass**, including actual-App owner/staff/office scanner flow, duplicate/reversal, denied camera fallback, revocation, phone bootstrap/reset/deactivation, login, legacy route protection, finance and navigation.
- New delayed camera tests prove late permission streams/controllers cannot attach or submit after Stop. SQL tests include after-midnight meal-date handling, changed-shift duplicate prevention, revised roster exclusions, active report reversal, imported-ID isolation and explicit import/cutover behavior.
- Approved-invoice snapshot regression passes; existing invoice/payment suites pass. Web build passes with existing Browserslist and bundle-size warnings. `git diff --check` passes. Desktop owner and390px staff screenshots inspected.
- Clean reseeded demo verified through all three role UIs, with3 fictional tokens,0 scans, no page errors; those verification sessions signed out.
- One broad browser run initially exhausted the shared local login budget. The local harness alone now uses300/15 minutes for test isolation; production default remains30/15 minutes. A separate regression proves a throttled login returns structured JSON instead of a JSON parse error.

All provider/device checks below remain explicitly unverified:

- Real Supabase phone/password creation without SMS, native first-change/reset/refresh/deactivation/trigger behavior and provider permissions.
- Real PostgreSQL with separate connections: concurrent same-side/other-service confirmations, assignment/status revocation, cancellation/meal block/preference edits, legacy insert versus cutover and publication roster locking. PGlite serialises one connection; Promise.all and retained-lock tests do not prove production concurrency.
- Physical camera/device permission and decoding behavior across target browsers. Local checks cover manual flow, denied camera and delayed-permission/controller cleanup using deterministic fixtures.
- Actual historical roster/provenance, applied migration history, production read-source deployment and rollback, approved scan/reversal windows, late-night rules, rate limits, retention and load contention.

## Review decisions, risks and deferred minor

### Plain-language explanation — what needs attention

These decisions are implemented choices, not additional production approvals. Local tests passed, but the checks below still need attention before rollout.

| Decision | Simple meaning | What still needs checking |
|---|---|---|
| Keep existing work | Previous code and unfinished changes were preserved. | Review the combined changes before merging or deploying. |
| Coordinate simultaneous changes | Database locks keep a published count and its booking list consistent, and coordinate scans with booking/access changes. | Test simultaneous users on real PostgreSQL, including whether locks cause delays or deadlocks. Local tests do not prove this. |
| Do not guess old scan ownership | An old scan is not automatically labelled office or vendor using today's role or shift. | An authorised operator must review unclear historical records before switching a service to the new scanner. |
| Keep office reports correct when scanning is turned off | Disabling new scans must not make a reversed scan appear counted again. | After a service switches over, keep the new active-office report source selected, including during a rollback that disables new scanning. |
| Show a limited recent list | The scanner shows the latest 100 active confirmations; older audit records remain stored. | M4 adds comparison/unmatched reporting. Confirm any further history navigation requirements during that review. |
| Prevent a second count after a service change | Moving a booking between services must not let the same meal count twice on one side. | Review conflicting old service records and correct them explicitly; do not silently move scan evidence. |

**Known minor limitation:** if you undo a scan and the connection drops before the success message arrives, the undo may already have succeeded. **Refresh first to check the result.** Retrying may show “scan changed” rather than the original success message. Server checks prevent a second reversal of that same confirmation. Improving this acknowledgement is still deferred; it is not marked fixed.

### Before-production attention checklist

- [ ] Verify real Supabase staff phone/password login without SMS, first password change, reset, old-session rejection, refresh and deactivation.
- [ ] Verify simultaneous scanning, booking changes and access removal using separate real database connections; check lock delays/deadlocks.
- [ ] Test camera permissions and QR decoding on the actual supported devices/browsers.
- [ ] Review old scan records and service mappings; resolve unclear records before cutover.
- [ ] Approve scan times, late-night allowance, reversal deadline, rate limits and data retention.
- [ ] Review the exact unapplied migrations, backup and rollout/rollback procedure; preserve the active-office reporting setting after cutover.
- [ ] Review the combined code changes and track the 9 existing backend test failures.
- [ ] Track the lost-response reversal acknowledgement limitation for a later fix.

**Next milestone: M4 — comparison and unmatched reporting.** It will show published quantities, office confirmations, vendor confirmations, the difference, and meals confirmed by only one side, within each role's permitted services. Billing stays based on published counts. M4 has not started; M5 verification/rollout follows it, and mobile stays last after web workflow approval.

The technical detail behind these explanations is retained below for implementation and rollout review.


- Existing dependent checkout retained; prior uncommitted files preserved, no commit/deploy. Cost: this branch still needs an explicit integration review.
- Publication uses short booking/profile/preference table SHARE locks so counts and roster use a stable set. Scans use a short preference-table SHARE lock to cover missing preference rows plus eligible booking/profile locks. Cost: production write contention; load/deadlock tests are launch gates.
- Historical role/shift is never inferred. Unknown same-date history blocks cutover; only trusted non-migrated manifest mappings keep legacy writes. Cost: more operator classification work.
- Active office reads use the schema-ready setting independently of the write flag. Cost: every report deployment must preserve the setting after cutover, including write rollback.
- Scanner reads are bounded minimal summaries/latest100 active records. Cost: older-record drill-down and comprehensive comparison wait for M4.
- Cross-service active booking/side uniqueness prevents changed-shift double counts while preserving old evidence. Cost: conflicting historical service evidence requires explicit correction/review.
- Deferred minor: reversal UI generates a new request key on a manual retry after a lost response; server state/version prevents a second reversal, but may show stale-version rather than the earlier success acknowledgement. Refresh verifies the corrected active state. Stable confirmation retries are already implemented.

Fresh read-only review found cutover/history/eligibility/prerequisite gaps and, in the final pass, the mixed-shift fallback, delayed camera startup and import-ID association issues. Fixes were checked against regression cases; no claim of real database concurrency follows from static review. No further review round was used as a substitute for the covering tests.

## Files and cleanup

New0072; backend mealScan repository/service/router and activeCheckins selector; frontend MealScanView, mealScanClient, mealCameraSession; SQL/service/router/camera/browser fixtures/tests; local seed helper and this report. Updated vendor runtime/staff gateway/capability fields, App/pages/navigation/service links, legacy scanner/API adapter, the four existing report readers, local SQL/preview harness, invoice/navigation/structured-login-rate-limit regression tests and milestone tracking documents. No dependency changes were made for M3; the pre-existing package-lock change remains untouched.

Disposable test databases/browser contexts close. Test data is cleared from the preview API before reseeding the small demo; old synthetic login sessions disappear on restart. Local invitation/count inbox messages are fictional. No production account/data/auth setting, remote migration, real notification, cron, mobile, commit or deployment was performed.

Next, after this milestone review: **M4 — comparison and unmatched reporting**, followed by M5 web/manual/provider verification and separately approved rollout. Mobile stays last after approved web workflow.
