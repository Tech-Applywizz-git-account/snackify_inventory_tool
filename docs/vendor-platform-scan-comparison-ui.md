# Admin / office scan comparison — daily table

Updated 10 December 2026. Only Scan comparison changed; the scanner and office meal check-in cards are unchanged.

## Daily flow

- Direct entry defaults to **Today / Lunch / All choices / All bookings**.
- Today and Lunch/Dinner apply immediately. Manual date, choice and employee-search edits wait for Apply. Refresh reloads applied filters.
- A service-card link retains its date, shift and vendor/service context. Lunch is the direct-entry default, not a replacement for an explicitly linked Dinner service.
- The assigned vendor name appears in the heading. There is no Vendor selector because the date and meal identify the assigned vendor. Obsolete vendor-filter URL values are ignored on the admin screen.
- The table places Office and Vendor statuses on the same employee booking row. Filters: All, One side only, Office only, Vendor only, Neither side and Both sides.
- Neither side means a published booking with no matching confirmation on either side. Employees who never booked are not included.
- Names/codes and choices are shown with pagination and responsive mobile rows. Changed/unavailable booking warnings and provenance notes are retained. No correction actions or employee contact details are added.

## Implementation / scope

Admin and vendor use the shared daily table, with different backend scope checks. Admin uses `/api/meal-checkin/comparison-roster`; vendor continues to use `/api/vendor-platform/comparison-roster` and remains restricted to its own business/assigned services.

Prepared, unapplied 0080 was updated to accept an optional vendor filter inside the authorised report scope. It remains one read-only service-role RPC, adding no tables or writes. No new migration number was introduced for this correction. Inventory/checksum records were updated. No production SQL was applied. The dated December 7 combined rollout file still predates 0079/0080.

## Review

[Admin direct entry — verify Today/Lunch defaults](http://127.0.0.1:5198/app/v2/vendor-office/scan-comparison)

[Populated January comparison](http://127.0.0.1:5198/app/v2/vendor-office/scan-comparison?from=2027-01-04&to=2027-01-04&shift=day&group=one_side)

Select administrator/office via [role chooser](http://127.0.0.1:5198/january.html) if the simulated session expired after the API restart. Mock January data was reloaded.

[Desktop](assets/admin-comparison-ui/desktop.png) · [Mobile](assets/admin-comparison-ui/mobile.png)

## Validation

17 browser checks passed across admin defaults/table/filtering, linked services, denied responses, mobile, vendor-owner regressions and existing role workflows. Three backend roster checks passed, including authorised admin vendor filtering, vendor isolation, staff revocation and snapshot-safe pagination beyond 100 records. Frontend build passed with existing Browserslist/chunk-size warnings.

Actual admin direct entry was also checked in the running preview on desktop/mobile: Lunch selected and table visible. The redundant Vendor filter was subsequently removed and the three admin comparison checks passed. Live Supabase verification is still separate from these local simulated checks.
