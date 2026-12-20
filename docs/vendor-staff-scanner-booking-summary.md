# Staff scanner booking summary

The V2 scanner displays employee bookings, vendor check-ins and not-yet-checked-in bookings from the current published revision. Per-category counts use the same roster. Published extras appear separately and have no employee tokens; they do not enter check-in progress. Remaining bookings are not automatically classified as no-shows.

Prepared migration `0081_vendor_scanner_booking_summary.sql` extends the existing guarded scanner read with aggregate `booking_summary`. No new tables, employee details or access permissions. It counts all current roster rows, independently of the latest-100 scan history limit, and excludes confirmations whose booking/category is no longer in the current published roster. Existing historical scan totals remain unchanged for compatibility.

The UI refreshes the summary after each successful scan and manual refresh. If the migration is unavailable, it shows unavailable values rather than inferring counts from incomplete history. Local preview loads the migration; production application is pending.

Validation: database regression covers category totals, extras, scan progress, republished exclusions and cross-vendor denial. Staff browser workflow tests and frontend build also run.
