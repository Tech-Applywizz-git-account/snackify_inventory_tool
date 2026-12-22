# Vendor issue log — M5 Stage1

Updated25 November2026. Local evidence only. No production migrations/settings/accounts or real notifications/cron changes.

| ID | Observation / reproduction | Status and evidence |
|---|---|---|
|UI-001|Owner sees reason-only staff reset and cannot tell where a password comes from.|Fixed locally: create/reset/reactivate explain system-generated once-only temporary password, first-change requirement and no SMS. Staff browser regression checks the text and actual reset flow.|
|SCAN-001|Server applies reversal but response is lost; manual retry used a fresh key and could show stale-version.|Fixed locally: same open form/body uses the same request key; successful response clears it. Browser lets server commit, aborts its response, retries and checks identical keys/one active-state correction. Leaving/changing context still requires refresh/current state. Real provider/network acceptance remains pending.|
|REVIEW-001|One leadership credential was being used for finance/office review, insufficient to inspect actual role restrictions manually.|Fixed in local harness only: distinct finance/office/facility/admin fixtures and role login page; real backend/API permissions and actual App navigation checked without changing profile roles in responses. Simulated AAL2 is not real MFA proof.|
|TEST-001|Five legacy admin onboarding tests failed before reaching intended assertions.|Fixed tests only: mocks now include listUsers, existing-vendor list and created inactive profile; assertions follow current pending-confirmation metadata/app confirmation URL, not an obsolete provider magic-link contract. Production route unchanged.|
|TEST-002|One redirect test expected localhost when code intentionally defaults to canonical public app URL.|Updated stale test expectation/title; production URL code unchanged.|
|TEST-003|One non-company enrollment test used the real default client after the route added an identity lookup.|Injected an empty-user mock; expected403 retained. No production auth change/network dependency.|
|TEST-004|Two reminder tests expected sendMail calls while module-level provider configuration was absent.|Test-only fictional Graph config before dynamic import, restored env, all fetches mocked; removed real dotenv loading from that test. Reminder/cron source, schedules and behavior unchanged.|
|MIG-001|Duplicate historical prefixes0041/0045/0046; version alone cannot identify every local file effect.|OPEN Stage2/history gate. Reconcile actual remote names/schema effects after separate permission. No rename/replay/stamp. See draft inventory/rollout.|
|MIG-002|Remote applied history and native Auth/Storage privileges were not inspected;0063 absent locally.|OPEN. Not proof of a missing or bad deployed schema. Do not invent files or blindly apply all SQL.|
|AUTH-001|Real no-SMS staff phone/password, first change/reset, refresh/recovery bypass and native trigger behavior remain unproved.|OPEN Stage2. Mocked passes cannot set provider-verified approval. No custom refresh/session infrastructure introduced.|
|DB-001|PGlite serialises a single connection; native concurrent scans/revocations/cutover/publication locks need real verification.|OPEN Stage2. Include load/deadlock checks and in-flight revocation; no real-connection proof claimed.|
|DEVICE-001|Camera lifecycle/denial is mocked locally; physical supported-device decoding has not been accepted.|OPEN Stage2/device review. Manual token fallback available.|
|OPS-001|Real windows/late policy, password/session/expiry/rate limits, reporting limits, retention, backup, historical mapping and notification destinations need final values/authority.|OPEN before enablement. Confirm with user after UI/workflow review; do not silently use fixture values.|
|SIGNOFF-001|User has not completed role-by-role UI acceptance, migration/test-data approval or final web workflow signoff.|OPEN. Stage1 handover is not full M5 or mobile approval.|

The previously tracked nine backend failures were reproduced as95 tests/86 pass/9 fail in the focused baseline run, then95/95 passed after test-only corrections. Final full-suite totals are in the Stage1 report. Test updates retain authorization, inactive-profile, confirmation metadata and failure assertions; no production check was relaxed to make tests green.

## Add a review finding

Record date, role, local/real environment, page/API, service/date/invoice, steps, expected/observed, severity, evidence link, fix and re-test result. Do not store temporary passwords, tokens, keys or real employee data. Preserve resolved entries and audit history. For a Stage2 blocker, say what permission/evidence is missing; do not mark it passed because local code exists.

## REVIEW-002 — readable fictional invoice attachments (fixed locally)

Final review found header/text placeholder PDFs in the seed and combined browser journey. Replaced them with a one-page PDFKit fixture using the existing dependency. Structural regression test passes; independent pypdf/pdfinfo parsing and rendered visual inspection pass. These are clearly fictional documents, not real invoices.

## Migration readability / legacy impact clarification — 25 November 2026

The12 vendor candidate SQL files were reformatted and annotated without intended behavior changes; hashes refreshed. Baseline migrations were not edited. See vendor-platform-migration-impact.md for shared0061 policies/views/cap removal, global0070 signup-trigger replacement, Auth/Storage effects,0072 locking/legacy-write guard and old-backend cutover constraints. Prepared read-only metadata worksheet vendor-platform-production-preflight.sql remains unexecuted. Old count-report callers do not invoke new vendor workers automatically; caller/coexistence remains an operational gate, with no cron change performed. Local user review is for business fit, not engineering/security certification.

