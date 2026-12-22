# Staff milestone M4 — scan comparison and unmatched meals

Completed locally on 24 November 2026. **No production migration, account/data change, notification, cron change or mobile work was performed.** Prepared0073 remains unapplied remotely. This report describes local evidence, not live Supabase acceptance.

## In simple terms

Owners, authorised staff and office users can open **Scan comparison** and see:

- The published count sent to the vendor, with booked meals and extras shown separately.
- Office scan count and vendor scan count.
- **Difference = office scans minus vendor scans.** A negative number means more vendor confirmations; positive means more office confirmations. Zero does not necessarily mean every meal matches.
- Meals scanned by both sides, only the office, or only the vendor. Click the corresponding group to see its meal records.
- Filters for meal dates, lunch/dinner, meal choice and service.
- Clear notes for reversed confirmations, changed/unavailable bookings, old-revision evidence and unclassified historical scans.

**Billing still uses the published count/rates/extras.** A scan difference never recalculates invoices or payments. For example, 5 published meals can mean 3 booked meals plus 2 extras: only the 3 bookings have QR tokens.

Owners see their business. Staff need a ready session, current scanning grant and an active assignment; they see only those services. Office comparison uses existing internal admin/leadership/office-boy authority and MFA rules. Staff receive names/codes/booking references and operational counts, without phone/email, rates, invoice data, payments or files. Ready staff now land on Assigned services when M4 is enabled; password-change-only access stays restricted.

## How to use the local demo

### Restarting the review after closing the previous session

The review is a separate local test setup. Starting the normal frontend5173/backend4000 does **not** start review frontend5190/API4011. Both setups use the feature code, but the review replaces Supabase identity and database connections with fictional local fixtures. Its API/database disappear when that process stops.

From the repository root, keep this running in terminal1:

```sh
node backend/local/vendor-milestone.mjs
```

In terminal2, from the repository root:

```sh
cd frontend
npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5190 --strictPort
```

Once API4011 is ready, run this once in terminal3 from the repository root, against the empty restarted preview:

```sh
node backend/local/seedScanComparisonDemo.mjs
```

Then open http://127.0.0.1:5190/app/vendor/login. Use the demo accounts and2099 date below. If you restart only the preview API, its data is empty again and you must reseed it. The seed is not an idempotent script to rerun against an already populated preview.

Normal app commands are `npm start` in backend and `npm run dev` in frontend (frontend has no `start` script). Normal Vite5173 proxies `/api` to4000 and uses the configured Supabase environment. Review Vite5190 uses the dedicated configuration above and proxies to4011. `/app` is a review-only prefix; normal app vendor login is `/vendor/login`.

The vendor code is integrated into the normal App/server behind feature flags. Normal operation with real identities additionally needs the approved migrations, configuration and provider verification described below. The fictional demo credentials belong only to4011, not to real Supabase. Review startup does not apply production migrations or enable real features.


Frontend http://127.0.0.1:5190 and API4011 are disposable loopback previews. They load no production env/provider clients and use memory-only SQL, fictional identities and a local inbox. The demonstration validation clock is simulated for2099; audit timestamps record actual processing time.

1. Open http://127.0.0.1:5190/app/vendor/login.
2. Owner: choose Owner, email `staff-demo-owner@example.com`, password `StaffOwnerPassword123!`.
3. Staff: choose Staff, country +91, number `9900000101`, password `StaffDemoPassword123!`.
4. Open **Scan comparison**. Set From date and Through date to `2099-11-25`, then Apply filters / refresh.
5. Expect published 5, booked 3, extras 2, office 2, vendor 2, difference 0, matched 1, office-only 1, vendor-only 1. Click any group to inspect its records.
6. Office: use a separate browser context/window and open http://127.0.0.1:5190/vendor-local.html?next=%2Fvendor-office%2Fscan-comparison. Local admin: `admin@example.com` / `LocalAdmin123!`. Choose the same dates.
7. For fictional QR tokens, open http://127.0.0.1:5190/local-scan-fixtures with that local administrator. Token1 is initially confirmed on both sides; token2 office only; token3 vendor only.

These credentials are non-production, non-temporary demo credentials. A preview API restart deletes all synthetic data. On a clean empty preview, run `node backend/local/seedScanComparisonDemo.mjs` from the repository root. It seeds M3 prerequisites, then four confirmations (including owner and staff vendor confirmations) and revokes setup sessions. It never prints tokens or temporary passwords. No invoice/payment is created by this small demo; their invariants are exercised in backend regression tests.

## Report behavior and decisions to understand

| Decision | Simple meaning | Attention still needed |
|---|---|---|
| Keep previous work | Existing uncommitted changes and dependent milestones were preserved in this checkout. | Review the combined branch before integration. Nothing was committed or deployed. |
| Prepare0073 separately | New reporting policy and private read functions are an additive migration;0072 was not rewritten. | One extra migration needs review and authorised application before enabling M4. |
| Unready data is an error | A published service without an approved scan cutover/window or trusted roster does not become a misleading zero-count service. | Review/prepare that service, or narrow the date/service/shift filters to ready services. Broader reports may be blocked until this is done. |
| Match booking AND recorded meal choice | Office veg and vendor non-veg for the same booking are not called a match. They appear in their respective unmatched groups. | A changed choice may produce two evidence rows and revision notes. These are not two billable meals. |
| Restart changed pages | Totals cover the full filtered set, not just displayed services. If data changes while loading more, the affected list restarts instead of mixing incompatible pages. | A busy list can restart at page1. Refresh comparison totals to include later scans/corrections; this is an online read report, not a live push feed. |

