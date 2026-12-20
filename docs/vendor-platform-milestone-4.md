# Vendor milestone 4 — owner preparation and dispatch

2026-11-23. Implemented and reviewed locally. Production untouched; staff accounts/authentication deferred to v2 by the user.

## Working behavior

An active owner can update only their own service's accepted current count: **Not started → Preparing → Dispatched**. Each change records a server timestamp and actor in append-only per-revision history, increments the service version and creates a pending notification outbox record in the same transaction. Owners and admins see progress/timestamps; both can expand previous revisions to inspect historical preparation/dispatch.

Skipped/backward transitions, awaiting/rejected counts, stale versions/revisions, altered idempotency-key reuse, other-vendor IDs, staff/admin status writes and inactive owner/business/membership are denied. Exact matching retries replay without duplicating events. A new count revision starts Not started and needs acceptance again; previous dispatch events and count/rate snapshots remain unchanged.

Dispatch is an owner report, not delivery confirmation, attendance or payment evidence. No invoice/finance state is changed. No automatic preparation/dispatch time restriction was invented; operational cutoffs, correction/escalation procedures and email/internal Telegram destinations remain configurable launch gates. No notification worker or real transport runs here; Teams remains optional and disabled pending destination confirmation.

## Authorization and release limits

The new status command validates the native session inside the database write transaction after taking service and membership/profile/business locks. It takes a shared lock on the matching native `auth.sessions` row, so a request queued until after native session deletion is denied. This uses existing Supabase identity rather than a custom session system. Actual Supabase logout/global-revocation/refresh behavior and schema grants still require safe live verification; synthetic native-session rows are the only evidence here. Existing count-response/recovery transactional gaps documented in milestone 3 are not claimed resolved by this new command.

`VENDOR_SERVICE_FULFILMENT_ENABLED` defaults off. The deployed server uses that same capability for the command service and router. Owner details expose `fulfilment_enabled`; the UI hides status controls unless explicitly true. Historical progress remains readable while disabled. Enabling a flag before its schema exists is unsupported; never enable flags to work around a migration error.

Owner self-service recovery remains disabled for release. Its experimental SQL remains outside the migrations directory and must not be applied. Staff phone authentication remains unverified and deferred to v2. Mobile source is unchanged; the shared API is ready for a later mobile client milestone.

## Prepared migration — not applied

`supabase/migrations/0064_vendor_owner_fulfilment.sql` adds:

- `vendor_fulfilment_events`, RLS deny for direct clients, service-only read/insert and immutable history trigger.
- `vendor_revision_fulfilment` summary/history helper and updated service documents including progress on current and historical revisions.
- `vendor_service_fulfil` transaction with native-session/owner scope, transition, version and idempotency guards; audit/outbox writes are atomic.

For a future explicitly approved rollout: review/backup the target database; review/apply 0061 then 0062 if absent, then 0064. Deploy compatible API/UI with flags off first, verify schema and native session behavior, then explicitly enable the platform/allocation/fulfilment capabilities in that order. There is no deployable 0063; recovery SQL is an unsafe experiment, deliberately excluded. Do not execute the experiment to fill the numbering gap. No production application or configuration was authorized/performed in this milestone.

## Local review

Open http://127.0.0.1:5190/ for administrator/invitation/allocation review, or http://127.0.0.1:5190/app/ for actual Employee/Vendor entry. Fictional admin: `admin@example.com` / `LocalAdmin123!`.

1. Invite a fictional owner and accept using Local email inbox; choose a password.
2. In weekly allocation, configure explicit rates/extras and confirm timing for a future weekday, load the service, review/publish its count. A future response deadline is required.
3. Sign in as that owner → View services and counts → select the meal date/service → Accept count → Mark preparing → Mark dispatched.
4. Reload to inspect retained status/history. Admin can load the same date/shift to view it. Publish another count revision to inspect preserved dispatch under Previous revisions.

The preview runs `node backend/local/vendor-milestone.mjs` at repository root and `npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5190 --strictPort` from frontend. API/SQL data is fictional and memory-only; restarting clears it. Local config ignores real env, native authentication/email are simulated. Server-side SQL runs in disposable PGlite; this is not staging.

## Verification and changes

- Six new fulfilment service/SQL tests pass, covering successful sequence, timestamp/audit/outbox persistence, immutable history, conflict/idempotency, denied roles/vendor/session/deactivation, simultaneous writes, new-revision history and disabled capability.
- Ten browser journeys pass, including owner preparation/dispatch/reload, disabled-capability controls, admin history, mobile width, existing employee/legacy entry and invitation/allocation regression.
- Web build passes with existing bundle-size/Browserslist warnings.
- Full backend regression: 279 tests, 270 pass, nine existing baseline failures; same names documented in milestone 1. Dummy no-network credentials and dotenv disabled.
- Fresh code review found two UI/rollout issues (admin prior history and disabled controls); both fixed and re-reviewed without further important findings.

Changed files for this milestone: prepared 0064; allocationService.js, allocationRepository.js, allocationRouter.js, router.js and server.js; local vendorOperationsStore.mjs/vendor-milestone.mjs; ServiceViews.jsx, allocationClient.js and vendor.css; new backend vendorFulfilment.test.js and extended allocation.spec.js; design/plan/checklist/handover docs. Existing uncommitted files and lockfiles were preserved. Nothing committed, deployed or applied remotely; no accounts/auth settings changed in Supabase and no real notifications sent. Loopback preview servers remain available for review.
