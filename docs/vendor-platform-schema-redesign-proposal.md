# Vendor schema redesign — plain-language proposal

7 December 2026. Design only: no database, migration or application changes made.

## What would change

We propose replacing the feature's **55 new tables with 9 new tables**. Existing employee booking, profile, authentication and rating tables still exist; nine is the number of new vendor tables, not the total database table count.

| Proposed table | What it holds |
|---|---|
| vendors | Vendor businesses |
| vendor_memberships | Owners/staff, account state and staff permissions |
| vendor_services | Weekly arrangements and dated meal services |
| vendor_service_revisions | Frozen counts, rates and booking roster for each publication |
| vendor_service_activity | Staff assignment, confirmed attendance and independent scan states |
| vendor_financial_documents | Invoices, submitted versions and approved adjustments |
| vendor_payments | Recorded payments and their reversals |
| vendor_events | Permanent audit histories |
| vendor_operations | Settings, admitted sessions, safe request replay, file reservations, email jobs and release outcomes |

A row-type field distinguishes different records inside a combined table. Important values still have database constraints and typed columns; this is not permission to save everything as unchecked JSON.

## What stays the same for users

- Employees book in existing meal_bookings.
- Owners/staff use Vendor access without an Invoice account.
- Staff login, first password change, owner reset and deactivation keep their security rules.
- Counts are frozen when published. Vendor acceptance checks the latest revision.
- Assignment can change after dispatch, with audit. Owner can scan without staff attendance.
- Staff needs fresh photo check-in during service time before new scans.
- Office and vendor confirmations remain separate. Duplicate scans do not increase counts.
- Billing stays based on published preparation counts/rates/extras; later scans do not rewrite invoices.
- Invoice history and payment/reversal records remain auditable.
- Email retries remain bounded to three attempts, not an infinite retry loop.

## Ratings feedback

Reuse existing meal_reviews; no new ratings table is proposed. Add a nullable link to the frozen supplied-service revision so a later schedule/vendor change cannot send old reviews to the wrong vendor. This is a small proposed change to an EXISTING table, not an API-only guarantee.

Proposed first release: show the owner their Lunch ratings, date/service time and comment without employee name/email. Existing collection is Lunch-only and one review per employee/date. Dinner collection would require another explicit change. Reviews with no proven booking/service association remain unassigned; no historical guessing or automatic backfill. These proposed defaults need review.

## What fewer tables costs

The application still needs nearly the same business rules. Consolidation moves them into stricter row types, constraints, SQL functions and indexes. In particular:

- Published booking rosters become bounded JSON snapshots; realistic size/performance must be tested.
- Mixed operational records need separate permissions, indexes and cleanup behavior for each type.
- Combining schedule/service and invoice/version rows makes references more complicated.

A fresh design review also caught a reassignment issue: historical scans, attendance, reviews and invoices must keep the old captured vendor even when the service is reassigned. The detailed design now distinguishes current supplier from immutable historical ownership; this still needs SQL proof.

Nine is therefore a candidate, not a demonstrated minimum or guaranteed performance improvement. If a safeguard or realistic workload cannot fit safely, we must report that rather than remove it just to keep the number under ten.

## How we would build it after approval

1. Prove the nine-table constraints and concurrency in a disposable local database.
2. Refactor authentication, services and publication while keeping existing HTTP contracts where possible.
3. Refactor staff attendance, private files and independent scanning.
4. Refactor invoice/payment and email/release jobs.
5. Add approved vendor-feedback attribution and run the whole role/employee regression review.
6. Generate a NEW installation package/baseline and repeat backup/preflight/deployment checks before production.

Each phase gets a local verification report. Native Supabase authentication and managed Storage still need safe live testing later; consolidation does not solve those verification gates.

## Do not run the old SQL now

The old 17-file package and combined SQL still create 55 tables. They do not implement this design. They remain unchanged as reference and must not be applied while this replacement is under review. The current preview also still uses the old implementation.

No conversion of installed production data is approved. If any old vendor objects were applied since the last supplied preflight, tell us before implementing a fresh-install replacement.

## Documents

- [Detailed design](superpowers/specs/2026-12-07-vendor-schema-consolidation-design.md)
- [Every current table mapped to its proposed destination](superpowers/specs/2026-12-07-vendor-schema-table-mapping.csv)

Next approval is the design and local proof approach, not production execution. UI/workflow and weekly-form simplification remain separate feedback to address after agreeing their behavior; fewer tables alone does not change the UI.
