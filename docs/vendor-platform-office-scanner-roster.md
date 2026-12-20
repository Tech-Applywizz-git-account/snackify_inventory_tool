# Office scanner and full meal-booking roster

10 December 2026. Implemented locally; no production SQL run.

## What changed

Latest overview update: configured meal categories now show published booked meals, full-roster office check-ins, not-checked-in bookings and frozen published extras, plus a Total row. Counts are independent of list filters/page size. Server-clock status and updated time are displayed. Unavailable booking warnings appear only above zero. Prepared0079 was updated locally; no new tables or production SQL. Category tests and scanner browser check passed.

Latest simplification: the office scanner correction/history section and reversal controls have been removed. Backend correction capability and existing audit records remain unchanged. Earlier verification of reversals describes the prior UI checkpoint.

The service-selection cards now have one Open/View scanner action plus Compare scans. The earlier View check-ins modal was removed; full booking review happens on the scanner page. The four office-selection browser checks passed after this simplification.

Office V2 now has a compact service header, camera placeholder and Scan QR action, visible manual input, distinct success/duplicate/error feedback, and a service overview. Office confirmations remain independent of vendor confirmations.

The **Meal bookings** section shows the complete current published roster, 25 rows per page. All bookings is the default. Name/employee-code search, checked-in status and meal-choice filters apply with **Apply list filters**. Employee contact details are not exposed.

Changed/deleted/inactive/blocked bookings remain flagged unavailable. They are not treated as approval to serve. “Not checked in” includes unavailable bookings and is not a no-show or consumption count. Published extras are read from the frozen revision lines, not inferred from scan totals.

Corrections are separate: the existing latest-100 active confirmations provide permission-checked reversal actions; the new RPC also displays the latest 50 reversal notes. Earlier audit events remain stored. The booking list itself is not capped at 100. Existing scan/reversal rules, idempotency and vendor-side UI are preserved.

## API and database change

New endpoint: `GET /api/meal-checkin/services/:id/office-roster`.

Query: `page` (zero-based), `limit` (1–100), `status` (`all`, `checked_in`, `not_checked_in`), optional `choice` (`veg`, `egg`, `non_veg`) and `search` (up to 100 characters).

New prepared migration: **0079_office_meal_roster.sql**, after 0078. It adds one SECURITY DEFINER read-only RPC, callable only by service_role and guarded by existing office authorisation/session/scanner checks. No new table, data write or replacement of an existing SQL function. Profiles supply current authorised name/code; the immutable published manifest supplies membership/choice. Booking changes are flagged rather than silently changing roster membership.

The API validates query values and office MFA before invoking the RPC. The roster supplies server-clock scan-window status. UI commands wait for service verification; scans still recheck permissions, revision and time in the backend. Late list responses are ignored, failed reads hide stale rows, and camera scanning stops if roster verification fails.

The migration inventory/checksum list includes 0079. The dated December 7 combined deployment file was preserved and does not contain it. Include 0079 in a future reviewed deployment package; do not apply this alone against a database missing its prerequisites. No production migration was performed.

## Review locally

[Role chooser](http://127.0.0.1:5198/january.html) → administrator/office role → Office meal check-in → Lunch scanner.

The local preview was restarted and fictional January data reloaded. Preview clock is set to **4 January 2027, 1:30 pm IST** for Lunch review. The populated Lunch roster has 80 bookings, 5 extras and 2 seeded office confirmations. Use Previous/Next bookings and status/search filters to review all rows.

[Desktop](assets/office-scanner-ui/desktop.png) · [Mobile](assets/office-scanner-ui/mobile.png)

## Verification

12 backend checks passed across roster, scanning and route coverage, including more than 100 roster entries, invalid limits, unavailable bookings and vendor access denial. 11 workflow/browser checks passed; the scanner-specific test also passed with explicit duplicate and audited reversal verification. Desktop/mobile screenshots were inspected.

The frontend production build passed with existing Browserslist/chunk-size warnings. Prepared migration checksum verification passed, and live-preview pagination was checked through rows 26–50 of 80. Live Supabase and physical-camera testing remain pending; local tests use simulated Supabase/PGlite and manual tokens. No employee name was invented in scan-result feedback: identity is available in the authorised roster instead.

Category-review example: [6 January Lunch](http://127.0.0.1:5198/app/v2/vendor-office/services/05542757-93f9-4785-8bbd-12decba7c0e0/scan?date=2027-01-06). Current preview clock was moved to 6 January 2027, 1:30 pm IST for this example. It shows 55 vegetarian + 30 non-vegetarian bookings, 2 office check-ins and 8 extras. [Mobile category overview](assets/office-scanner-ui/category-mobile.png). Category aggregation is independent of list pagination/search/status filters; 2 backend tests, the scanner browser check, build and migration checksum checks passed.