Matching uses current active pointers, so repeated scans do not inflate counts. Reversal events remain in audit history but do not count as active confirmations. A later count revision does not erase a prior scan: its active evidence remains counted and clearly flagged if no longer in the current roster. This keeps the comparison consistent with M3 active office/vendor state rather than rewriting history.

Warnings count booking/choice evidence groups or historical events, as labelled. One record can trigger more than one warning, so warning numbers should not be added together as a meal total. Unclassified legacy scans are excluded from new office totals and explicitly counted in provenance warnings. Original0054 records remain preserved. Unknown historical side/shift is never inferred from today's role or preference.

Services and meal records are paginated. Published/office/vendor/matched/unmatched totals and warnings describe the complete filtered set. Detail records are matched, office_only or vendor_only. Recent scanner history remains the M3 latest100 active confirmations; M4 provides paged group inspection, not an unrestricted event-history/export feature.

## Validation

- **Full backend: 373 tests, 364 pass, 9 unchanged baseline failures.** The failures remain5 legacy onboarding mock cases,1 localhost redirect expectation,1 enrollment-status case and2 reminder-timing cases. No new failures.
- **Full browser suite: 22/22 pass.** The M4 actual-App journey covers owner/staff/office access, filters, group inspection, detail pagination, a disappearing cursor after reversal, explicit reversal notes,390px layout, assignment removal and revoked scanning permission clearing report data. Existing scanning, native-admission mocks, reset/deactivation, login, finance and navigation journeys pass.
- New SQL/service checks cover zero totals, complete service/detail pagination totals, shift/date/choice filters, different observed choices, unknown/foreign services, current assignment/grant checks, disabled/configuration gates, invalid cursors, direct authenticated-role denial, revision exclusions, unclassified legacy history and snapshot changes.
- Invoice regression compares an approved invoice and frozen versions before/after scans, reversals and report reads. Payment regression compares invoice/version/adjustment, payment/reversal/reference/state/clearance, preparation event and published revision tables before/after report and detail reads. No financial mutation occurred. Existing reconciliation tests continue checking later published revisions.
- Web build passes with existing Browserslist/bundle-size warnings. `git diff --check` passes. Desktop owner and390px staff screenshots inspected.
- Fresh read-only review found3 issues: a missing page size could exceed runtime limits, revoked staff scan permission could return an all-zero aggregate, and a removed cursor could stop pagination. Each had a failing regression before the fix. Defaults now use the tighter runtime/SQL cap; missing scan permission returns403; stale cursor/snapshot changes restart the first page while access failures clear private data.

The local harness alone allows300 owner-auth and100 staff-login attempts per15 minutes so a full test suite does not consume production budgets. Production defaults remain30 owner-auth and10 staff-login attempts per15 minutes. Password-change and mutation limits were not raised. Real operational limits still need review.

## Things still needing an eye before production

- [ ] Real Supabase staff phone/password creation without SMS, first password change, reset, old-session rejection, refresh, deactivation and direct SDK bypass checks. Local native-provider fixtures do not prove them.
- [ ] Separate-connection PostgreSQL scope/revocation consistency, publication and scan races, query/load behavior and M3 table-lock contention/deadlocks. PGlite uses one connection.
- [ ] Actual phone/camera/browser testing. Deterministic camera lifecycle/denial and manual-token checks are local evidence only.
- [ ] Actual applied migration history, backup, historical booking/actor/shift mapping and per-service cutover approval. Old untrusted revisions are not retroactively given invented rosters.
- [ ] Approve real reporting date/page limits, scan/reversal windows, late-night rules, retry/rate values, privacy and retention.
- [ ] Review combined changes and the9 baseline backend failures before deployment.
- [ ] Preserve the M3 active-office reporting source after cutover, even if scan/report writes or features are later disabled.
- [ ] Carry forward the M3 minor limitation: after a lost reversal success response, refresh first. A manual retry can show stale-version rather than acknowledge the earlier success. M4 does not mark this fixed.

No new unresolved M4 review finding is being silently treated as production verified. Counts do not grant staff finance, count acceptance/dispatch, unassigned services or legacy employee access.

## Prepared migration and flags — not applied remotely

`supabase/migrations/0073_vendor_scan_reporting.sql` depends on reviewed0070/0071/0072 and their prerequisites. It adds only a default-off report policy and scoped service-role read functions. Direct PUBLIC/anon/authenticated access is denied. It creates no scan, payment, authentication/session or worker infrastructure.

Activation needs all existing M3 runtime/SQL/native-provider prerequisites plus:

- `VENDOR_SCAN_COMPARISON_ENABLED=true` after approval; default is off.
- `VENDOR_SCAN_REPORT_MAX_DAYS`: explicitly approved integer1–62 inclusive days.
- `VENDOR_SCAN_REPORT_MAX_PAGE_SIZE`: explicitly approved integer1–200 rows.
- SQL `vendor_scan_report_policy.enabled=true`, with approved `max_days` and `max_page_size`. New policy defaults false with NULL operational limits.

Missing limits fail422; invalid filters fail400; missing/foreign access is rejected; disabled endpoints return404. Omitted page size uses the tighter SQL/runtime cap; explicit oversized requests fail instead of silently widening reads. Runtime date limits and SQL date limits both apply. The local-only fixture uses62 days/50 rows, not proposed production approval.

After separate permission, apply the reviewed forward migration with its actual prerequisites, verify native privileges/roles and set approved values consistently. This milestone applied none remotely. Turning M4 off leaves M3 office-report projection intact. Keep `VENDOR_MEAL_SCAN_SCHEMA_READY=true` after cutover as documented in M3. No cron or scheduler setup is needed for these request-based reads.

## API contract for web and future mobile

Both clients must use these same APIs/business rules. Use the existing authenticated native access token and M1 admission rules; no custom report-session token is introduced.

| Endpoint | Scope |
|---|---|
| GET `/api/vendor-platform/scan-reports` | Owner business or currently authorised staff assignments |
| GET `/api/vendor-platform/services/:id/scan-unmatched` | Same scope, one service |
| GET `/api/meal-checkin/scan-reports` | Authorised internal office role |
| GET `/api/meal-checkin/services/:id/scan-unmatched` | Office equivalent |

Summary query: required `from`, `to`; optional `service_id`, `shift=day|night`, `choice=veg|non_veg|egg`, `cursor`, `limit`. Detail query: required `side=matched|office_only|vendor_only`; optional `choice`, `cursor`, `limit`. Context/actor/vendor are derived by the server, never supplied as authority in the body/query.

Selected summary fields, using fictional data:

```json
{
  "data": {
    "filters": {"from":"2099-11-25","to":"2099-11-25"},
    "totals": {"published":5,"published_booked":3,"extras":2,"office":2,"vendor":2,"difference":0,"matched":1,"office_only":1,"vendor_only":1},
    "services": [{"id":"11111111-1111-4111-8111-111111111111","meal_date":"2099-11-25","shift":"day","revision_no":1,"totals":{"published":5,"published_booked":3,"extras":2,"office":2,"vendor":2,"difference":0,"matched":1,"office_only":1,"vendor_only":1}}],
    "page": {"limit":50,"service_count":1,"returned":1},
    "next_cursor": null,
    "snapshot_id":"00000000000000000000000000000000",
    "provenance_warnings":{"revision_excluded":0,"booking_unavailable":0,"reversal_events":0,"legacy_unclassified":0}
  }
}
```

Selected detail fields:

```json
{
  "data": {
    "side":"office_only",
    "total":1,
    "rows":[{"booking_id":"22222222-2222-4222-8222-222222222222","choice":"veg","name":"Fictional employee","employee_code":"DEMO-01","revision_excluded":false,"booking_unavailable":false}],
    "next_cursor":null,
    "snapshot_id":"00000000000000000000000000000000"
  }
}
```

Actual responses also include the permitted operational service summary and provenance warnings. Examples omit some fields for readability. Responses are no-store. Cursor is a server-returned service/booking identifier; reuse only with the same filters/group. `snapshot_id` is a deterministic read fingerprint, not a credential or stored session. On changed snapshots or the specific stale-cursor error, restart at the first page; never convert401/403/404 into successful zero totals. Fresh staff scope is required on every request, including pagination. Future mobile must clear stale/private data on identity, filter, service or permission change just as web does.

Web paths: `/vendor/scan-comparison` and `/vendor-office/scan-comparison`. The isolated actual-App adapter prefixes them with `/app`; deployed web does not. Main vendor navigation and the old internal office check-in page provide links. No export/download feature was added.

## Files and cleanup

New0073; scanReportRepository/Service; ScanComparisonView; report service/router/browser tests; local comparison seed and this Markdown report. Updated mealScanRouter/client, staff gateway/capabilities, runtime wiring, App/pages/navigation/StaffHome, the internal check-in comparison link, local SQL/demo harness and invoice/payment/navigation regressions. Existing package-lock edits and unrelated work were preserved; no M4 dependency changes, commits or deployments.

Disposable SQL databases and browser contexts close. The accumulated synthetic suite accounts/sessions are removed by resetting the preview API and reseeding the small demo above. Setup sessions are revoked; fictional scan/audit records intentionally remain in that demo. No production identities or records were created, reset, deleted or migrated. Local invitation inbox messages were never sent externally.

## What is next

**M5 — complete web verification and rollout preparation**, after M4 review. Prepare the full role-by-role manual checklist, exact migration/configuration inventory, issue log and proposed final workflow. Fix confirmed issues and obtain workflow approval. Real provider/production migration or test-data actions still need explicit authorisation and isolation; having only production does not turn these local passes into permission to change it. Mobile remains a separate later implementation after web approval.
