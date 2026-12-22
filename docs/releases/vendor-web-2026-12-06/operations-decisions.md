# Deployment and operations decisions — pending approval

No live value was read from environment files, changed or enabled. Values below are names/constraints from code; sample/local values are not production approval.

## Deployment pairing

|Decision|Current evidence|Required before deploy/enable|
|---|---|---|
|Backend hosting/entry|`backend/vercel.json` builds src/server.js; old root API wrappers use a configurable backend with a fallback URL|Confirm actual hosting project, backend origin, runtime, deployment revision and path routing; do not infer deployed host from a fallback string|
|Frontend hosting|Root vercel.json builds frontend; frontend/vercel.json has SPA rewrite|Confirm actual Vercel project/root/build command, `VITE_API_BASE_URL`, Supabase public URL/key and backend CORS origin; actual /vendor routes must go to SPA and /api to correct backend|
|Node/native package|package engine ^20.3 or >=22;local verification uses Node22;sharp0.34.5 pinned|Confirm supported production runtime and successful sharp install/image processing on that platform before attendance|
|Frozen artifact|Local archive/content manifest, not a new Git commit or deployed build|Name reviewed deployment artifacts/commit and source pairing; no auto-deploy/push was requested|
|Mobile|No vendor mobile integration in this baseline|Keep current employee mobile compatible; begin vendor integration after shared-backend/native identity gates pass|

Root Vercel configuration and backend configuration are distinct. Existing root cron wrappers forward older jobs to a backend. No wrapper for new vendor count release is present. Do not assume a web deployment hosts Express correctly or that either deployment's environment is the other's.

## Initially keep these backend flags false/unset

`VENDOR_PLATFORM_ENABLED`, `VENDOR_OWNER_SESSION_GUARD_ENABLED`, `VENDOR_OWNER_RECOVERY_ENABLED`, `VENDOR_SERVICE_ALLOCATION_ENABLED`, `VENDOR_SERVICE_FULFILMENT_ENABLED`, `VENDOR_SERVICE_DELIVERY_ENABLED`, `VENDOR_INVOICES_ENABLED`, `VENDOR_PAYMENTS_ENABLED`, `VENDOR_STAFF_ENABLED`, `VENDOR_STAFF_ASSIGNMENTS_ENABLED`, `VENDOR_MEAL_SCANNING_ENABLED`, `VENDOR_SCAN_COMPARISON_ENABLED`, `VENDOR_STAFF_CHECKIN_ENABLED`, `VENDOR_AUTOMATIC_RELEASE_ENABLED`, `VENDOR_COUNT_EMAIL_ENABLED`.

Readiness acknowledgements are separate: `VENDOR_STAFF_PROVIDER_VERIFIED`, `VENDOR_MEAL_SCAN_SCHEMA_READY`, `VENDOR_STAFF_CHECKIN_SCHEMA_READY`, `VENDOR_INVOICE_BILLING_BASIS_CONFIRMED`, `VENDOR_COUNT_EMAIL_COEXISTENCE_CONFIRMED`. Do not set them merely because SQL exists. After a real scan cutover, **do not unset VENDOR_MEAL_SCAN_SCHEMA_READY on readers** during rollback: active-office projections must remain supported.

Fresh SQL has8 disabled policy rows: owner-auth, staff, assignments, meal scans, scan reports, release day/night and staff check-in. SQL installation does not enable them. Only reviewed operators enable policy rows and runtime flags in the approved stage. No activation SQL is supplied for blind execution.

## Launch decision register

