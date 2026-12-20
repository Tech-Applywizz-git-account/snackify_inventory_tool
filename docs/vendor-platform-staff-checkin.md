# Staff camera check-in — local implementation, 2 December 2026

## What it does, in simple terms

An assigned staff member opens their service scanner, takes a new camera photo, reviews it and confirms check-in. Only a successful server confirmation unlocks meal scanning. One check-in covers that staff member for that service; refreshing or signing in again does not require another photo. Replacement staff need their own check-in.

Check-in and new staff meal scans are allowed only during the service time. For a 1–2 pm service, 1 pm is included and 2 pm is closed. The database decides the time; changing the phone clock cannot grant access. Scan windows and existing permission/assignment/session checks still apply.

A working camera is mandatory. There is no gallery/file picker, manual attendance or offline bypass. If camera permission is denied, allow it or use another camera-enabled device. Camera capture alone, a local preview, pending upload or failed request never confirms attendance.

The current active owner of the business recorded at capture can view the private photo in Services → Staff check-ins. The list includes assigned staff who have not checked in and retained attendance after removal. Staff, other vendors, office, finance and administrators cannot download those photos by default. Reassigning a service does not transfer earlier photos to the new business; the old owner retains authorized historical API access.

Owner meal scanning, office meal scanning, scan history/reversals, dispatch, employee bookings and published-count billing keep their existing rules. This is attendance; it does not create a meal scan or alter any invoice quantity or amount. No implicit attendance/backfill is created for staff already serving.

## Local review

Use the isolated memory API and no-env web entry, not normal `npm start` against remote environment files. These commands use only loopback; no real Supabase or notifications are involved.

From the repository root, terminal 1:

```sh
node backend/local/vendor-milestone.mjs
```

From `frontend`, terminal 2:

```sh
npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5190 --strictPort
```

Then, from the repository root, once on an empty preview:

```sh
node backend/local/seedStaffCheckinDemo.mjs
```

Open http://127.0.0.1:5190/app/vendor/login . Fictional review accounts:

|Role|Identifier|Password|
|---|---|---|
|Owner|staff-demo-owner@example.com|StaffOwnerPassword123!|
|Staff|India +91, local number 9900000101|StaffDemoPassword123!|
|Administrator|admin@example.com|LocalAdmin123!|

The administrator uses http://127.0.0.1:5190/local-role-login . Vendor accounts use Owner/Staff selection on Vendor access. Setup sessions are revoked; use fresh browser sign-in. These credentials exist only after the seed and disappear when the API restarts.

Choose **25 November 2099, Lunch**. The seed fixes the synthetic database clock at **1:01 pm IST**, inside its 1–2 pm service. The printed scanner/service links preserve the service ID. This fixed clock is a review tool, not production time behavior.

1. Staff: Assigned services → select the service → scanner. Meal controls start locked.
2. Open check-in camera → Take photo → review → Confirm photo check-in. Scanning then unlocks; reload to verify it persists.
3. Owner: Services → same date/service → Staff check-ins → View photo. Assigned/not-checked-in staff and historical removed staff have distinct labels.
4. Open another role in a separate browser context. Staff has no owner photo controls; office uses its independent scanner.
5. Review failure/boundary cases through the automated synthetic fixtures: camera denial, upload/status failure, lost response, exact service end and reset/assignment revocation. Production clock or configuration must not be altered for testing.

The private photo is held only in the preview process's memory. Reloading retains it; restarting the API deletes the photo and synthetic accounts. There are no seeded real photos.

## Backend and privacy contract

Authenticated endpoints under `/api/vendor-platform`:

|Endpoint|Purpose|
|---|---|
|GET `/services/:id/staff-checkin`|Own staff status/window/readiness; owner or disabled SQL policy returns not required.|
|POST `/services/:id/staff-checkin`|One multipart `photo` plus Idempotency-Key, no caller actor/vendor/time/path fields.|
|GET `/services/:id/staff-checkins?limit=25&cursor=…`|Current owner, assigned people plus captured-business history. Default25/max50; opaque staff UUID cursor.|
|GET `/staff-checkins/:id/photo`|Authorized current owner only; binary JPEG with private/no-store/nosniff headers; no Storage URL or key in DTOs.|

Upload rate limit10/minute/user; at most2 concurrent buffered uploads per API process. Only JPEG/PNG input, at most5MiB and16million decoded pixels. sharp0.34.5 decodes, rotates, removes EXIF/location/metadata and generates a maximum1600×1600 JPEG. Recommended deployment runtime Node22; backend engine minimum is Node20.3 for AbortSignal.any. Native sharp packaging must be verified on the deployment target.

