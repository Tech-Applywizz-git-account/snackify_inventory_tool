# Nine-table vendor schema proof

**Target: 55 → 9 physical vendor tables (46 fewer).** The compact preview runs the nine-table candidate in disposable PGlite. The deployment still uses the original repository interfaces. The [rehearsal package](../../../docs/rollout-runs/2026-12-14/nine-table-rehearsal/README.md) includes the ordered SQL, catalog checks, and hashes.

- [Design](../../../docs/superpowers/specs/2026-12-07-vendor-schema-consolidation-design.md)
- [Complete 55-table mapping](../../../docs/superpowers/specs/2026-12-07-vendor-schema-table-mapping.csv)

Run from the repository root:

```sh
node --test backend/spikes/vendor-schema/nine-table-proof.test.mjs
```

The first check compares the mapping against actual CREATE TABLE declarations in migrations 0061–0083. The preview catalog contains 54 vendor tables and an office check-in view. It substitutes vendor identity tables and omits the 0061 vendor platform audit table. The migration inventory contains 55 physical vendor tables.

The second check creates a fresh in-memory PGlite database. It verifies the physical table count, role restrictions, typed foreign keys, independent scan sides, immutable published and approved records, captured vendor ownership after reassignment, and payment limits, references and reversal integrity. A reversal frees the active payment reference, matching migration 0069 and the existing payment tests. The older proposal's permanent reference claim would change that behavior.

The initial relational proof exercises direct SQL as the database owner. The allocation API milestone below adds a local adapter for the existing HTTP contract. Neither is a complete fresh-install schema or a migration for any environment. The mixed record tables still need kind-specific columns and transition rules for the full application. The test covers sequential payment integrity in PGlite. Concurrent database sessions, adjustment and reconciliation rules, employee compatibility, native authentication, private media, cleanup, and workers still need verification. The final table count depends on proving those contracts and practical roster performance.

To reduce below nine, combining the audit ledger and the mutable operations table is technically possible. Keep them separate in the candidate so immutable records and expiring operational data have distinct write and cleanup boundaries. Revisit the count only where a merge preserves those boundaries and simplifies actual use.

## Allocation API milestone

The local allocation adapter applies `allocation-proof.sql` over the same nine tables. It adds columns, indexes and foreign keys for dated services, count snapshots, service events and request receipts. It creates no tables. The existing allocation router and service run against the adapter in a loopback HTTP integration test, with fixture identities and existing booking-table stand-ins.

```sh
node --test backend/spikes/vendor-schema/*.test.mjs
```

The HTTP test covers weekly default creation and overlap checks; materializing Lunch and Dinner; rejecting publication before cutoff and before the configured opening; rejecting changed counts; publishing frozen counts and rosters; owner acceptance; preparing and dispatching; and office delivery confirmation. It also checks exact retries, changed retry input, stale versions, cross-vendor access and a removed session. Each test starts from a fresh PGlite database. There are still exactly nine vendor tables after the flow.

This allocation test uses an injected fixture clock and identity middleware. The access milestone below exercises session admission separately. The weekly schedule and count correction checks below extend the allocation slice. Count email remains separate. The repository adapter remains isolated from the regular preview and deployment. The finance milestone below uses those same delivered services.

## Finance API milestone

`finance-proof.sql` adds invoice version snapshots, audit references, upload metadata and finance request receipts to the same nine tables. The existing invoice and payment routers and services use the local finance repositories. The test uploads and retrieves fictional invoice bytes from isolated memory storage.

The HTTP workflow races submissions for one service, returns the accepted invoice with a reason, replaces its attachment while preserving the previous version and covered services, and approves the captured service claim. It then checks a delivery correction can hold payments, records a partial payment, races two attempts to settle the outstanding amount, reverses one payment and records the correction. The owner statement ends with the expected paid total and zero balance. The test also checks vendor isolation, unauthorized payment recording, audit history and exact retry behavior.

The compact slice verifies payment proofs scoped to an approved invoice and exact-evidence reconciliation clearance. A changed delivery record reopens the hold, and a failed delivery cannot be overridden by clearance. Competing HTTP requests share one PGlite instance, which serializes its SQL transactions. Multi-connection validation and managed private storage remain open. Post-approval adjustments are deferred.

## Owner and staff access API milestone

`access-proof.sql` adds membership credential state and scan permissions, admitted sessions, and credential-operation reservations to the nine existing tables. The current vendor, staff and permissions HTTP routers use the proof repositories in a local integration test.

