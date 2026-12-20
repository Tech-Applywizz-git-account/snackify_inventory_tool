# Guest compatibility review — 2 December 2026

## Result in simple terms

The current guest screens use backend APIs and do not require direct anonymous SELECT on the five internal views. The corrected 0061 service-role grant supports their backend view reads. However, the current existing `/api/auth/guest-login` has a separate identity issue that blocks calling the guest workflow safe for rollout: it can reuse a matching existing non-guest profile, edit its display fields and return a session without requiring account-ownership proof or guest-only identity classification. This was reproduced only locally with injected fake providers, not against production.

This issue was found during the authorised guest compatibility review; it was not introduced by 0061/0070, and changing database grants would not fix it. No guest route/authentication implementation was changed in this task. The application checklist remains on hold pending a scoped correction, backup readiness and exact release approval.

## Paths traced

| Journey | Current source path | Database access |
|---|---|---|
|Guest cafeteria sign-in|Guest.jsx → api.guestLogin → POST /api/auth/guest-login|Backend service client creates/looks up identities and profiles; anonymous Auth client exchanges a server-generated token into a user session|
|Menu|api.cafeteriaItems → GET /api/cafeteria/items|Backend supabaseAdmin reads cafeteria_items and token catalog; API is behind authMiddleware|
|Pickup/delivery availability|api.selfPickupStatus → GET /api/cafeteria/self-pickup-status|Backend service client reads v_today_leave; corrected 0061 grant is relevant here|
|Guest order|api.quickOrder → POST /api/requests|Authenticated backend request path; no direct anonymous view query in the guest screen|
|Guest tracking|LiveTracking.jsx → api.getRequest → GET /api/requests/:id|Backend service client reads v_request_queue and checks submitter/internal role before returning; corrected 0061 grant is relevant|
|Internal staff guest-meal booking|GuestMealDialog → POST /api/guest-meal/book|Auth middleware and specific office/internal roles; backend uses pre-existing guest pool/meal_bookings, not anonymous internal-view access|
|Guest-meal acceptance link|GET /api/guest-meal/accept|Existing secret-authorised backend handler assigns token/cabin; no real link or secret was requested, used, changed or logged|

The guest screens use Supabase browser Auth for session management, not direct `.from`/`.rpc` queries on these internal views. Current mobile checkout search also found no references to the five view names. This is source evidence for the current checkouts, not a guarantee about deployed/historical/third-party clients. Anonymous internal-view restriction still needs an explicit documented signoff; do not grant broad anon/PUBLIC helper execution.

## Interaction with corrected 0070

New cafeteria guest accounts currently use a backend-generated synthetic company-domain Auth email, which follows the ordinary company signup path, then set the guest's contact email on the profile using the service client. Corrected 0070 retains that company path. Guest profiles with Gmail contact addresses remain non-vendor and therefore still count toward the ordinary Gmail allowance; this follows the retained profile-counting semantics, not the vendor exception. Do not silently exclude guests or change that policy during migration.

New vendor owners/staff are not automatically guest identities. Their account must never be reused for anonymous guest login. Generic backend authMiddleware blocks platform identities from legacy API routes, but this does not make issuing someone else's session from the public guest login endpoint acceptable, nor prove protection for every session/SDK path.

## Identity issue reproduction

The existing handler finds public.profiles by the submitted email, lists Auth users, reuses an account with that profile ID, updates the profile's full_name/preferred_name/email, checks only active status, then generates/exchanges a magic-link token server-side and returns access/refresh tokens. There is no existing-account ownership proof or explicit guest-only check in this route.

In an isolated in-process call to the real router handler, injected all provider/database dependencies with synthetic data representing an active non-guest profile. The handler performed a profile update and returned the simulated existing account session. No HTTP listener, external provider, production account/email/credential, notification or database was used. This establishes a route-level security defect in the current local code; production deployment/exploitability was not tested.

Recommended scoped next correction: reject existing internal/vendor/non-confirmed-guest identity reuse before any profile mutation or link/session creation; classify guests using trusted server-controlled identity metadata; handle legacy guest identities deliberately rather than guessing from mutable names/profile role; retain normal account ownership verification on non-guest login. Confirm any legacy guest mapping/migration requirements and test valid guest returning/new flows, conflicts, inactive users, profile edits and absence of side effects on rejected requests. No new role/schema/provider setting/custom session system is authorised by this recommendation alone.

## Evidence and limits

Static source trace plus isolated real-handler/injected-provider reproduction were completed. No guest browser/native Auth end-to-end acceptance or real email/order creation was performed. Migration checksums pass; no migration or application code changed during this review. Temporary test database/provider values existed in memory only; no production cleanup required. The [installation checklist](vendor-platform-installation-checklist.md) explicitly remains on hold.