## Revised milestone1 review/fixes — 1 December2026

Prepared0074 adds weekly lifecycle; no remote application. Fresh review fixed: ordinary-edit bypass of audited lifecycle/vendor replacement; late weekly refresh replacing a different selected service; pre-lock IST cutoff capture. First actual matching weekday resolves the inability to cancel a range before its first meal. Regression evidence:381/381backend,29/29browser/build pass. Three minor items deferred: stale ordinary edit requires reopening from refreshed list; unchanged end date/current-day end action safely rejected; browser date search requires clean API without a manual open-ended Wednesday fixture. See vendor-platform-revision-milestone-1.md. Original native/migration/production/device gates remain open; milestone2 unstarted.

## Revised milestone3 — manual daily operations

New admin/leadership read summary and separated Daily meals/Weekly setup pages; no new schema, Auth, worker or cron changes. Fresh review fixed a maximum-year iterator that could block the Node event loop and Refresh reloading old filters under different visible choices. Isolated Worker/browser regressions watched fail then pass. Deferred legacy-data minor: pre0074 in-place vendor swaps may misattribute a source schedule's current vendor status to an older service in the daily summary; mutation checks still validate the actual vendor. See vendor-platform-revision-milestone-3.md for final evidence and review steps. Automation/milestone2 remains deferred; native/migration/device gates remain open.

## Revised milestone4 review — 1 December2026

|ID|Finding|Disposition|
|---|---|---|
|M4-001|Disabled fulfilment/delivery features still generated mutation tasks|FIXED; flag/readiness guards with two failing-then-passing backend regressions; delivery history stays readable|
|M4-002|Late successful owner context could restore private profile cards after workspace403|FIXED; generations invalidate stale context on refresh/unmount/denial; held-response403/503 browser regression RED→GREEN|
|M4-003|Unavailable services/assignment/scanning read may show generic empty copy above its unavailable notice|MINOR DEFERRED; explicit failure remains visible and no scanner or financial balance is invented|
|M4-004|Ambiguous defaults/unconfirmed weekly timing task links go through Daily meals rather than straight to Weekly setup|MINOR DEFERRED; existing daily page offers the corrective setup action|
|M4-005|Prepared0075 and real native/provider/DB acceptance not applied or verified|OPEN launch gate; normal workspace backend needs approved schema, local passes do not authorise production|

Final local M4 checks396backend/39browser/build pass. Report/decisions/cleanup:vendor-platform-revision-milestone-4.md. Earlier issues and rollout gates remain; M2 remains deferred.

## Revised M5 — local review package

|ID|Finding / evidence|Disposition|
|---|---|---|
|M5-001|Review home lacked an ordered, dated role walkthrough|Added local-only Start your review panel; missing-heading RED→GREEN browser check|
|M5-002|New email/revision scenario initially navigated before async login completed|Test-only readiness wait; no product authentication change|
|M5-003|Fresh review found stale acceptance tested version+revision together, no valid revised acceptance, and weak email equality assertions|Strengthened one acceptance-test pass: current version/old revision409, UI accepts latest, rejection history retained, exact published lines and one owner/one internal per revision. Existing backend behavior, not a new product bug|
|M5-004|Local guide says helpers are below though controls are on linked helper pages; minor spacing in demo phone/date copy|MINOR DEFERRED; precise helper destinations/credentials are in the M5 MD|
|M5-005|Old internal report cron does not automatically invoke vendor count-email endpoints|OPEN caller/configuration launch gate; Publish count only updates the portal; no cron/provider configuration changed|

M1/M3/M4 minor findings and all AUTH/DB/DEVICE/MIG/OPS/SIGNOFF gates remain. New local package is not real Stage2 or human web approval. See vendor-platform-revision-milestone-5.md.

## Service-based staff assignment — local implementation

|ID|Finding|Disposition|
|---|---|---|
|SVCSTAFF-001|Owner had to navigate through a staff account to assign a meal service|New Serving staff panel on selected owner Services, existing audited commands reused|
|SVCSTAFF-002|New query coercion accepted booleans/arrays as numeric limits|FIXED; malformed-query regression RED→GREEN, strict numeric/default25/max50 validation|
|SVCSTAFF-003|Late parent progress detail restored a cleared service after staffing403; focus could leave progress busy|FIXED; generation/command coordination and browser RED→GREEN cases|
|SVCSTAFF-004|Final review found a focus/service-open busy race and stale Assign confirmation after permission loss|FIXED in one reviewed pass; both reproduced then7focused browser cases pass|
|SVCSTAFF-005|Assignment-disabled owner flag hides the panel without inline explanation|MINOR DEFERRED; existing enablement/native gates described in handover|
|SVCSTAFF-006|Prepared0076 and native provider/real concurrency not applied/verified|OPEN launch gates; no real schema/config/account/cron changes|

