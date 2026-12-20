# Meal ratings — compact feedback review

7 December 2026. Local preview only. This replaces the original large-card presentation; it does not implement production review attribution or the nine-table redesign.

## Latest visual polish

See [UI polish report and current screenshots](vendor-platform-meal-ratings-ui-polish.md) for compact filters/summaries and phone/tablet/desktop layouts. Ten reviews per page and the rules below remain unchanged.

## Current pagination choice

The owner page now requests **10 reviews per page** on both desktop and mobile. It uses ordinary page scrolling, without a separately scrolling review box. Previous/Next controls appear above and below the feedback. The first-page Previous and final-page Next buttons are disabled. Summaries still include all matching reviews. The raw backend API default remains25; the page explicitly requests10, so other clients are unaffected.

## What changed for the owner

- Large per-review cards replaced with compact desktop table rows and stacked mobile rows.
- Meal date, Lunch and service time shown once above each visible service group, not repeated inside every comment.
- **Average employee rating** means the mean of ALL reviews matching the applied filters. **Employee rating** in each row means that one submitted score. Reviews are not a count of distinct employees across multiple dates.
- Review count and meal-choice averages use the same applied filters as the rows; they do not use only the visible 25.
- Filter by meal choice, all/specific/1–2 star ratings and **Written comments only**. Whitespace-only comments are excluded by that filter.
- Long comments display two lines, with **Read full comment / Show less**. Comments remain plain text.
- Clear **Showing 1–10 of 126 reviews**, plus Previous/Next page above and below the list. Applying filters returns to the first page. Only 10 reviews load per page, not all126 into the browser.
- Rating distribution is available under expandable **Rating breakdown**, reducing initial page length.
- Employee identities still omitted; owner-only server authorization and private/no-store responses retained. No new employee review submission restrictions or real database changes.

## Open the refreshed preview

1. Open http://127.0.0.1:5192/app/vendor/login and choose Owner.
2. Email `staff-demo-owner@example.com`, password `StaffOwnerPassword123!`.
3. Open http://127.0.0.1:5192/app/vendor/meal-ratings?from=2099-11-25&to=2099-11-25.
4. All choices + All ratings + Written comments only OFF → Apply filters.
5. Expect **126 fictional reviews**, displayed average **3.0/5**, and **Showing1–10 of126 reviews** (with normal spaces in the UI).
6. Next page →11–20; Previous →1–10. Expand a long comment and collapse it again.
7. Select 1–2 stars, enable Written comments only and Apply. Expect38 matching fictional reviews and displayed mean1.5/5. Pagination/count/average must now refer to those38, not126.
8. Switch to a mobile width and check meal-choice text, full comment access and readable submission date/time. The rating remains an individual score.

Only the dedicated ratings API4013 was restarted/reseeded. Old ratings browser sessions are stale: refresh and sign in again. Original full-feature preview4011/5190 was not reset. Second owner `ratings-other-owner@example.com / OtherRatingsPassword123!` still sees only one independent 5/5 example.

Restart API/frontend as in vendor-platform-meal-ratings-preview.md. To recreate the larger sample:

```bash
VENDOR_LOCAL_API_PORT=4013 RATINGS_DEMO_VOLUME=126 node backend/local/seedMealRatingsDemo.mjs
```

The count option is restricted to2–500 fictional records in the loopback-only fixture endpoint. It is not a production admin feature. Repeating the seed replaces that vendor's mock ratings only. No real employee feedback is generated or linked.

## Files changed in this refinement

- frontend/src/features/vendorPlatform/MealRatingsView.jsx: compact grouped rows, score labels, comments, filters and cursor-history pagination.
- frontend/src/features/vendorPlatform/mealRatings.css: responsive row layout and inherited table-width correction.
- backend/src/features/vendorPlatform/mealRatingService.js: validated rating/comments filter, cursor scope and page metadata.
- backend/local/vendorMealRatingFixture.mjs: matching full-result filters and safe bulk fictional scenarios.
- backend/local/vendor-milestone.mjs, seedMealRatingsDemo.mjs: local-only bounded volume option.
- backend/tests/vendorMealRatings.test.js and frontend/tests/vendor-platform/meal-ratings.spec.js: filters, cursor scopes,126-review path, read-more, Previous/Next and actual mobile cell bounds.
- This guide, updated preview guide and durable screenshots.

## Verification

- Backend full suite: **453 passed,0 failed**.
- Browser suite: **7 passed**, including126reviews, changing filters, previous/next ranges, expandable long comments and mobile cell bounds, plus previous privacy/access/retry/sign-out cases.
- Frontend build passed; existing chunk-size/Browserslist notices remain.
- RED→GREEN observed for the new filters/page contract and compact UI. Screenshot inspection exposed inherited650px table minimum width clipping mobile content despite document-wide overflow check passing. A cell-bounds test reproduced651px extent at390px viewport; min-width reset and grid sizing fixed it. Added explicit timestamp separator.
- Fresh read-only review found no important privacy/pagination issue; its timestamp-separator issue was fixed. The mobile clipping was separately caught/fixed by root screenshot review.
- Final desktop/mobile screenshots inspected and copied to durable repository paths below. Running4013health confirmed simulated-supabase,126reviews,25first-page rows and a next cursor; frontend5192HTTP200. Temporary verification session logged out.
- git diff --check passed. Original frozen archive/package verification passed in archive-only mode; current source intentionally differs. Original SQL files and production remain unchanged.

## Screenshots

- [Current desktop: ten reviews](assets/vendor-meal-ratings-r1/ten-review-desktop.png)
- [Current mobile: ten reviews](assets/vendor-meal-ratings-r1/ten-review-mobile.png)

## Remaining limitations

Real attribution/storage integration remains R2 after approved schema proof. This fixture cannot demonstrate correctness of historical real vendor assignment. Browser pagination coverage gap recorded in the original R1 report is now resolved; same-document identity replacement while a request is pending remains a browser coverage limitation (guards and sign-out/filter-race tests exist). Keyset pagination reflects a live selection, not a permanently frozen browsing session: concurrent new feedback can change total/range numbers. No guarantees of performance for production millions of reviews are inferred from this small local sample; actual SQL adapter still needs indexed queries and load checks.

No production API registration, migration, cron, notification, billing, employee booking/collection or mobile changes. Test servers4012/5191 were disposable; review4013/5192 remains running. No commit or deployment performed.

## Ten-review pagination verification

Updated the 126-review browser test first and observed it fail against the 25-row UI. Changed only the page component, pagination spacing and browser assertions. Final seven browser tests passed, exercising top Next, bottom Previous, ranges1–10/11–20, ten rendered rows, comment expansion, filters and mobile cell bounds. Frontend build and git diff --check passed. Current mobile screenshot inspected. Backend/schema/production code was not changed for this pagination adjustment; full backend453-pass evidence above is from the preceding filter refinement, not a new backend run. The review server hot-reloads the updated UI; no API reset or reseeding was required. No independent reviewer was dispatched for this small pagination adjustment.
