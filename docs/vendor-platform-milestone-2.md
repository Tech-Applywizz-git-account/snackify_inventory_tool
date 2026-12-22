# Vendor milestone 2 — weekly allocation and service counts

Implemented locally on 2026-11-23. Production remains unchanged. No Supabase project, account, authentication setting, live migration or real notification was created/changed/sent.

## Review locally

Open http://127.0.0.1:5190/vendor-local.html and sign in with fictional administrator `admin@example.com` / `LocalAdmin123!`. Open **Weekly allocation and counts** from Vendor businesses. Back navigation returns to the business directory.

- Add or edit a weekly default: weekday, lunch/dinner, one vendor, effective dates, every offered choice's rupee rate and explicit extras (including zero).
- Edit the candidate IST times and explicitly confirm them before publication. They remain configurable launch gates, not approved production defaults.
- Load a matching meal date/shift, review current bookings, give a publication reason and publish to the owner portal.
- Owners enter through Vendor access and use **View services and counts**. They can review quantities/rates, accept or reject with a reason, refresh and inspect previous revisions. Their Back link returns to the business dashboard.
- Existing demo businesses/defaults are fictional browser-test fixtures. Edit a matching default or choose a weekday/effective interval without overlap. For a fresh manual journey, invite a fictional owner through the local email inbox, configure that business for a future Monday and choose a Monday meal date inside its effective period.

No separate development Supabase project is required by this preview. Identity/email remain simulated; allocation uses the actual prepared SQL functions in a process-local PGlite database with synthetic bookings. Browser restart preserves the local identity token; restarting the demo API clears all fictional identity, booking and allocation state.

Start commands remain `node backend/local/vendor-milestone.mjs` at repository root and `npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5190 --strictPort` from frontend. Servers bind loopback only and the preview config ignores production env files.

## Delivered behavior

- Employee and vendor code reuse the extracted `backend/src/lib/mealMenu.js` weekday choices/closed dates. Clients receive choice metadata from the API rather than defining their own menu rules.
- Effective-dated weekly defaults reject overlaps. A meal date/shift has exactly one vendor for every offered choice. Lunch and dinner may use different vendors.
- Rates are integer paise and extras are explicit nonnegative integers. Missing values, unavailable choices and invalid/missing timing block publication. Inactive vendors or vendors without an active owner cannot publish.
- Draft service configuration snapshots its weekly default. An unpublished draft must explicitly refresh when that source changes. First publication locks the matching source version. Published configuration/rates stay frozen when weekly defaults change.
- Publication reads authoritative active nonvendor employee bookings for the selected meal date/shift. Skip choices are excluded; an unsupported eligible choice fails closed. Bookings changing after review produce a conflict requiring a new review. Query failure cannot become a zero-count publication.
- Published revisions store booked, extra, preparation quantity, agreed rate and line amount. They are immutable. Republishing supersedes the previous revision, preserves its response history and requires acknowledgement of the new revision.
- Publication/response mutations use idempotency keys and expected versions. The same publication retry produces one revision/event; changed key payloads conflict. Old acceptance replays after supersession are rejected. Responses after the deadline conflict; database wall-clock time is checked after locks, so an old application timestamp cannot authorize a late response.
- Owners can read/respond only to their business's published services. Staff and other employee roles receive no access. Admin/leadership manage weekly defaults and publication; existing admin MFA policy remains enforced. No employee identifiers are included in count payloads.
- Publication and responses create durable pending outbox events atomically. There is **no outbox worker or transport delivery in this milestone**. Old pending publication events become obsolete when revised. The local inbox remains invitation-only.

## Actual integration files and routes

Backend: `allocationService.js`, `allocationRepository.js`, `allocationRouter.js` under `backend/src/features/vendorPlatform/`; shared router/server adapters; shared menu extraction from `backend/src/routes/meals.js`.

Frontend: `ServiceViews.jsx`, `allocationClient.js` plus existing vendor client/pages/dashboard/navigation adapters under `frontend/src/features/vendorPlatform/` and App/Layout. Admin route `/vendor-schedule`; owner route `/vendor/services`.

APIs under `/api/vendor-platform`:

