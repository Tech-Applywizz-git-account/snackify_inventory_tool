# Vendor scan comparison — daily booking table

10 December 2026. Implemented locally, no production SQL applied.

## Daily use

- Default: **Today / Lunch / All choices / All bookings**. Explicit linked dates/services are retained; linked Dinner services resolve to Dinner.
- Today and Lunch/Dinner are immediate quick choices. Date, meal-choice and employee-search edits wait for **Apply**.
- The refresh icon reloads the applied scope and restarts at the first page. Unapplied date/search edits remain drafts.
- One table shows employee name/code, meal choice, Office check-in and Vendor check-in together. Mobile rows retain both labelled statuses side by side.
- Status filters: All bookings, One side only, Office only, Vendor only, Neither side and Both sides.
- Summary counts follow the applied date, meal choice and employee search, independently of the selected status group.
- Pagination uses 25 rows per page; clicking Next/Previous brings the updated table heading into view. A changed snapshot restarts the first page with an explanation.

## What the groups mean

Both sides means the **same booking and published meal choice** have active confirmations from office and vendor. Equal overall totals alone do not prove matches.

Neither side requires a current published roster booking with no matching active confirmation on either side. Employees who never booked are not included. Changed/unavailable bookings remain marked; they are not approval to serve. Extras do not have employee booking tokens and are outside the booking table.

The table is read-only. Billing, scanner correction rules and audit history are unchanged. No employee email, phone or other contact details are returned.

## API / database

New endpoint: `GET /api/vendor-platform/comparison-roster` with date, shift, optional service_id/choice/search/group, page, limit and snapshot_id. Staff gateway permits only this explicit read path when comparison is enabled; current permission/assignment/session checks still apply in the database.

Prepared **0080_vendor_comparison_roster.sql**, ordered after 0079, adds one read-only SECURITY DEFINER RPC restricted to service_role. It uses existing report scope and immutable current manifests, preserves provenance warnings, and checks snapshot identity for later pages. No new tables, writes or existing function replacements.

The local SQL loader and migration inventory/checksums include 0080. Earlier migrations are unchanged. The archived December 7 combined rollout file predates both 0079 and 0080; it was not regenerated. Neither new migration was applied to production.

V1 vendor range comparison remains unchanged. Admin/office now uses the same daily table with an All vendors filter; vendor ownership restrictions remain unchanged. The new vendor V2 table is at `/app/v2/vendor/scan-comparison`.

## Review

[Role chooser](http://127.0.0.1:5198/january.html) → Everyday Kitchen owner.

[Populated comparison](http://127.0.0.1:5198/app/v2/vendor/scan-comparison?from=2027-01-04&to=2027-01-04&shift=day&group=all)

[One-side-only example](http://127.0.0.1:5198/app/v2/vendor/scan-comparison?from=2027-01-04&to=2027-01-04&shift=day&group=one_side)

Fictional Lunch data: 80 bookings, 1 office-only, 1 vendor-only, 1 matched and 77 neither. Vendor is automatically scoped to its own services. The mock API was restarted/reseeded for the new RPC; existing sessions may need role selection again.

[Desktop](assets/vendor-comparison-ui/desktop.png) · [Mobile](assets/vendor-comparison-ui/mobile.png)

## Verification

12 backend tests passed: all four booking states, vendor isolation, more than 100 roster rows, snapshot changes, staff revocation and existing comparison/router regressions. Four new browser checks passed for defaults, Apply/refresh, mixed side-by-side rows, mobile layout and the staff HTTP assignment gate. Ten existing role-workflow checks also passed. Frontend build passed with existing Browserslist/chunk-size warnings.

Desktop/mobile screenshots were inspected and live mock pagination verified through page 2 of 4. Checks use simulated API/PGlite, not live Supabase. Physical camera/production migration verification remain separate.
