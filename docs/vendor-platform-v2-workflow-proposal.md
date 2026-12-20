# Vendor workflow simplification — parallel-route proposal

Date: 8 December 2026

Status: user approved local implementation on 8 December 2026, then requested completion of the remaining v2 workflows before review. Local implementation is now documented in [the complete review guide](vendor-platform-v2-complete-review.md). Stakeholder and production approval remain pending. No migration or Git commit was performed.

## Preserve the current experience

Keep current routes as the baseline. Reserve `/v2/...` for revised screens. Do not redirect existing entry points to v2 during comparison. In the isolated local preview, `/app` is the application base, so a proposed application route `/v2/vendor/services` appears as `/app/v2/vendor/services`.

Before writing v2 product code, create a dated local snapshot outside the served application, with a file manifest/checksums covering the current relevant frontend, backend, local configuration and dependency manifests. Include untracked feature files; do not copy environment secrets, node_modules or private uploads. No Git commit is required. Record exactly what was captured and verify restoration to a disposable directory. This snapshot has not been created by this documentation task.

Use separate v2 page/layout/style/navigation files. Reuse existing API clients and rules where compatible. Do not modify baseline components simply to improve v2. Shared component changes require an explicit impact review and baseline verification. A v2-aware link helper must preserve the version prefix through service links, staff access return links, finance links and back navigation; current helpers contain hard-coded baseline paths.

Both experiences share authentication and backend data. Submitting, scanning, reversing or paying in either changes shared records; routes are not a data rollback. Use the simulated local API for comparison. Never duplicate a notification or scheduled worker for v2. No migration or backend contract change is assumed for this UI proposal.

## What already helps

- Navigation is role-specific, and the overview already exposes next actions.
- Overview links carry dates/months to several destination pages.
- Owners already assign staff inside a service and can scan themselves.
- Staff photo attendance is already integrated into the scanner.
- Daily meals already brings count, response, preparation, delivery and email status together.
- Ratings already have filtered summaries, compact reviews and pagination.

The redesign should strengthen these connections, not rebuild them as unrelated features.

## Proposed role journeys

| Person | Current friction | Proposed daily journey | Occasional work |
| --- | --- | --- | --- |
| Owner | Overview, service list and scanner are separate; a service has many equally prominent sections. | Today/Upcoming services → open service → review latest count → accept → assign staff if needed → preparing → dispatched. Show the next permitted action first; keep scan and attendance links in this service. | Staff accounts, invoice submission, statement and feedback history. |
| Vendor staff | Overview, Assigned services and Scan meals overlap; multiple access conditions can be hard to interpret. | Today's assigned service → check in and scan → take fresh photo when permitted → scanner. Show the exact blocking condition and next step; do not repeat attendance per meal. | Password changes, history and authorised own-scan corrections. |
| Office staff | Old Vendor check-in and new Office scanning can look like competing tools. | One obvious office meal-scanning entry → today's service → scanner → comparison when needed. Preserve selected service and separate office totals. | Delivery confirmation where authorised, historical differences and corrections. |
| Admin/leadership | Daily work and occasional setup compete; terminology exposes implementation concepts. | Daily meals → services needing attention → review/publish or resolve the relevant exception. A selected service carries date, meal, vendor and revision throughout. | Businesses, invitations, weekly defaults, financial review where authorised. |
| Facility | Published services can require searching for those needing confirmation. | Services awaiting delivery confirmation → confirm result with required reason. | Review/correct earlier results within permissions. |
| Finance | Detailed invoice, reconciliation, adjustments and payments can compete on one screen. | Submitted invoices → review amount/differences/holds → approve or return → record external payment against the selected invoice. | Adjustments, reversals and monthly balances. |
| Employee | Vendor redesign should not add employee decisions. | Existing booking and rating journeys remain unchanged. | Existing booking/history functions. |

## Proposed navigation and routes

These are proposed application paths, not routes created by this task. V2 remains behind the same role/session gates and feature capabilities as the baseline.

