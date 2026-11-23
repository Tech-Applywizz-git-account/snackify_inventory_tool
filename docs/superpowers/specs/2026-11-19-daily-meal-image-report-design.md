# Daily meal image report

## Intent and scope

Add an independent Daily Image Report block to Attendance PDFs. Admins select one meal date and Day/Night shift, preview names and counts, and download a backend-generated PNG. Existing PDF filters and reports retain their behavior. No frontend attendance calculations or frontend screenshot generation.

## Approaches

1. Extend the date-range report: fewer endpoints, but its exclusion of zero-scan dates conflicts with a live daily report.
2. Dedicated daily JSON and PNG endpoints using one shared backend report builder: selected in the discussion; supports independent filters and complete zero-scan booking lists.
3. Frontend image generation: rejected because the requested image generation and business logic belong in the backend.

## UI and output

Follow-up: provide two report-type tabs under a shared Attendance reports heading: Daily image report (Single day · PNG image), and Meal attendance reports (Date range · PDF document). Default to Daily. Show one panel at a time while retaining both panels’ filter state. Support arrow keys, Home and End for tab navigation. Load date-range PDF data when its tab is selected.

Add a visible, accessible Back button to the Attendance PDFs page header. Return to the prior in-app page when available, with /admin as the fallback for direct entry or external browser history. Use the app's navigation conventions so Back cannot unexpectedly send users outside the app. This navigation addition is explicitly requested alongside the daily report.

Independent date and shift state, defaulting to today in Asia/Kolkata and Day shift (implementation defaults). Date selection covers the existing reliable attendance period through today. Loading, error, empty and download states must be explicit; stale results must not appear under newly selected filters.

Five independent lists appear side by side: Total booked, Booked & served, Booked & not served, Not booked, Skipped. Rows across columns do not identify the same person. The first three show name and meal choice, with Veg/Non-veg/Egg totals aligned at the bottom of each column. The last two show names only. Every heading includes its count. Top content includes meal date, shift, generation time and all five counts.

Include: “Booked counts include only Veg, Non-veg, and Egg meals. Skip selections are excluded from all booked counts and shown separately under Skipped.” Define Not booked as no booking or Skip selection. Use “Not served yet” while service is open; after closing, define it as no recorded successful QR check-in. A zero-scan day still includes bookings, with a visible no-check-ins-recorded note.

PNG rendering must wrap long names, escape user text, preserve all rows and footer totals, and use readable fonts. Long reports must not silently truncate; renderer limits require an explicit error. Output is generated on demand without database or object-storage persistence.

## Backend contract

- GET /api/admin/daily-meal-report?date=YYYY-MM-DD&shift=day|night returns date, shift, generated_at, service_closed, counts, lists and per-list meal_totals.
- GET /api/admin/daily-meal-report/image?date=YYYY-MM-DD&shift=day|night returns image/png with a dated, shift-specific attachment filename.
- Use existing admin authorization. Reject malformed/impossible dates, unsupported shifts, dates before reliable attendance and dates after today with 400. Database/rendering failures must not become empty successful reports. Return private no-store responses.
- Both endpoints call the same backend loader and pure classifier. Each request reads current records; a scan between preview and download may change the image, whose generation time documents the difference.
- Proposed implementation choice: server-side SVG layout rendered to PNG using a maintained Node renderer compatible with backend deployment. Confirm platform support during planning; no browser is required for generating the image.

## Data and classification

Read profiles (names, employee code, role, active), employee_cafeteria_preferences (user_id, shift), meal_bookings (id, user_id, choice, meal_date), and meal_checkins (meal_booking_id, meal_date, checked_in_at). Paginate all reads where necessary; never assume the first 1,000 records are complete.

Use the existing active non-vendor employee eligibility and shift defaults. Resolve names with the existing preferred-name/full-name fallback and include employee codes for disambiguation. Exclude guest bookings from this employee report (implementation scope decision); describe its scope in preview and PNG.

For the selected meal_date and eligible shift roster:
- booked: choices veg, non_veg, egg only;
- booked_served: food booking with a matching successful check-in;
- booked_not_served: food booking without that check-in;
- skipped: choice skip;
- not_booked: no booking record at all.

Match check-ins by booking ID, not person name or scan calendar date. Count people once, order names consistently and use IDs for identity. Existing unique booking/check-in constraints prevent duplicate counting. Unexpected duplicate or invalid source records must not silently produce misleading reconciliations.

Assertions: booked = served + not served; eligible employees = booked + skipped + not booked; each food-choice booked total equals served plus not served for that choice. Do not reuse range scan-date exclusions. Reuse existing service-close/timezone helpers.

## Historical constraint and non-goals

Implementation default: use current employee active status and current shift, matching the existing report. The user has not answered the historical-roster question; the preview and PNG must state that current roster/shift assignments are used. Historical shift reconstruction, inactive employee history, guest attendance and saved immutable report snapshots are outside this version. No new database table or migration is required for this scope.

## Builder review resolutions

Exclude guest-pool profiles from the eligible employee roster, not merely guest booking rows: guest bookings use real profile IDs. Include is_guest in booking reads and share the guest-pool identifier source rather than duplicating IDs. Apply the existing admin router's leadership access policy. Paginate with stable ordering including a unique ID. Treat unsupported booking choices as source-data errors. Package fonts for predictable server rendering; specify and verify explicit PNG dimension limits during implementation planning.

## Verification checklist

Test all food choices, Skip exclusion, no-response employees, zero scans, mixed shifts, eligibility, check-in ID matching, same-name employees, empty results and count reconciliation. Verify route authentication, date/shift validation, JSON/PNG agreement for fixed inputs, and PNG response headers. Inspect an actual rendered PNG with long names and uneven lists. Check independent UI filters, stale request handling, authenticated download and frontend production build.


## Approved daily PDF extension

After PNG sharing proved hard to read on phones/Teams, add a backend-generated daily PDF as the primary download; retain the existing full PNG as a secondary download. This remains a single-date/shift report, separate from the date-range PDF tab. Update the daily tab hint to PDF or PNG.

GET /api/admin/daily-meal-report/pdf uses exactly the same validation, leadership authorization and loader as JSON/PNG and returns a private, no-store application/pdf attachment. Use PDFKit with the bundled Noto Sans font, actual selectable text, 420 x 595 point portrait pages, summary counts and a meal-type breakdown on the first page, then five independent tables. Each list has names, employee codes and food choices where relevant, its own totals, and repeated dated/shift-specific headers plus page numbers. Wrap long names and paginate without clipping; reject impossible oversized rows/reports explicitly. Skip exclusion and current-roster/guest scope must be clear. Download daily PDF is the main action; Download PNG remains available. Neither replaces or changes the date-range PDF.

Implementation plan: add failing renderer/endpoint tests; implement PDFKit renderer and /pdf route; add authenticated PDF Blob handling and main download button; run browser tests covering file names, authentication and wrong content type; render summary, zero-scan, continuation and last pages, and extract text to verify names survive. Run the complete backend suite and frontend build, with independent review.