|Business/operator decision|Code requirement / candidate|Approval status|
|---|---|---|
|Portal URL and Auth redirect allowlist|VENDOR_PLATFORM_APP_URL must be correct external https URL; review invitation/recovery destinations and native link allowlist|Pending|
|Notification-safe owner invitation/recovery tests|Owner creation uses native createUser/generateLink plus the separate Graph sendInvitation/sendRecovery path|Pending isolated capture or explicit authorization to dedicated controlled mailbox|
|Staff no-SMS phone/password proof|Native SDK phone signInWithPassword, phone-confirmed admin creation and reset; account conflicts stay for admin resolution|Pending live probe; do not change project-wide SMS/Auth settings casually|
|First-change/reset/session values|VENDOR_STAFF_PASSWORD_MIN_LENGTH12–64;TEMP_SECONDS60–604800;SESSION_SECONDS60–86400|Pending actual chosen values|
|Staff provider gate bootstrap|Public staff service intentionally rejects when PROVIDER_VERIFIED=false|Approve a narrowly scoped native provider probe/reserved test operation before setting verified; a mock or blanket temporary bypass is insufficient|
|Service assignment/dispatch|Assignment optional for dispatch; changes after dispatch audited; owner can scan|Retained baseline decision|
|Service/scanning windows|Weekly publish/response/start/end IST, separate trusted per-service scan/reversal windows and roster/cutover|Pending real shift/days/times and historical provenance|
|Automatic review/late window|SQL defaults review3600s, late900s; per-shift disabled|Pending real values and reliable caller cadence|
|Response deadline with auto release|Must be strictly later than automatic cutoff+late grace|Pending; old9:30pm response is invalid if automatic cutoff is9:30pm and grace15min. The local10:30pm example is not a production decision|
|Count mail provider/sender/recipients|VENDOR_COUNT_EMAIL_SENDER; existing Meal bookings report TO/CC/fallback; Graph provider; portal URL|Pending destination/coexistence approval|
|Email retry budget|MAX_ATTEMPTS1–3;RETRY_SECONDS1–86400;LEASE_SECONDS30–600;TIMEOUT_MS1000–15000;lease>=3timeouts|Pending actual settings/caller; hard lifetime cap3 and ambiguous sends held|
|Invoice/file limits|VENDOR_INVOICE_MAX_BYTES,VENDOR_PAYMENT_PROOF_MAX_BYTES; actual private Storage policies/proofs/downloads|Pending production limits/native checks|
|Comparison limits|VENDOR_SCAN_REPORT_MAX_DAYS / VENDOR_SCAN_REPORT_MAX_PAGE_SIZE and SQL policy bounds|Pending operational values|
|Photo retention/privacy|SQL retention NULL/off; allowed1–365days; only captured business's current active owner reads|Pending duration, notice/consent and authorized test-image choice|
|Photo upload/cleanup|5MiB/16Mpixel/1600px normalized JPEG; per-user10/min, per-process2uploads; lease300s(default60–3600);15s bounded fetch|Pending limits, cleanup owner/cadence/monitoring and aborted-write reconciliation acceptance|
|Secrets|Dedicated release and count-email Bearer secrets, separate from Supabase service key/old cron secret|Generate/store securely after approval; no values here|
|Stakeholders/mobile|Core shared workflow/native contract first, then mobile stakeholder demo|Pending acceptance; no claim that responsive web completes mobile|

### Notification boundary that must not be missed

`VENDOR_COUNT_EMAIL_ENABLED=false` stops the new count-email worker; it does **not** suppress owner invitation/recovery messages. Those call their own configured Graph path. Native Auth can also have its own messages/integrations. Disabling global mail credentials to test vendors may break existing office reports. Before live onboarding/recovery either approve delivery to dedicated controlled mailboxes and inspect provider behavior, or design/review isolated capture that does not affect existing notification consumers. No suppression infrastructure was silently added and no live mail authorization is inferred from preparing this plan.

## New worker endpoints — not configured by this package

|Purpose|Existing implemented endpoint|Request|Still needed|
|---|---|---|---|
|Release valid count at cutoff|POST /api/cron/vendor-count-release|Dedicated release Bearer secret;meal_date YYYY-MM-DD,shift day/night|Approved reliable POST caller, IST date/shift selection, cadence within late window, alerts and idempotent retries|
|Send published count emails|POST /api/cron/vendor-meal-count|Count-email Bearer secret;same date/shift|Approved caller after publication; correct snapshot/recipients/coexistence|
|Retry due mail jobs|POST /api/cron/vendor-email-retry|Count-email Bearer secret;empty JSON|Approved periodic caller and ambiguous/failed review process|
|Clean expired/abandoned photos|backend/scripts/vendor-staff-checkin-cleanup.mjs --execute [1–25]|Reviewed operator environment/schema readiness|Approved recurring maintenance process, bounded batches, failure monitoring; no public cleanup endpoint|

Vercel Cron invokes HTTP GET; the new release/email routes above are POST. Simply adding their names to vercel.json is insufficient. Choose a POST-capable caller or separately approve a small GET adapter with authentication/date handling; none was built or configured here. [Official Vercel guidance](https://vercel.com/kb/guide/ship-a-express-app-on-vercel).

Existing report/print/token-grant cron definitions remain unchanged. The old internal report does not automatically invoke these new endpoints. A full automatic stakeholder demo requires both release and mail callers operating, not just migrations or a responsive page. Manual publication/review can be accepted first while automation stays off.

## Legacy credential concern found during snapshot preparation

A pre-existing unreferenced maintenance utility under backend/src/scripts contains a literal service-role JWT for a different project reference; another has a public anon JWT. No credential values were printed, provider requests made or validity/expiry assessed. That entire maintenance folder, including destructive ad hoc helpers, is excluded from the source archive; original files remain untouched. Ask its credential owner to review revoke/rotate/removal and source-history exposure before reuse or redistribution. This finding is independent of the vendor schema and is not silently fixed by preparing a snapshot. Normal backend runtime entrypoints have no static import of these utilities in the inspected tree.