See vendor-platform-service-staff.md for final evidence, credentials/review steps and limits. Photo attendance remains planned only. Existing recorded findings/signoff gates remain.


## DB preflight — production signup drift (1 December 2026)

Status: OPEN, blocks migration package recommendation. User-supplied production source allows up to three ordinary Gmail profiles, whereas prepared 0070 globally replaces the handler and rejects that signup path. Locally reproduced with the exact supplied/current and prepared functions in isolated PGlite; no production actions. Preserve observed ordinary signup/profile-conflict behavior while adding authorised dedicated vendor/staff branches; review and verify before applying SQL. Do not replay 0057/0058. Existing Gmail login failure is not established by this signup mismatch. See vendor-platform-database-next-steps.md for evidence and remaining gates.


## DB signup drift — local correction, 2 December 2026

Disposition: FIXED LOCALLY in prepared 0070; NOT APPLIED/VERIFIED IN PRODUCTION. Preserves ordinary company/Gmail signup, excludes vendor-role Gmail profiles from the ordinary cap, retains trusted legacy vendor and new platform owner/staff paths, rejects identity conversion and uses qualified empty search path. Regression cases were observed failing before the correction and passing after. See vendor-platform-database-package.md for package evidence and unresolved managed-Auth/multi-connection/backup gates. The earlier OPEN finding describes the pre-correction file.

## DB-VIEW-001 — 0061 helper blocks backend view reads (2 December 2026)

OPEN INSTALLATION BLOCKER. Third user-supplied production metadata shows SELECT on five existing public views for service_role/anon/authenticated. Prepared 0061 adds is_vendor_platform_identity to those views but grants helper EXECUTE only to authenticated. Locally reproduced: service_role read works before migration, gets 42501 after migration and works after an isolated proposed service-role helper grant. Anon denial also reproduced; actual anonymous usage/disposition needs explicit review. No migration/prod change in this review. Next correction is local 0061 grant plus isolation/read regressions and refreshed package hashes. See vendor-platform-database-compatibility-review.md. Native varchar email/password differences are compatible in the local full-package fixture, not a reason to alter Auth columns.


## DB-VIEW-001 — local backend fix verified (2 December 2026)

FIXED LOCALLY: user-authorised service_role helper EXECUTE grant added to 0061; red/green regression confirms normal backend reads and continued vendor identity isolation. No anonymous grant added. Existing anonymous direct-view behavior remains a distinct open disposition before compatibility signoff. No production SQL; updated manifest. Earlier OPEN backend-code finding is superseded by this entry.

## GUEST-AUTH-001 — existing-account reuse through guest login (2 December 2026)

OPEN RELEASE/INSTALLATION-READINESS HOLD. Guest compatibility review traced /api/auth/guest-login: a submitted email can match an existing active non-guest profile; route updates it and obtains/returns a session without caller ownership proof or trusted guest-only classification. Reproduced by invoking the real handler with isolated synthetic provider/database dependencies. No production test/account/network used. Pre-existing route defect, not caused by vendor migrations. Do not treat middleware Vendor access restriction or a service-role view grant as a fix. Requires a scoped guest-only identity/conflict correction and regressions before rollout; no guest auth implementation was changed during review. See vendor-platform-guest-compatibility.md and installation checklist.


## Milestone2 automatic release — 2 December2026

Local implementation verified:422backend/49browser/build;77hashes/16candidates. Fresh review found an application-clock override of the DB review window; regression demonstrated early publication and was fixed by using DB time for policy-enabled checks after locks. No other Critical/Important findings reported. Preview-only invitation activation sync was corrected. Two browser expectations updated for queued Pending notification state and current-versus-earlier email history. No production action; native/provider/concurrency/caller/backup gates remain. GUEST-AUTH-001 remains a separately deferred application security finding before public activation, not a migration dependency. See milestone2 report.


## Staff camera attendance prepared locally — 2 December 2026

Latest package: **78 forward references /17 vendor candidates**, adding prepared0078 after0077. Earlier77 hashes are unchanged by this milestone. Attendance/private photos are locally implemented and policy/runtime default off, not applied remotely.0078 adds four attendance/reservation/policy/audit tables, private service-role RPCs and a separate restrictive Storage bucket policy; it replaces vendor_meal_scan only to gate staff new confirmations, leaving owner/office/history/reversal/billing rules intact. No Auth/signup trigger, old meal data, existing cron or scheduler configuration changes. Retention is unset and activation requires compatible deployed API/UI, native Auth/Storage/concurrency/device/runtime checks, approved retention and a monitored bounded cleanup caller. No migration application or production action is authorized. Current walkthrough, exact database effects, cleanup command and limitations: [Staff camera check-in](vendor-platform-staff-checkin.md). Earlier dated package counts/"planned attendance" statements describe their checkpoints, not the latest candidate inventory.
