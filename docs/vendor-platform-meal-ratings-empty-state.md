# Meal ratings — empty-state refinement

7 December 2026. Local web preview only.

## Review and change

| Before | After | Why |
|---|---|---|
| Three large zero-value summary cards | Summaries shown only when matching reviews exist | An empty selection is not a zero-star rating |
| Repeated disabled Previous/Next controls and 0–0 range | Pagination hidden for zero results | Remove dead controls and visual noise |
| Feedback heading/explanation without feedback | One compact empty-state message with selected dates | Explain the actual state clearly |
| Generic try-again guidance | Change dates; Clear meal filters when active | Give the user direct recovery actions |
| Fictional dates differ from current dates with no shortcut | Explicit Use demo date, shown only for simulated data | Let the reviewer open25November2099 without silently altering their dates |

The demo action uses the current local fixture date2099-11-25, clears meal/rating/comment filters and resets to page1. It does not change stored ratings or production data. It is not a real-data fallback and is not shown for non-simulated responses. Newest-review grouping,10per-page browsing, comment expansion, permission checks and summary calculation are unchanged when results exist.

## Review

Refresh http://127.0.0.1:5192/app/vendor/meal-ratings.

Choose1–7December2026 to see the new empty state; choose Use demo date to view the126fictional reviews on25November2099. Existing owner credentials remain staff-demo-owner@example.com / StaffOwnerPassword123!. No API reset, account change or reseeding was required for this refinement.

## Verification

New browser regression failed against the old zero-card presentation, then passed after the change. Final suite:9tests passed. Checks include no summary/zero-pagination on empty selections, explicit demo-date action, dates updated only on click, ten returned review rows, one mobile header and existing owner/staff/privacy/filter/pagination/retry cases. Frontend build and git diff --check passed. Final desktop and mobile empty-state screenshots inspected; screenshot capture disables transient animation. Build still has existing chunk-size/Browserslist notices.

Changed only frontend MealRatingsView.jsx, mealRatings.css, meal-ratings.spec.js and documentation/media. No backend logic, schema/migration, native auth, production, cron, email or mobile code changed. No dependency install, commit or deployment. Actual review attribution is still pending the schema work; local preview remains fictional. No new independent reviewer was dispatched for this narrow UI fix.

- [Desktop empty state](assets/vendor-meal-ratings-r1/empty-desktop.png)
- [Mobile empty state](assets/vendor-meal-ratings-r1/empty-mobile.png)