| Audience | Proposed entry | Supporting destinations |
| --- | --- | --- |
| Owner | `/v2/vendor` — today's work | `/v2/vendor/services`, service detail/scanner, staff, meal ratings, invoices and statement |
| Staff | `/v2/vendor/staff-home` — today's assignments | Assigned service scanner; account/password actions |
| Company operations | `/v2/vendors` — role-specific work | `/v2/vendor-operations`, `/v2/vendor-weekly`, businesses and delivery confirmations |
| Office | `/v2/vendor-office/scan` | Selected service scanner and scan comparison |
| Finance | `/v2/vendor-finance` | Invoice detail, `/v2/vendor-payments` and balances |

Keep the existing login/session mechanism initially. Do not offer a version selector to production users. A clearly labelled local comparison link may open the other experience, preserving only valid authorised context. Sign-out still clears sensitive state across both experiences.

## Weekly setup simplification

Use four sections: When (weekday, meal and effective dates), Supplier, Pricing/extras, Release/service times. Follow with a plain-language summary before save. Separate current, upcoming and historical defaults, retaining existing end/cancel rules. Do not invent new pricing or timing defaults. Disclose any inherited values and let users review them.

## Shared interaction rules

- Today first, with Tomorrow and history controls where useful. Preserve explicit history dates.
- Keep service identity visible: date, Lunch/Dinner, vendor and published revision.
- Prioritise one next action without hiding legitimate alternative actions or correction paths.
- Explain disabled actions with the actual prerequisite: permission, assignment, publication, acceptance, time window or attendance.
- Distinguish no work from missing access, disabled features, incomplete configuration and loading failures.
- Retain selected service/date/month when navigating back; reject stale or unauthorised context.
- Use consistent Snackify spacing, buttons and status vocabulary. Compact summaries; detailed history expands on demand.
- On phones, prioritise the task and camera controls over large headings and descriptive cards. Avoid nested scrolling for routine lists.
- Publication and email delivery remain separate statuses. Reconcile obsolete overview text about automation with actual enabled/configured capabilities, without enabling automation.

## Safeguards retained

Latest-revision acceptance, preparing/dispatched states, optional serving-staff assignment for owner dispatch, audited assignment changes after dispatch, owner direct scanning, staff assignment/permission checks, fresh-camera attendance within the service window, independent office/vendor confirmations, same-side duplicate prevention, reasoned reversals and server enforcement remain unchanged.

Billing uses published preparation quantities/rates/extras, not scan counts. Approved/paid financial history remains locked; adjustments and payment reversals retain audit. Role visibility is not a substitute for backend authorisation.

The old office scanner uses meal_checkins before cutover; the new scanner uses service-based records. The compatibility adapter and active-reading projection require the reviewed schema/configuration and verification. Do not treat changing a menu link as completing scan migration. The nine-table redesign remains a separate proposal; do not apply the older SQL package through this UI work.

## Invoice decision held for the finance design

One invoice per claim is the intended experience. The user is still considering vendor-issued upload versus app-generated official invoice. Do not implement auto-numbering, PDF generation, optional attachment conversion or a new tax model in the workflow simplification.

For now, preserve the existing vendor-submitted invoice and finance review/payment contracts. Later compare two approaches: vendor uploads its official invoice with the app calculating a reconciliation summary, or the app issues the official invoice on the vendor's behalf. Confirm supplier details, numbering ownership, tax handling and correction rules before selecting the latter. Do not issue duplicate invoices for the same services.

## Suggested build order after design approval

1. Local snapshot, v2 shell, route-aware context links and permission gates.
2. Staff daily assignment/check-in/scanning journey.
3. Owner service journey and serving-staff management.
4. Office scanner entry, delivery confirmation and comparison navigation.
5. Admin Daily meals and simplified Weekly setup.
6. Finance navigation/context improvements, followed by a separately approved invoice design.

Each slice should include a baseline-versus-v2 walkthrough, phone/desktop review, meaningful permission/stale-state checks and a Markdown report. Keep changes small enough to compare and revert independently.

## Acceptance review

Use fictional local accounts for every role. Check both existing and v2 entry routes, deep links, reload/back behaviour, retained context, session expiry and forbidden roles. Staff must understand why scanning is blocked and reach the scanner without reselecting a known service. Owner must accept only the current revision and complete preparation/dispatch without visiting account administration. Office/vendor counts remain separate. Finance must retain invoice context and see the same underlying balance in both versions.

These are future acceptance checks, not test results. Native Supabase, database migrations, scheduler/provider setup, camera-device verification and production rollout are not established by this review. No live account, notification or production data changes are authorised here.