- GET/PUT `/admin/weekly-schedule`
- GET `/admin/services?from=YYYY-MM-DD&to=YYYY-MM-DD`
- POST `/admin/services/materialize` (meal_date, shift; refresh plus expected_version for an unpublished refresh)
- GET `/admin/services/:id/preview`
- POST `/admin/services/:id/send-count` (expected_version, expected_counts, reason; Idempotency-Key header)
- GET `/services?from=YYYY-MM-DD&to=YYYY-MM-DD` and GET `/services/:id`
- POST `/services/:id/respond` (revision_id, expected_version, decision, optional reason; rejection requires reason; Idempotency-Key header)

Date filters are capped at 31 days. All dates are IST meal dates; response/service instants are stored as UTC timestamptz. Error codes include STALE_VERSION, BOOKINGS_CHANGED, CONFIGURATION_INCOMPLETE, DEADLINE_PASSED and IDEMPOTENCY_CONFLICT. Clients refresh on conflict and require deliberate new action; there is no offline write queue.

## Migration and production status

`supabase/migrations/0062_vendor_service_allocation.sql` is **prepared only** and depends on 0061. It adds weekly defaults, service snapshots, revisions, request replay records, audit events, pending outbox records and checked transactional functions. Tables/functions are denied to anonymous/authenticated clients; Express uses the service role after actor/membership checks.

It has run only in isolated in-memory tests/preview, never against Supabase or production. New routes are off unless both the existing `VENDOR_PLATFORM_ENABLED` and new `VENDOR_SERVICE_ALLOCATION_ENABLED` are enabled; neither setting was changed. The existing production-readiness review/backup/controlled enablement gate for 0061 still applies. Do not apply either SQL file or enable the flags from this handoff without explicit production release authorization.

## Verification

- `node --test backend/tests/vendorAllocation.test.js`: **10 passed**, including actual SQL constraints/functions in isolated PGlite. Covers configuration, menu, overlap, source versions, shift eligibility, exact quantities/money, cross-vendor denial, snapshots/history, safe replay, supersession, expired deadlines despite stale application time, failed count reads and reasoned rejection.
- Existing milestone focused tests: **12 passed** in the full suite.
- Full backend `npm test`: **258 passed, 9 failed, 267 total**. Failing names match the nine pre-milestone baseline failures documented in milestone 1. Dummy loopback credentials and dotenv loading disabled; no real data touched.
- `npx playwright test --config vendor-platform.playwright.config.js`: **4 passed**. New journey covers weekly config→review→publication→owner acceptance→different owner isolation, and checks no page overflow at 1002px and 390px. Three milestone 1 journeys remain passing, including actual App route/provider integration using simulated identity.
- `npm run build` passes. Existing bundle-size/browser-data-age warnings remain. `git diff --check` passes.
- A fresh reviewer identified superseded response replay and source-version locking defects; both were fixed. Deadline-after-lock behavior was also strengthened. Regressions were observed failing before the fixes and passing afterward. Real multi-connection PostgreSQL contention and live Supabase remain unverified; PGlite's serial execution is not proof of production race behavior.

## Scope limits and next review

No staff phone login, attendance, finance/invoices/payments, automatic scheduler, notification worker, automatic vendor substitution, date-specific allocation override/reassignment or admin late-response resolution is delivered here. Approved/paid invoice history remains outside this milestone. Staff phone authentication remains **UNVERIFIED**. Operational timings, rates/extras, holiday calendar, recipients and production schedule reconciliation remain explicit launch gates.

Existing uncommitted changes were preserved, including both repositories' lockfiles and previous draft/spike files. Mobile source was not modified. Nothing was committed, deployed or applied to a remote database. Stop at this local milestone for review before expanding scope.

## Review navigation update

The local base URL http://127.0.0.1:5190/ now opens a milestone review home. Anonymous visitors can choose business-invitation review, weekly-allocation review, owner login or the local inbox. Administrator-only sections route through sign-in, preserve the selected internal destination, and have persistent Businesses / Allocation & counts navigation plus Review home. The review hub is development-only and does not complete the real application's Employee/Vendor initial-entry work. Navigation/browser regression suite: 7 passing (including stale preview-session revalidation); web build passes. No production change.
