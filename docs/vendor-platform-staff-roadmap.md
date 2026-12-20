# Revised v1 staff and meal scanning roadmap

Planning completed 2026-11-24. No new staff/scanner code, SQL migration file or production changes made in this step.

## What will be built

Owner-managed phone/password staff accounts with first-login password change, owner reset and deactivation. Owner can scan directly for their business; staff can scan only with permission and service assignment. Office scans independently. Each booked meal can count once per side; all owners/staff share one vendor count. Corrections preserve audit history.

Show published, office-scanned and vendor-scanned quantities, differences and unmatched bookings. Billing uses published quantities sent to the vendor with agreed rates/extras. Scan totals never automatically change invoices. Keep delivery status, without asking for delivered quantity.

## Milestones

| Order | Reviewable outcome |
|---|---|
| 1 | Staff account management, restricted first login, password change/reset/deactivation and session protections |
| 2 | Staff permissions/service assignments and owner scanning authority |
| 3 | Owner/staff vendor scanner, office scanner, independent duplicate protection, corrections and legacy compatibility |
| 4 | Side-by-side counts, unmatched records and unchanged invoice/payment workflow |
| 5 — verification | Full web review/fixes, exact migration/configuration guide, controlled manual/provider checks and final workflow approval |
| After approval | Separate ApplyWizz mobile implementation using the same APIs |

Each build ends with a working local demonstration, tests, review and Markdown report. Provider-dependent behavior stays unverified until checked safely. Development does not automatically apply migrations.

## Database impact

Membership schema already supports a staff role but staff functionality is absent. Plan additive migrations after0069 for staff access/native-session state, permissions/assignments, scan manifests/side history and reporting compatibility. Actual filenames/numbers are checked when development starts. Existing0054 office scan rows and0061–0069 platform history must be preserved; legacy scans need explicit classification and a cutover plan. No new SQL files were created now.

## Gates before enabling

- Safely prove Supabase phone/password without SMS, first change and reset/old-session rejection. Native auth remains preferred; no custom refresh-token system is authorised.
- Approve actual phone normalisation, password/session/temporary-expiry and scan-window/late-scan operational values.
- Confirm latest published revision at invoice approval as billing basis; successful email delivery is not a billing prerequisite.
- Review historical scan provenance, booking/service roster mapping and office correction/report compatibility.
- Separately authorise any production migration/test identity/booking or provider setting changes. Only production exists today; do not use real employee meals to fake isolated test results.

Detailed implementation plan: [milestone plan](superpowers/plans/2026-11-24-vendor-staff-meal-scanning.md).

Requirements, reset contract and action permissions: [design](superpowers/specs/2026-11-24-vendor-staff-meal-scanning.md).

Next development milestone, after explicit approval: **M1 — staff accounts and native authentication restrictions**. Phone-only creation remains disabled until its required live/provider gate is satisfied. No real notifications or new cron are planned.


M1 local checkpoint: staff accounts/authentication built; see [M1 handover](vendor-platform-staff-milestone-1.md). Prepared0070 unapplied and provider behavior unverified. Next proposed development milestone is M2 permissions/assignments, after M1 review; no scanning or mobile started.


M2 local checkpoint: explicit scanning/reverse-own grants, service assignments and minimal staff published-service list are built; see [M2 handover](vendor-platform-staff-milestone-2.md). Prepared0071 unapplied and provider/concurrency gates remain. Actual scanners are next in M3; no scan records were implemented by M2.


M3 local checkpoint: owner/staff vendor scanning and independent office scanning, duplicate/reversal rules, publication manifests and reviewed legacy compatibility are built; see [M3 handover](vendor-platform-staff-milestone-3.md). Prepared0072 is unapplied remotely. 21 browser journeys pass;361 backend tests/352 pass/9 baseline failures. Production/provider/concurrency gates remain. Next proposed development is M4 count comparison/unmatched reporting, after M3 review; mobile stays last.


M4 local checkpoint: scoped scan comparisons, complete totals, paged matched/unmatched records, revision/reversal/legacy warnings and unchanged billing are built; see [M4 handover](vendor-platform-staff-milestone-4.md). Prepared0073 unapplied;373 backend tests/364 pass/9 baseline failures,22 browser journeys/build pass. Next is M5 web verification and rollout preparation after M4 review. Real provider/migration approval and mobile remain pending.

## M5 Stage 1 checkpoint — 25 November 2026

Local verification/review preparation is complete; see [Stage 1 handover](vendor-platform-m5-stage-1.md) and [credentials/checklist](vendor-platform-web-e2e-checklist.md). The previous nine baseline failures were test-fixture problems and are corrected. M3 lost-response reversal retry now has local regression coverage. **M5 Stage 2 remains pending:** user UI review, migration history reconciliation, separately authorised migration/configuration and real provider/database/device acceptance. Mobile remains last.