Processing is staged: authorize → normalize/hash → reserve private key/lease → upload → freshly reauthorize and finalize. No SQL transaction waits on Storage I/O. A reset, deactivation, lost permission/assignment, changed business, expired lease or service deadline prevents finalization. Same-key body conflicts reject; completed attendance is immutable and never overwritten by another photo. Exact committed meal-scan replays remain available under existing scope rules; new confirmations are gated.

Photos use a separate **private `vendor-staff-checkins` bucket**. Authenticated/anonymous direct Storage access is restricted; tables and private helper RPCs are not exposed to normal clients. The backend uses service-role RPCs with explicit actor/session checks. Owner authorization is checked again after downloading before sending bytes. Preview/owner object URLs and camera tracks clear on blur, navigation, logout or denial; late responses cannot restore a cleared photo. Previously viewed bytes cannot be recalled.

The UI requires a new camera capture. A normal web server **cannot prove camera freshness, liveness or physical location** from uploaded bytes. This is not biometric or location verification; there is no geofencing or face matching.

## Migration and effect on existing database

Prepared **0078_vendor_staff_service_checkin.sql**, after the earlier16 candidates through0077. It has only been exercised in disposable PGlite memory databases; **not applied to production**. Earlier77 forward-file hashes remain unchanged by this implementation; inventory becomes78 references/17 vendor candidates.

New tables: policy, upload reservations, confirmed attendance and append-only attendance events. New private functions cover status/reserve/finalize, owner list/photo access and cleanup. A restrictive private Storage bucket policy is added. Installation refuses an existing bucket with this name rather than reusing or changing an unknown bucket.

One existing function **vendor_meal_scan** is replaced in this new forward migration to add the staff-only prerequisite before new confirmations and recheck the deadline after lock waits. It does not add the prerequisite to shared read/reversal guards. The SQL policy starts disabled. Owner/office paths, exact replay, financial history and legacy scanning keep their existing prerequisites. No Auth/signup/session trigger, old meal data, existing cron or email configuration is changed by0078.

Do not run0078 alone against the old production schema. Reconcile migration history, backup/restore, prerequisites, deployed web/backend versions and the existing compatibility findings first; then apply the approved full ordered package in its maintenance window. Installing SQL is separate from enabling attendance. No migration application is authorized by this report.

## Cleanup and launch gates

Retention is deliberately NULL with enforcement off. An operator must approve a retention duration (SQL bounds1–365days), privacy wording, cleanup ownership/cadence and activation window. The local review's7day retention is fictional, not a production decision. Upload reservation lease defaults5minutes (SQL configurable60–3600seconds); Storage fetches have15second abort limits. These limits and the per-process rate/concurrency settings require launch review.

Expired photos immediately become unavailable to owner reads by database time. Cleanup claims at most25 expired/abandoned rows, deletes private objects and only then marks successful deletions complete. Failure leaves a leased, retryable tombstone; a later operator invocation can reclaim it after5minutes. Attendance/name/time/audit remains. A cleanup claim prevents the pending upload being finalized. There is no infinite retry loop or newly configured cron.

The operator command is inert without `--execute`:

```sh
node backend/scripts/vendor-staff-checkin-cleanup.mjs
```

Only after environment/migration/retention approval, the operator can use `--execute [1–25]` with reviewed backend configuration. That **deletes photos**; it was not executed against any remote database or Storage. The operator must arrange a bounded recurring maintenance caller and monitor failures; no caller has been configured here.

Activation needs both runtime flags `VENDOR_STAFF_CHECKIN_SCHEMA_READY=true`, `VENDOR_STAFF_CHECKIN_ENABLED=true`, all existing staff/scanning readiness gates, and the SQL policy enabled with approved retention. Deploy compatible API/UI first. SQL-required attendance remains enforced if the API/UI is unavailable; no fallback bypass exists. Keep policy off until the native acceptance checks and user approval are complete.

Unverified: real Supabase staff phone/password/reset/session behavior, native multi-connection lock races, Storage bucket/policies/service-role SDK behavior, cancellation/late object-write reconciliation after crashes, actual device cameras/HTTPS permissions, deployed sharp package/runtime, actual retention deletion/caller monitoring and stakeholder acceptance. Only a production project exists; no remote accounts/photos/settings or live verification were used. The separate pre-existing guest-login finding remains separately tracked, not a new migration dependency.

## Verification and changed files

Validation results and final review are recorded below after the complete local suite. Main implementation files: new backend `staffCheckinRepository/Service/Router/Image/Storage/Cleanup.js`, operator cleanup command,0078; backend platform router/staff gateway/server wiring; new frontend StaffCheckinPanel/OwnerStaffCheckins/staffCheckinClient and scanner/service/client wiring; local SQL loader/memory Storage/clock fixture and seed; tests, pinned sharp lockfile/runtime declaration and this documentation package.

No production change, migration application, real notification, configured scheduler, mobile change, commit or deployment was performed.

### Local verification detail and practical limits