The test covers the owner invitation and activation flow, sign-in, logout and session-generation checks. It provisions a staff member, blocks full access with a temporary password, changes the password, grants and removes scanning permission, tests a failed provider reset, recovers and deactivates the account, and reactivates it with an expiring temporary password. It verifies that staff cannot use owner or finance routes, one vendor cannot edit another vendor's staff, and revoking an owner admission blocks allocation, invoice and statement reads. A simulated disable/re-enable also leaves the old admission invalid. Credential-operation receipts contain no passwords.

The fixture also exercises owner password recovery via the local inbox. An interrupted password reset blocks prior sessions. An administrator can verify identity and restart recovery so the owner can request a fresh link. Managed Supabase signup, password hooks, native credential attestation and true concurrent sessions remain to be verified.

## Staff operations API milestone

`staff-operations-proof.sql` extends existing service, activity, upload and audit tables with approved scan windows, versioned assignments, photo reservations and current scan receipts. It introduces no physical tables. Existing assignment, photo check-in and meal scan HTTP routes use the local repositories.

The HTTP test assigns serving staff to a published service, normalizes a fictional image through the existing photo service, interrupts an upload by removing the assignment, then completes a new check-in. It verifies owner-only photo access, current scan permission and attendance gates, signed booking tokens, stale revisions and blocked employees. One booking is recorded independently on the office and vendor sides. Duplicate scans keep counts steady, and reversing an authorized staff scan leaves the office record intact.

The local cleanup worker deletes eligible abandoned or expired photos and retries failed deletes after a lease expires. The attendance record remains available after its photo expires. Live database locking, the production cleanup cadence and managed private storage still need verification.

## Scan cutover and comparison API milestone

`scan-cutover-proof.sql` adds import evidence to existing service activity and audit records, plus a compatibility view over the existing `meal_checkins` table. A proof-only admin route reviews historical check-ins, classifies them and approves a versioned cutover window. Approval requires a published roster and review of same-date history. The legacy scanner target lookup resolves a booking to its current service and revision once cutover is active.

The HTTP test verifies that a classified office check-in keeps its original ID and actor in the active view and counts once after cutover. Unclassified records stay in the original history. After cutover they appear as a warning in comparison and are excluded from active office counts. Reversing an imported scan removes the active check-in while preserving the legacy row and audit records. The test also covers roster filters and corrections, paginated comparison, changes between pages, and vendor isolation. Employee-level comparison is office-only in the proof. Vendor owners can retrieve aggregate reports for their own services.

The proof still uses nine physical vendor tables. The legacy scanner target lookup is exercised separately from the deployed legacy HTTP route. Browser testing, the original preview integration, multi-connection PostgreSQL validation and replacement migrations are separate work.

## V2 browser preview

This preview applies the proof SQL to a fresh in-memory PGlite database and seeds the demo through the vendor HTTP routes. It binds to loopback and uses synthetic identities, a local inbox and memory-backed attachments. Restarting the API recreates the dataset.

Run from the repository root in separate terminals.

```sh
node backend/spikes/vendor-schema/preview.mjs
```

```sh
cd frontend
VENDOR_LOCAL_API_PORT=4022 npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5202 --strictPort
```

