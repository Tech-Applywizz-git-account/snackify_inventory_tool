# Admin meal Skip implementation plan

**Approved design:** Admin-only fixed-height block on Meals, all date bookings fetched once, local email/name/code search, shift and Booked/Skipped filters, confirmation reason. Upcoming next-working-day food bookings only. Day closes 20:00 IST before meal date; Night 23:45 before meal date, 30 minutes before scheduled reports. Normal user routes unchanged. Database transaction changes choice, refunds original charge and audits atomically. No live database mutation/deployment.

## Task 1: Transaction and policy migration
- [x] Add 0060 migration with a service-role-only policy helper and Skip function. Keep policy in database so list and mutation share date/shift/cutoff rules; recheck clock after locks.
- [x] Tests execute SQL in isolated PostgreSQL: cutoff boundaries, weekend/blocked dates, role checks, duplicate requests, concurrency/stale booking, refund correctness, rollback on audit failure, grants and schedule conflict.
- [x] Avoid schema columns/new tables: use booking snapshot (choice/booked_at/token_usage_id) and existing audit entries for operation-key replay. Handle current refund semantics without a second independent credit path.

## Task 2: API
- [x] Leadership-only GET /api/admin/meal-bookings?date=YYYY-MM-DD returns all date bookings with per-row eligibility and shared policy metadata. Deterministic internal pagination, identity-based joins, no silent truncation.
- [x] POST /api/admin/meal-bookings/:id/skip validates reason, expected booking snapshot and Idempotency-Key; gets actor ID from req.user, calls transactional RPC, maps errors safely. No JS fallback when migration is missing.
- [x] Tests for auth, validation, full loading, policy and error responses.

## Task 3: UI
- [x] AdminMealBookings component under selected date on Meals, separate block, fixed responsive scroll height (about 6–8 rows), sticky controls, compact mobile cards, Booked/Skipped/shift/search, totals and deadlines.
- [x] Confirmation with required reason, pending state, stale-request cancellation, safe retry, server-time-based cutoffs. After success refresh bookings and meal summary while preserving filters.
- [x] Browser tests for list scroll containment, search, filters, confirmation, APIs and mobile layout.

## Task 4: Verification and delivery
- [x] Full backend suite, frontend build, targeted checks and independent review.
- [x] Provide one-file SQL Editor instructions and psql command for migration, with a read-only live schedule preflight. Do not apply to live DB.

## Findings and rulings
- Existing 0041 cron migration contains obsolete 22:15 IST night job, while current Vercel schedules 00:15 IST. Guard against known conflicting DB job; provide preflight SQL. No automatic cron changes.
- Preserve all prior uncommitted daily-report changes and the user's frontend lockfile.


## Verification and review results

- Migration compiled unchanged and executed in isolated PostgreSQL/PGlite; 9 SQL tests pass, including service-only grants, exact cutoff boundaries, holiday/weekend targets, duplicate request replay, pending-charge refusal, rollback at deadline and audit failure, refund of a newer rebooking and cron conflict detection.
- 2 HTTP tests pass for authorization, validation, complete internal pagination, transaction-only mutation and migration-not-installed errors.
- All 9 browser tests pass (4 new admin-block checks plus 5 existing reporting checks). New checks exercise 150 bookings in a bounded scroll region, local email search, confirmed authenticated API mutation, refresh callbacks, mobile containment and a deadline rejection at submission.
- Full backend suite: 244 tests, 237 pass, 7 pre-existing onboarding/auth failures unchanged from baseline.
- Frontend production build passes. Targeted Biome checks pass for the new backend route and frontend component. git diff --check passes.
- Independent review found a normal-booking/charge race; fixed by requiring settled charge receipts, with a test proving pending bookings cannot be canceled and settled bookings refund correctly. Reviewer confirmed fix and prior-refund cycle handling with no further material findings.
- Successful changes also refresh the parent meal summary, personal calendar bookings and wallet display, including if an admin cancels their own meal.
- Live DB/schedulers not accessed or modified. Migration application and deployment remain user-run steps, documented in docs/admin-meal-skip-setup.md.
