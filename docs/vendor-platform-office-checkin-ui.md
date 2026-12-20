# Office meal check-in — V2 review

9 December 2026. Local UI changes only; no database migration or production configuration changed.

## Daily use

1. Open **Operations → Office meal check-in**. Without a date in the link, today in IST is selected.
2. Review the Lunch and Dinner service cards. Each shows the vendor, service hours, published meal quantity, office check-in total and scanner status.
3. Choose **Open scanner** during the available scan window. For a configured service outside that window, **View scanner** opens its existing scanner view; the backend continues to enforce scan permission and time rules.
4. Camera scanning and manual meal-token entry retain their existing behaviour and duplicate protection. Office confirmations remain separate from vendor confirmations.
5. **View check-ins** opens read-only history. It shows ten records per page from the existing latest-100 API response. Authorised reversals remain in the scanner, with their existing reason and permission requirements.

## Date selection and fetching

- **Today** applies immediately. It is the only quick-date shortcut.
- Typing or selecting a manual date changes a draft value. It does not fetch.
- **Apply** accepts a complete valid date, updates the URL and loads that date's services.
- Until Apply, the results heading retains the applied date and a message says **Date changed. Apply to load.**
- An incomplete date disables Apply. It does not trigger a request.
- The refresh icon reloads the applied date, preserving any unapplied date edit.
- Loading hides previous service actions. Failed requests show an error and Retry without exposing previous results as the selected date's data.
- Request-generation guards discard late responses for earlier dates. Returning to the tab does not silently overwrite manual date edits.

## API use

Existing APIs only:

- `GET /api/meal-checkin/scan-services?from=YYYY-MM-DD&to=YYYY-MM-DD` lists published services for the applied day, including vendor, service hours, published category quantities and scanner-setup availability.
- `GET /api/meal-checkin/services/:id/office-scans` loads the office total, scan window and latest active confirmations for each configured service. There is one such read per configured service after each list load. Failed reads display an unavailable total, never a fabricated zero.
- Existing scan/reversal endpoints and server permissions remain unchanged.

No new table, function, endpoint or employee booking source was added. Vendor service selection and V1 are preserved. The shared V2 scanner only received the office refresh icon, readable date and pagination of already returned records.

## Preview

[Role chooser](http://127.0.0.1:5198/january.html) → administrator or office role.

[Populated office services](http://127.0.0.1:5198/app/v2/vendor-office/scan?date=2027-01-04&from=2027-01-04&to=2027-01-04)

The preview clock is adjustable and fictional. January services may therefore show a closed window; use the role chooser's service-clock controls for an active scan demonstration. Existing mock confirmations may have seed timestamps different from their service date.

[Desktop](assets/office-checkin-ui/desktop.png) · [Mobile](assets/office-checkin-ui/mobile.png) · [Mobile history](assets/office-checkin-ui/history-mobile.png)

## Verification

14 browser checks passed across the workflow run and a separate default/incomplete-date check covering office date controls, stale/failing responses, mobile history, existing office token scanning, independent vendor totals and role workflows. The frontend production build passed with existing Browserslist/chunk-size warnings. Desktop and mobile screenshots were inspected.

Tests use the simulated API. Live Supabase and real-device camera testing remain part of later integration verification.