Status is revalidated on entry/focus/refresh and every30seconds while visible. The controls can briefly display the last known window status between reads; the database rejects a new action at the exact deadline regardless. A successful status read is not a permanent permission grant. An earlier response cannot override a newer denial.

Owner history includes captured-business records through the private API even after a service is reassigned. The regular Services chooser follows the existing current-service visibility rules; cross-business historical service discovery is not a new gallery/directory in this milestone. Already downloaded photo bytes cannot be recalled.

Saved screenshots use generated plain-color camera frames, not people: [staff confirmed](assets/vendor-staff-checkin/staff-confirmed-desktop.png), [owner photo](assets/vendor-staff-checkin/owner-photo-desktop.png), [390px failure state](assets/vendor-staff-checkin/staff-mobile-held.png). Screenshots remain in the repository after the preview stops.

### Final local checks

- **443/443 backend tests passed**, including11 attendance SQL and10 API/image/storage tests. The full suite uses dummy provider configuration and isolated PGlite/loopback HTTP.
- **57/57 web tests passed** on fresh memory/no-env services, including8 new attendance flows plus the existing owner/office/finance/staff/legacy journeys.
- Web production build passed. Existing large-chunk/Browserslist warnings remain. Dependency install reported advisories; their baseline attribution was not audited here. No broad dependency upgrades/audit fixes were included.
- `git diff --check` passed; **78/78 migration checksums** verified. Earlier77 SQL files were not edited by this milestone.
- One fresh read-only review completed; all3 Important findings were fixed and verified by the full post-fix suites. Preview readiness is recorded below. Automated passes do not establish native Auth/Storage/production readiness.

### Final fresh review and one tested fix pass

One independent read-only review found three Important issues. Their regressions reproduced the failures before fixes: (1) runtime-disabled status returned403 through the staff gateway and locked legacy scanning; (2) a live same-key retry near expiry could race cleanup while a healthy upload completed; (3) late camera permission/image encoding could restore media after denied/closed/disabled status. The gateway now forwards the exact status GET to the disabled handler, live retries renew their full reservation lease under the cleanup row lock and recheck the service deadline, and an independent media generation invalidates pending permission/encoding on stop, denial or terminal status. Post-fix full suites:443/443 backend,57/57 web; production build,78/78 checksums and whitespace checks passed.

**Deferred minor:** add a genuine animated-PNG/APNG regression and, if needed, reject its animation-control chunk explicitly. The current decoder checks frame metadata and always normalizes accepted input into a still JPEG; explicit APNG frame-count rejection is not established by current tests. Normal camera UI generates JPEG. This is a test/detection gap, not a claim that camera freshness can be verified.

**Review limits retained:** real Supabase revocation, native PostgreSQL contention, Storage behavior after aborted requests, physical cameras/permission dialogs and production rollout/configuration were not judged by the local review. They remain acceptance gates. A provider completing an aborted write after cleanup requires live reconciliation checks; ordinary healthy near-expiry retries are now covered by lease renewal.

### Running review instance and cleanup

Final preview is running at http://127.0.0.1:5190/app/vendor/login with the fictional credentials above. Review25November2099 Lunch; fixed local time1:01pmIST. Fresh seeded service ID: `6c8ac16c-7e46-4779-b8ba-5f011d94dbde`. After sign-in, [staff scanner](http://127.0.0.1:5190/app/vendor/services/6c8ac16c-7e46-4779-b8ba-5f011d94dbde/scan) and [owner service](http://127.0.0.1:5190/app/vendor/services?from=2099-11-25&to=2099-11-25&service_id=6c8ac16c-7e46-4779-b8ba-5f011d94dbde) open that service directly. These links last only until the API restarts.

The corrected seed completed successfully on a fresh memory API. Earlier disposable preview/test processes and failed seed data were cleared. Setup and smoke-check sessions were revoked; one owner/staff account, one published service, zero meal scans and zero attendance photos remain for manual review. Real photo storage was never used; screenshots contain synthetic frames. The maintenance command was invoked only without --execute and made no changes. No production accounts/passwords/settings/migrations/notifications or cleanup were touched. The final API/frontend intentionally remain running; restart the API to discard all fictional data and user-captured local photos.

Browser tests now require fresh ports by default; stop this preview before rerunning them. `VENDOR_TEST_REUSE_SERVER=true` is an explicit developer opt-in, not the verification default, because reusing stale processes previously obscured the current code.


## Complete preview guide — 3 December2026

The running memory dataset was expanded without resetting the original camera-review service. Current credentials, exact role menus/dates, invoices/payments/weekly examples, optional automatic-release controls and restart limitations are in [the complete local preview guide](vendor-platform-local-preview-guide.md). Earlier service IDs/zero-count notes in this2December report are historical snapshots; use the current guide for review. Production was not changed.
