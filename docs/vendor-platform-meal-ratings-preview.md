# Meal ratings — local preview guide

7 December 2026. Ratings stage R1 only. Real review attribution and the nine-table database redesign are not implemented.

## Current compact review

The dedicated preview now contains **126 fictional reviews** for the first owner. Use the [updated compact-list walkthrough](vendor-platform-meal-ratings-ui-refinement.md) for rating/comment filters, Previous/Next pages and long-comment expansion. All ratings still display3.0/5 rounded, but the review count is126. Older two-review examples below have been updated where applicable.

## Open

Dedicated ratings preview: http://127.0.0.1:5192/app/vendor/login

After owner sign-in: http://127.0.0.1:5192/app/vendor/meal-ratings?from=2099-11-25&to=2099-11-25

The separate API is http://127.0.0.1:4013/health and must report simulated-supabase. This dedicated preview was started and seeded during handover. Existing whole-feature preview ports 4011/5190 were not stopped/reseeded; their data is separate. Mobile M1 preview credentials do not work here.

| Owner | Password | Expected feedback |
|---|---|---|
| staff-demo-owner@example.com | StaffOwnerPassword123! | 126 fictional reviews with mixed scores, displayed mean 3.0/5 |
| ratings-other-owner@example.com | OtherRatingsPassword123! | One review: 5/5 vegetarian; no first-owner comments |

Choose **Owner**, not Staff. These are generated fictional local accounts, not production or Supabase identities. Separate ports have separate browser storage; sign in on 5192 even if already signed in on 5190.

## What to show

1. Sign in as the first owner and choose **Meal ratings** in vendor navigation. On a narrow screen open the navigation menu.
2. Set From and Through to **25 November 2099**, then Apply filters. Choosing dates in the direct URL above also initializes the range.
3. Show mean **3.0 / 5**, review count **126**, rating distribution and both meal-choice averages. All summaries cover matching reviews, not only a page.
4. Show **Lunch**, service time **1:00–2:00 pm IST**, and separately submitted **2:30 pm IST**. Rating submission time is not the meal serving time.
5. Select Vegetarian and Apply filters: only vegetarian reviews and its matching average/count, no non-vegetarian comment.
6. Set both dates to **26 November 2099**, Apply: no reviews and no average, rather than a misleading 0/5.
7. Sign out via Account menu. Sign in as second owner and select 25 November: only its 5/5 feedback appears.
8. Employee names, email addresses, phones and profile IDs are omitted from the vendor response. Free-text comments may self-identify their author; this is not a guarantee of anonymous writing.

The fixtures do not submit real employee ratings or run real attribution. Other sections in this dedicated ratings instance may be empty because it only prepares ratings accounts/fixtures; use the original 5190 preview for the broader service/scanning workflow.

## Access and scope

Owner-only read page. Staff, company accounts, missing sessions and revoked owner admission are rejected by the ratings API. Owner capability controls navigation, but the backend guard is authoritative. No owner editing/deleting/replying to reviews. Lunch only: employee dinner collection was not added. No notification, cron, billing or scan changes.

Default range is the latest seven IST dates, so Today normally has no fictional reviews. Maximum 62 dates inclusive; this UI requests10reviews per page; raw API default25/max100. Next page appears only with more results; the126-review main example spans13pages at10reviews per page in this UI; the raw API default remains25.

## Restart dedicated ratings review

From repository root, separate terminals:

```bash
VENDOR_LOCAL_API_PORT=4013 node backend/local/vendor-milestone.mjs
```

Wait for API health, then seed once (safe to repeat for the ratings fixtures; it does not reset existing owner credentials):

```bash
VENDOR_LOCAL_API_PORT=4013 RATINGS_DEMO_VOLUME=126 node backend/local/seedMealRatingsDemo.mjs
```

Frontend:

```bash
cd frontend
VENDOR_LOCAL_API_PORT=4013 npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5192 --strictPort
```

Do not substitute production URLs or keys. Local seed verifies simulated-supabase and binds loopback only. Repeating the seed replaces that demo vendor's fictional ratings, not production data. If an existing local owner's password was intentionally reset, the seed does not overwrite it; use the changed credential or start a fresh disposable instance. API restart loses memory-only accounts/fixtures and old browser sessions: reseed and sign in again.

## Screenshots

Inspected desktop and mobile Chrome screenshots are saved durably in this repository:

- [Desktop](assets/vendor-meal-ratings-r1/desktop.png)
- [Mobile](assets/vendor-meal-ratings-r1/mobile.png)

## Remaining work

R2: after consolidated-schema proof/approval, inspect actual meal_reviews schema and implement additive immutable supplier attribution and real owner repository. This preview cannot prove that a real employee review reaches the correct vendor. No historical backfill is included.

R3: full shared-flow/live acceptance after approved migrations/deployment. Current production backend has no registered ratings endpoint, and fake data is never a production fallback.
