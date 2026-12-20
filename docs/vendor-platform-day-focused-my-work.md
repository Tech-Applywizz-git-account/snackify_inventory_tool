# Day-focused My work — V2

Implemented 8 December 2026. Local/simulated verification only. No migrations, production records, Auth settings or notifications changed.

## What the owner sees

- My work and Services are separate. My work shows the selected day's published services and relevant alerts; Services retains detailed count acceptance, preparing/dispatch, staffing and history.
- Normal visits start with today's date in IST. Explicit `date` links and older `from` links retain their selected day.
- Today / Tomorrow shortcuts, a date picker and an accessible refresh icon replace the long Refresh workspace button.
- Selecting another valid date fetches automatically. The URL records the selection, so reload preserves it. Selecting the already-active shortcut is a no-op; the icon is the explicit refresh action.
- The heading says “Meals for [date]”. Old cards clear during changes, loading/error messages name the requested date, and older or mismatched responses cannot populate the screen.
- Tomorrow's unaccepted published counts appear separately, with their actual meal date, only while viewing Today. Historical dates do not show today's unrelated tomorrow reminder.
- Important alerts include returned invoices (labelled with their billing month) and incomplete staff access/password setup. Monthly finance totals and ordinary navigation belong in their existing sections.
- Quick links are removed from V2 My work. Existing header navigation remains.

Review count / Start preparing / Mark dispatched links open the matching dated service and revision workflow; they do not perform an unreviewed mutation directly from a summary. Existing version, membership, assignment and timing guards remain in the service handlers.

## Shared internal My work

The V2 company workspaces use the same day-scoped date toolbar and remove Quick links. Role-specific work remains: office scanning/deliveries, facility deliveries, admin daily operations, finance's clearly labelled monthly queue. This does not change the separate vendor-staff My work implementation or its attendance/scanning controls.

## APIs and schema

`GET /api/vendor-platform/workspace?date=2027-01-04&scope=day`

The optional `scope=day` restricts service/assignment/delivery reads and the returned `range` to that exact date. Missing scope keeps the previous seven-day default for existing/V1 callers. Invalid scopes are rejected. Monthly finance still explicitly uses the selected date's month; no monthly payment/invoice business rule changes.

Tomorrow reminders use the existing owner-scoped services API for tomorrow only. No new business table, SQL function or migration is introduced. Existing workspace repository RPCs accept the narrower date range; current role/session and end-of-read authorization checks remain in place.

Old V2 owner links to `/vendor?service_id=...` redirect to Services with their query intact. The ordinary `/vendor` route is now My work. Services also recognises a single `date` carried by navigation, in addition to its existing range parameters.

## How to review locally

Open http://127.0.0.1:5198/january.html and sign in as an owner. Click **My work** in the header. January preview “Today” uses the selected fictional clock, initially February 1; normal app visits use real IST today.

1. Check that the Workspace date, “Meals for…” heading and service dates agree.
2. Select January 4; the page loads without an Apply button. Repeated Today/Tomorrow clicks should not blank it.
3. Reload: January 4 remains selected if it was explicitly chosen in the picker.
4. Click the refresh icon: it reloads January 4, not today or a week.
5. Open a count/preparation link: Services opens the matching date and selected service.
6. To demonstrate tomorrow reminders with existing fixtures: on the walkthrough choose **February 3, Lunch**, then **Use count-review time** (February 2 evening). Sign in as **Non-veg day owner** and open My work → Today. February 3's awaiting counts appear in the separate tomorrow section. Reload already-open product tabs after changing the preview clock.
7. Change to a historical day: the tomorrow section disappears. Finance and Staff remain accessible from navigation.

The preview is memory-only; native Auth and live production behaviour remain unverified. Recreating its memory server resets the fictional scenario and invalidates prior preview sessions.

## Verification

- Ten workspace backend tests passed, covering exact-day range, retained seven-day default, invalid scopes, tenant/session/role constraints and authorization changes during reads.
- All 31 V2 browser tests passed; all three targeted date tests passed again after the same-date shortcut correction. The running January preview probe also passed against its actual memory API, with desktop/mobile screenshots in docs/assets/january-preview/my-work-*.png.
- Date regressions cover automatic fetch, URL/reload, repeated shortcuts, delayed previous response, mismatched returned date, Retry, tomorrow separation and phone overflow.
- Frontend build passed; existing Browserslist/large-bundle warnings remain.
- Independent review found the repeated-shortcut edge case; corrected without changing backend authorization or data.

## Header alignment refinement

Admin and owner use one shared responsive date row: selected-date heading/role on the left, Today/Tomorrow/date picker/refresh on the right at desktop widths. At 850px and below the heading sits above the controls; narrow phones wrap the picker and refresh onto a second control row. Automatic fetching, URL persistence and date guards are unchanged. The preview probe checks both roles at 1440px and 390px; updated screenshots include `admin-my-work-desktop.png`, `admin-my-work-mobile.png`, `my-work-desktop.png` and `my-work-mobile.png`.

## Admin wording and daily/monthly separation

Admin/leadership My work now uses the page title **My work**, a **Meal operations · [date]** heading and **Work date** controls. The redundant Administration workspace caption is removed. The owner's wording and access remain separate.

The daily area has one Lunch/Dinner card per meal period, with the assigned vendor, publication/count, vendor response, preparation, delivery and applicable issue/action link. “No meal issues for this date” describes only this daily area, not finance. If meal details are unavailable, the UI directs the user to Daily meals instead of inventing zero counts.

Monthly finance is a separate **Finance · [billing month]** section. Invoice statuses are summary counts, not automatically tasks:

- Submitted invoice: Review invoice — [vendor].
- Approved invoice with a nonzero balance and payment feature enabled: Review payment / Review credit balance — [vendor]. This opens existing payment review; it does not assert payment eligibility or transfer money.
- Fully paid invoice: no payment task.
- Returned invoice: internal users see it as awaiting vendor correction; the owner gets a correction action.

The bounded summary covers up to five queue invoices, with full-month links. A summary without actions does not claim there are no other tasks in the full month.

The workspace API adds explicit daily summaries and `finance.actions`, using existing read data/RPCs. For scope=day monthly tasks are no longer mixed into daily tasks. Existing/default callers retain the previous task behaviour. Balance comparisons use BigInt and retain paise strings; no new SQL/migration, live account change or notification is involved.
