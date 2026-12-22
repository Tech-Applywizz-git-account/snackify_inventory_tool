# Vendor meal ratings — R1 completion report

Date: 7 December 2026. Scope: approved local-preview stage only.

## Later UI refinement

The large-card presentation and its two-review demo have since been replaced by compact grouped rows and a126-review sample. Current evidence:453backend tests/7browser tests. See [compact UI report](vendor-platform-meal-ratings-ui-refinement.md); this original report preserves the first R1 checkpoint.

## Delivered

Owner Meal ratings page with date and food-choice filters, Lunch/service time vs submission time, mean/count/distribution/type breakdown, private review cards, empty/loading/error/retry and cursor pagination. Owner navigation is capability-gated; direct API still checks current native admission and owner membership. Employee identity/roster/private file fields are omitted. Comments render as text. Stale filter responses cannot overwrite current selection; sign-out unmounts and clears visible feedback.

HTTP contract: GET /api/vendor-platform/meal-ratings with from,to,meal_type,limit,cursor; date max62 inclusive, default25/max100 page. Every response private,no-store. No client-selected vendor ID. Local mock adapter only, with captured-vendor/linked filtering. No direct Supabase table reads from the page.

## Files created

- backend/src/features/vendorPlatform/mealRatingService.js: validation, owner-context guard, response allowlist and scoped cursors.
- backend/src/features/vendorPlatform/mealRatingRouter.js: disabled-by-default router factory, private errors/DTO, no production registration.
- backend/local/vendorMealRatingFixture.mjs: deterministic fictional data and paged summaries, no production imports.
- backend/local/seedMealRatingsDemo.mjs: loopback-only health-checked fictional owner/feedback preparation.
- backend/tests/vendorMealRatings.test.js, vendorMealRatingsFixture.test.js, vendorMealRatingsNavigation.test.js, vendorMealRatingsRouter.test.js.
- frontend/src/features/vendorPlatform/mealRatingClient.js, MealRatingsView.jsx, mealRatings.css.
- frontend/tests/vendor-platform/meal-ratings.spec.js and frontend/vendor-meal-ratings.playwright.config.js.
- This report, vendor-platform-meal-ratings-preview.md and durable docs/assets/vendor-meal-ratings-r1 screenshots.

## Existing files modified

- backend/local/vendor-milestone.mjs: local router/fixture capability, admin-only fixture setup and validated optional loopback port override.
- frontend/vite.vendor-local.config.js: matching validated local proxy port override; default4011 retained, no env-file loading.
- frontend/src/features/vendorPlatform/client.js: request-client composition.
- navigationPolicy.js, VendorNavigationProvider.jsx, Pages.jsx and frontend/src/App.jsx: capability/owner-only route and page wiring.
- frontend/local/vendor-milestone.jsx: matching isolated legacy helper entry route/client/capability.

backend/src/server.js, existing employee mealReviews.js, meal_bookings, meal_reviews, all original vendor SQL and combined migration bundle are unchanged. Production owner context does not advertise this capability. New factory is not registered on production server; no schema-readiness claim or fake fallback.

## Verification

- RED→GREEN: missing read service/fixture, owner navigation capability and invalid array-valued page limit tests observed before their changes.
- Browser RED: page absent before implementation; later tests exposed incomplete injected test-session identity and implicit select label mismatch. Normalized the test fixture to the actual session user shape and set explicit Meal choice accessible label.
- Full backend suite: 452 passed, 0 failed (final result checked at handover).
- Browser: 6 passed: owner filters/empty/mobile overflow; other-owner isolation/private DTO; stale responses/safe text/retry; staff API/navigation denial; sign-out clearing; missing/company-session denial.
- Frontend production build: passed. Existing bundle-size/Browserslist/color notices remain; no dependency update performed.
- Independent read-only review: no important R1 isolation/privacy finding. Reviewer could not bind loopback in its sandbox; root full suite independently ran that router test with permitted local sockets.
- Desktop and 390px mobile screenshots inspected; filter row uses desktop layout and stacks on mobile.
- git diff --check passed.

## Decisions, limitations and cleanup

Ruling: R1 uses only a fake repository and does not add a permanent 55-table SQL adapter, because the nine-table schema remains pending. Cost: the review is usable, but actual attribution is not implemented.

Ruling: a separate review instance on4013/5192 avoids resetting the existing whole-feature preview on4011/5190. Cost: separate login/data and some non-ratings sections may be empty. Browser tests own fresh4012/5191 instances and shut them down; no production or user's existing dataset is used.

Retained review minor: browser tests do not cover multi-page navigation or same-document identity replacement while a request is pending. Unit tests cover paging, all-match summaries and cross-vendor cursor rejection; UI generation/identity guards and logout browser test cover related cases. Add those two browser scenarios before real integration acceptance.

No real review creation/linking, database migration/backfill, native account/provider reset, notification, file upload, production settings, cron, mobile code, commit or deployment. Temporary verification sessions are local; dedicated memory review remains running. Supplied original release archive remains immutable, but current source intentionally diverges after implementation: regenerate a reviewed release baseline before rollout, rather than pretending old live-input hashes match.

## Next

Review R1 with the preview guide. R2 is blocked on approved consolidated-schema proof and actual meal_reviews schema/grants inspection. It must preserve employee collection, bind only stable supplied revision+booking evidence, leave ambiguous/unbooked historical data unassigned and enforce linked-source immutability. Real Supabase/production acceptance remains unverified.