Open [internal sign-in](http://127.0.0.1:5202/local-role-login) or [vendor sign-in](http://127.0.0.1:5202/app/vendor/login). The API health response includes `nine-table-pglite` and the vendor table count.

| Role | Fictional sign-in | Password |
|---|---|---|
| Admin | `admin@example.com` | `LocalAdmin123!` |
| Finance | `finance@example.com` | `LocalFinance123!` |
| Office | `office@example.com` | `LocalOffice123!` |
| Facility | `facility@example.com` | `LocalFacility123!` |
| Vendor owner, Cedar Kitchen | `compact-owner@example.com` | `CompactOwner123!` |
| Second owner, Harbor Kitchen | `compact-other@example.com` | `CompactOther123!` |
| Vendor staff | Country code **+91**, phone **9900000231** | `CompactStaff123!` |
| Employee, Lunch | `lunch-employee@example.com` or `lunch-skip@example.com` | `LocalEmployee123!` |
| Employee, Dinner | `dinner-employee@example.com` or `dinner-skip@example.com` | `LocalEmployee123!` |

The review clock starts on 3 February 2027 at 1:01 pm IST. Finance opens **My work** for February. Invoice numbers starting with `demo-compact-` cover awaiting review, returned, partially paid and paid. On 3 February, Lunch has an assigned staff member, an approved scan window, one imported office check-in and a pending delivery. Confirm delivery to make that Lunch selectable on a new Cedar Kitchen invoice. Draft Lunch and Dinner services are available for 4 February. To review the 4 February Lunch publication window after cutoff, set the demo clock to 3 February 2027 at 8:35 pm IST through the local admin clock endpoint and reload.

The [demo manifest](http://127.0.0.1:5202/__local/nine-table/scenario) lists service and invoice IDs. Local admin routes under `/__local/nine-table` also expose the clock, fictional scan tokens and the cutover controls to an approved role. The legacy scanner compatibility endpoint uses the proof adapter and existing check-in rules. Hosted identity, private storage, scheduler and Graph delivery still require integration checks.

### Automatic publication and local count email

Release policy, release holds and count email jobs fit in `vendor_operations`. Automatic publication starts disabled for each shift. To rehearse it with the fictional clock, enable a shift with the administrator's local session via `POST /__local/nine-table/release-policy` and JSON `{"shift":"day","enabled":true}`. The default manual review window is one hour, followed by 15 minutes of grace. For the 17 February Lunch fixture, move the local clock to 16 February at 9:30 pm IST and call the release worker.

| Preview worker | JSON input | Local bearer token |
| --- | --- | --- |
| `POST /api/cron/vendor-count-release` | `{"meal_date":"2027-02-17","shift":"day"}` | `local-release-secret-for-preview-only-12345` |
| `POST /api/cron/vendor-meal-count` | `{"meal_date":"2027-02-17","shift":"day"}` | `local-vendor-email-secret-for-preview-only` |
| `POST /api/cron/vendor-email-retry` | `{}` | `local-vendor-email-secret-for-preview-only` |

Each published revision queues one owner copy and one internal copy. The worker captures both in the [local email inbox](http://127.0.0.1:5202/local-inbox). Review the email status in Daily meals and publication holds in My work. The local worker endpoints are called explicitly in the rehearsal. Production needs the approved replacement schema, enabled flags, a POST-capable scheduler and a controlled Microsoft Graph test.

Employee sign-in opens the existing Meal Booking screen. Select 4 February to book or skip, then open My Meal Box for the collection QR. For the demo’s Wednesday booking date, Lunch opens at 9 am and closes at 8 pm IST. Dinner opens at 6 pm and closes at midnight IST. The default clock is inside the Lunch window. Use the local admin clock endpoint to move into the Dinner window. The employee preview uses the shared booking policy and stores choices in `meal_bookings`, which publication reads directly. The local flow covers booking, skip, and QR check-in. Meal coins, production email and printing are outside this preview.

Run the browser tests from `frontend`. The test server uses separate ports and its own dataset.

```sh
npx playwright test --config vendor-compact.playwright.config.js
```

### Booking-to-payment walkthrough

The browser walkthrough uses Cedar Kitchen’s 4 February Lunch. A fictional employee books Vegetarian and a second employee skips. The admin publishes four booked meals and two billable extras. The owner accepts the count, marks preparation and dispatch, and uses the employee’s QR token in the vendor scanner. Office scanning records the same booking on its own side, then office staff confirm delivery.

The owner submits `DEMO-EMPLOYEE-TO-PAYMENT` for ₹625.00. Finance opens the PDF from My work, approves the invoice, and records ₹300.00 followed by the ₹325.00 balance. The vendor statement shows the same invoice as Paid with ₹0.00 outstanding and both payment references. The isolated browser test creates this invoice as it runs.

### Remaining role checks

The browser suite also exercises the 3 February Lunch with a synthetic camera stream. Vendor staff confirm a photo before scanning. Cedar Kitchen’s owner can open the resulting JPEG. Office sees the matching office and vendor check-ins for the same booking. The facility manager confirms delivery from My work, then Finance sees Delivered in the invoice’s Current service checks. Harbor Kitchen can sign in but receives a not-found response when requesting Cedar Kitchen’s service, invoice, attachment or check-in photo.


### Weekly defaults and count corrections

Admins can edit rates, extras and operational times on an active or upcoming default, shorten an active default, or cancel one before its first applicable service date. To change suppliers, end or cancel the existing default and create a replacement. Published services retain their captured vendor, rates and count snapshots.

Drafts that refer to a changed or retired default show a warning. **Refresh weekly defaults** loads the matching current default and requires a fresh count review. During the review window, admins can publish a correction until the vendor accepts. The previous revision remains in history, and the vendor must respond to the new revision.

The browser check edits the Thursday Lunch default, refreshes a draft for 11 February, publishes revision 1, and publishes revision 2 after the vendor rejects the first. The repository test also covers a changed booking count, cancellation retries, and refreshing a draft against a replacement supplier. These checks use the same nine vendor tables.
