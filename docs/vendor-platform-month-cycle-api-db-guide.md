# Vendor platform: one monthly cycle, APIs and database guide

Reviewed: 8 December 2026. Example period: January 2027. **Documentation and proposed fictional data only; not a newly seeded preview or production verification.**

## 1. Read this first

The daily loop is: employee books → company reviews counts → count revision is published → vendor accepts → vendor prepares and dispatches → assigned staff checks in → office and vendor scan independently → company records service result. The monthly loop is: vendor verifies eligible service totals and submits an invoice → company reviews it → finance records payments → vendor sees its statement.

Onboarding and weekly setup are occasional tasks. Staff assignment can be reused or changed for the particular service. Invoices are not required every day. Staff attendance, employee meal scanning and vendor dispatch are three different actions.

There are three different levels of evidence:

- **Current local preview:** memory-backed simulated accounts, bookings and services. It demonstrates web workflows; it does not prove live Supabase authentication or production database behaviour.
- **Prepared implementation:** backend handlers, repositories and the original 17 migration files. These describe a 55-table vendor schema; applying them is not authorised by this guide.
- **Proposed redesign:** nine vendor tables. This is a design, not replacement migration SQL or a completed repository conversion. Existing employee tables remain outside those nine.

Do not apply the old 55-table migration bundle as though it implements the nine-table proposal. Reconcile the chosen schema and code first. Existing signup/Auth functions, grants, policies, views, Storage and legacy scanning are also affected; this is not exclusively new-table creation. No fresh production schema inspection was performed for this guide.

## 2. Who uses what

| Person | Main work | What they should not need to do |
|---|---|---|
| Employee | Book permitted next working day's meal, show meal QR, submit feedback | Use the vendor portal, assign staff, publish counts |
| Platform admin / authorised leadership | Onboard businesses, invite owners, configure weekly defaults, review/publish counts | Re-enter employee bookings |
| Vendor owner | Accept latest counts, prepare/dispatch, assign staff, scan if authorised, manage staff, verify invoice and statement | Have an employee/Invoice account or manually total each booking |
| Vendor staff | Open assigned service, fresh photo check-in during service hours, scan meals | Accept commercial counts, manage invoices/payments |
| Office operator | Independently scan employees, review office/vendor differences | Change billing by scanning |
| Facility operator | Record observed service result within granted scope | Manage vendor credentials or finance |
| Finance | Review invoices, record external payments and reconcile | Transfer money through the app; the app records payments only |

Role-specific V2 navigation reduces irrelevant options, but hiding a menu is not authorisation: the API and database must enforce the same permissions.

## 3. January example: clear assumptions

Use two fictional businesses: **Everyday Kitchen** supplies Monday/Tuesday/Thursday; **Non-veg Day Kitchen** supplies Wednesday/Friday. Each supplies Lunch and Dinner in this example, with independent weekday/shift records. Suppliers are selected by the admin, not hardcoded by menu or shift. Give each its own owner and staff. Use separate employee cohorts with morning and night preferences. A single employee currently has one booking per date; the existing booking endpoint does not independently book Lunch and Dinner for the same person on that date.

The example contract starts **Monday 4 January** and ends **Friday 29 January 2027**: four full working weeks, 20 dates, 40 dated services. January 1 is outside this fictional contract, not declared a holiday. Confirm the real office holiday calendar before using the example operationally.

Configure ten weekly rows: Monday–Friday × Lunch/Dinner. Those templates materialise separate dated services. A proposed “Both shifts” form can save two separate rows; it must not merge Lunch and Dinner into one service. Until an atomic batch endpoint exists, two saves can partially succeed: show which shift saved and retry only the failed one.

The accompanying CSV contains all 40 proposed service totals. The first week uses these values; repeat the pattern over January 11–15, 18–22 and 25–29 solely to make the demo easy to verify.

| Date | Lunch booked + extras | Lunch amount | Dinner booked + extras | Dinner amount |
|---|---:|---:|---:|---:|
| Mon 4 Jan | 80 + 5 = 85 | ₹8,500 | 35 + 3 = 38 | ₹3,420 |
| Tue 5 Jan | 80 + 7 = 87 | ₹8,920 | 35 + 4 = 39 | ₹3,620 |
| Wed 6 Jan | 85 + 8 = 93 | ₹10,290 | 35 + 4 = 39 | ₹3,990 |
| Thu 7 Jan | 80 + 7 = 87 | ₹8,870 | 38 + 4 = 42 | ₹3,870 |
| Fri 8 Jan | 85 + 8 = 93 | ₹10,440 | 40 + 4 = 44 | ₹4,530 |
| **One week** | **410 + 35 = 445** | **₹47,020** | **183 + 19 = 202** | **₹19,430** |
| **Four weeks** | **1,780 prepared** | **₹188,080** | **808 prepared** | **₹77,720** |

Rates: Lunch veg ₹100, egg ₹110, non-veg ₹130; Dinner veg ₹90, egg ₹100, non-veg ₹120. Extras are included in the prepare quantity and billed at the corresponding rate. Store money as integer paise, not floating-point rupees. Combined example month: **2,588 meals prepared; ₹265,800**. This is illustrative pricing, not a tax/accounting determination.

## 4. Walk through from the beginning

### A. Onboard a business and owner — once

Admin creates the business and requests its owner invitation. The owner follows the invitation, chooses a password and signs in through Vendor access. Existing employee/account conflicts must be resolved explicitly rather than silently changing roles. Each external user has one active vendor membership.

API: `POST /api/vendor-platform/admin/vendors`, invitation endpoint, then `POST /api/auth/vendor-platform/accept` and `/login`. Repositories call `vendor_create_business`, acceptance/activation RPCs and session admission checks. Supabase Auth stores password credentials; business tables do not store raw passwords.

Prepared storage: `vendors`, `vendor_memberships`, owner credential/session/event tables. Proposed storage: `vendors`, `vendor_memberships`, `vendor_operations` for session/security operations, `vendor_events` for audit. Existing `auth.users` and `profiles` remain dependencies.

An owner then creates staff by name and phone. Staff phone/password login, temporary credentials, first-password change, reset, deactivation and active-session denial have code/simulated coverage; native Supabase behaviour remains a live-verification gate. Never present demo credentials as production accounts.

### B. Set the recurring weekly arrangement — occasionally

Admin saves weekday, shift, business, effective dates, rates, extras and confirmed operational times. Save Monday Lunch and Monday Dinner separately, then the other weekdays. Ending or archiving a default should retain history rather than delete old published services.

API: `GET/PUT /api/vendor-platform/admin/weekly-schedule` and lifecycle endpoint. RPCs: `vendor_weekly_list`, `vendor_weekly_save`, `vendor_weekly_lifecycle`.

Prepared: `vendor_weekly_services`, lifecycle requests and events. Proposed: `vendor_services(kind=schedule)`, `vendor_operations` for idempotent commands, `vendor_events`. A dated service is another row with `kind=service`, not a second employee booking.

Changing a template does not silently rewrite an existing published service or approved invoice. A draft refresh must be explicit and publication creates a new revision.

### C. Employees book — each permitted day

The employee booking screen asks the backend for options and booking eligibility, then posts `{date, choice, onion_slices?}`. The backend applies the employee preference, weekday menu, active dates, holiday/block rules, booking window and any prior-review gate. Skip is not a prepared meal.

API: `GET /api/meals/options?date=...`, `/booking-prompt`, `/my-bookings`, `/settings`; `POST /api/meals/book`.

**Same existing booking source:** `meal_bookings`, joined to `profiles` and `employee_cafeteria_preferences`. Token accounting also uses existing token tables/RPCs. The vendor feature does not introduce a separate editable booking table. Booking confirmation email is an existing side effect; do not exercise it against real accounts for a demo.

Current rules are not arbitrary bulk monthly booking: morning normally opens 09:00 and closes 20:00 IST for the next working day; Monday has a weekend allowance. Night opens 18:00 until midnight for the eligible next working day. Backend code is authoritative; some old comments/settings do not describe all enforced gates. Morning maps to vendor `day`/Lunch; night maps to `night`/Dinner.

Menu currently permits veg on weekdays, egg Tuesday/Thursday, non-veg Wednesday/Friday. Jan 4 Lunch therefore has 80 veg bookings and five veg extras. Dinner uses its own cohort, 35 veg bookings plus three extras.

### D. Company reviews and publishes a count — each service

Loading a service materialises/reads its draft and calculates a preview. **Load service does not itself publish or email it.** The company checks supplier, booked counts, extras, rates and deadlines, then publishes. The final snapshot records what was actually sent to the vendor.

API: materialize → preview → `POST /admin/services/:id/send-count`, with current expected version/counts, reason and an idempotency key. RPCs: `vendor_materialize_service`, `vendor_service_preview`, `vendor_service_publish`.

Prepared: dated `vendor_services`, immutable `vendor_service_revisions`, booking manifest headers/rows, events and outbox. Proposed: `vendor_services(kind=service)`, `vendor_service_revisions` containing validated immutable count/rate/roster snapshots, `vendor_events`, `vendor_operations`.

For Jan 4 Lunch, revision 1 says booked 80, extras 5, prepare 85, rate ₹100, amount ₹8,500. It is the billing reference even if office scanning later shows 78 or vendor scanning shows 79. Extras have no individual employee booking QR.

The prepared implementation locks booking/preference/profile sources while capturing the manifest. This protects count/roster consistency but needs concurrency/performance verification; do not simply remove those locks to optimise it.

### E. Manual buffer followed by automatic publication

Intended flow: configured publication/review start → admin may publish manually → cutoff automatically releases a valid unissued count. A protected scheduler must call `POST /api/cron/vendor-count-release` with meal date and shift. SQL installation does not create that HTTP scheduler.

Prepared DB policy defaults: disabled; review buffer 3,600 seconds; late grace 900 seconds. Example Lunch: review starts previous day 20:30, automatic cutoff 21:30, late grace ends 21:45, response deadline 22:30. Example Dinner: 00:15 review, 01:15 cutoff, grace through 01:30, response deadline 09:00. These are candidates, not approved operational times. The response deadline must be later than the grace window.

Missing configuration, invalid timing, missing eligible owner or missed release window must become an attention item, not an invented count. Server and DB recheck expected state and use idempotency/locking. Manual and automatic callers must not create duplicate revisions.

**Code consistency finding to resolve before production:** in migration 0077 the accepted-revision prohibition is inside the enabled-release-policy branch. The manual legacy path with the policy disabled does not appear to apply the same blanket guard. Confirm and enforce the intended “no ordinary count replacement after acceptance” rule in both modes. This review did not change that code.

### F. Send the final count emails

Publishing persists the revision first. Email work uses that revision: internal recipients come from existing Meal bookings report TO/CC settings; the assigned active owner gets a separate vendor email limited to its service. A revised publication is labelled with its new revision. Staff need not receive commercial email.

API/worker: `POST /api/cron/vendor-meal-count`, `/vendor-email-retry`; admin status/retry endpoints. RPCs `vendor_count_email_prepare/due/claim/begin/finish/status/retry_review`. Prepared jobs/outbox become `vendor_operations(kind=email_job)`; audit becomes `vendor_events`. Existing `mail_recipients` and email provider remain shared infrastructure.

A failed email does not erase the count. Attempts are bounded, with temporary failures retried and ambiguous provider outcomes held for review. Prepared policy caps attempts at three, including reviewed retries; sent means accepted by the provider, not guaranteed inbox delivery. Duplicate revision/audience jobs are prevented and obsolete revisions skipped.

Existing internal count-report endpoints independently calculate bookings. Do not change their schedules or assume they automatically send the new vendor snapshot. Decide whether the old internal email remains alongside, or is replaced by, the final internal revision email; otherwise staff may receive confusing duplicate reports. Telegram/Teams meal-count integration is excluded here.

### G. Vendor accepts the latest revision

Owner opens the service, checks counts and accepts or declines with the required context. Respond sends revision ID plus expected service version. If admin changed the count while the owner was reading, reject the stale action and require refresh. Do not silently accept a newer unseen count.

API: `GET /services/:id`, `POST /services/:id/respond`; RPC `vendor_service_respond`. State remains on the service/revision; audit is separate. Vendor staff cannot perform the owner's acceptance action.

### H. Assign staff, prepare and dispatch

Owner assigns active staff directly from the service and marks preparing/dispatched. Dispatch can currently occur without staff assignment; owner scanning remains available. Staff can be changed after dispatch for operational substitution, with audit and immediate permission re-evaluation. This is a retained flexibility, not a requirement to assign everybody before dispatch.

API: service staff-assignment read, staff/service assignment command, fulfilment endpoint. Prepared assignment tables become `vendor_service_activity(kind=assignment)`; fulfilment state and events map to services/revisions and `vendor_events`. Staff must have both the relevant permission and assignment; being employed by the vendor alone is insufficient.

### I. Staff photo attendance — once for that service

Assigned staff opens the service during its food-service window and captures a fresh camera photo. Camera unavailable means check-in cannot be completed; there is no gallery-upload substitute. Check-in is attendance, not employee consumption. It does not increase meal quantities.

API: `GET/POST /services/:id/staff-checkin`, owner list and protected photo endpoint. Reserve → private upload → finalize; failed uploads must not create successful attendance.

Prepared check-in/upload/policy/event tables become activity attendance rows, operation upload/policy rows and audit events. Image bytes remain in private Storage `vendor-staff-checkins`, not a database text/photo column. Only the authorised owner may retrieve its staff photos within access/retention rules; no public image URL.

Retention is a configurable launch gate. Cleanup worker code exists but is not currently wired to an executing server route/schedule: do not claim photos will automatically be physically deleted without that operational integration. Camera UI plus image validation is not proof of liveness or location.

### J. Office and vendor independently scan employee meals

Employee shows the same meal QR. Office records an office-side scan. Owner or authorised, assigned, checked-in staff records a vendor-side scan. Each side can record a booking once; scanning it twice on the same side does not increment the count.

API: office `/api/meal-checkin/services/:id/office-scan`; vendor `/api/vendor-platform/services/:id/vendor-scan`; reports show matched, office-only and vendor-only bookings. Reversal requires its own permission/reason and leaves an audit trail. Owner and staff share one vendor-side result, not independent extra servings.

Prepared scan state/imports become `vendor_service_activity(kind=scan|legacy_import)`, while request/policy records become operations and reversals remain auditable events. `meal_bookings` remains the source. Old `meal_checkins` remains legacy history; reviewed combined views and cutover adapters matter. Do not arbitrarily choose an old route after cutover or roll back only the backend while retaining incompatible SQL.

Example: 78 office scans, 79 vendor scans, 77 matched → one office-only and two vendor-only. That is a reconciliation view, not a reason to reduce the ₹8,500 published bill automatically.

### K. Confirm service outcome and review feedback

Company records the observed whole-service delivery result with a reason. There is no replacement “delivered quantity” for calculating the vendor bill. Failure or later disputed changes may require finance attention.

Employees submit existing meal feedback; owner sees only feedback attributable to its supplied service, with average/count clearly separate from each individual score. Paginate comments rather than displaying hundreds of large cards.

**Current limitation:** owner ratings are preview-only; the production server does not register the local ratings handler/repository. Existing `meal_reviews` supports a 1–5 Lunch review flow (veg/non-veg), not full Dinner/egg reviews. A separate older `POST /api/meals/:date/rate` writes 1–10 `rating/feedback` to `meal_bookings`. Do not mix those values into a 1–5 average. Choose and document the canonical review source before live vendor reporting.

The proposed ratings attribution adds a nullable revision reference/provenance to existing reviews, pinned to the actual service revision rather than today's weekly default. Ambiguous historical data stays unassigned; never infer historical supplier solely from a current template. This existing-table extension is outside the nine vendor tables and is not implemented by this guide.

### L. Month-end invoice — vendor verifies and submits

After Jan 29 the owner chooses January and eligible services, checks the system-calculated lines and total against its invoice, uploads its invoice document, enters its number/date/declared total and submits. **Current implementation does not automatically issue the vendor's official numbered invoice.** That earlier simplification remains a separate product decision.

API: invoice candidates → file upload → invoice submission → invoice detail. Prepared invoices/versions/adjustments become `vendor_financial_documents`; file operations remain operations plus private Storage `vendor-platform-invoices`; service claim links map to dated services. The 62-service submission limit accommodates this 40-service example, subject to eligibility.

Everyday Kitchen's January total: ₹148,800; Non-veg Day Kitchen's: ₹117,000. They are separate supplier invoices. Multiple invoices for a month are possible for distinct eligible service claims; do not assume a database rule of exactly one invoice per vendor/month. Duplicate service claims must be prevented.

Company reviews and approves or returns with a reason. Approval locks the financial snapshot. Later service changes must not rewrite approved/paid invoice history. A correction is a separately audited adjustment; for example a ₹500 credit changes Everyday Kitchen's payable total to ₹148,300. Keep this exception out of the unadjusted example totals.

### M. Payments and statements — may happen next month

Finance records actual externally made payments with method, date and reference; it does not initiate a bank transfer. Example on Feb 2: Everyday Kitchen paid ₹100,000 → balance ₹48,800; Non-veg Day Kitchen paid ₹50,000 → balance ₹67,000. Combined unpaid balance ₹115,800. Statements for January include those later payments against January's invoices.

Prepared payment records/reversals/reference claims become `vendor_payments`; reconciliation/adjustment state uses financial documents/operations as designed; audit is events. A payment reversal corrects the ledger; it is not an automatic bank refund. Stale balances, duplicate references and unreconciled changes must block inappropriate payment records.

Then February repeats the daily/monthly cycle. Do not recreate the business or staff every month. Existing defaults continue according to their effective dates; this example's Jan 29 end intentionally requires a continuation decision.

## 5. Where do defaults come from?

| Value | Current source | Meaning / next decision |
|---|---|---|
| Lunch/Dinner suggested weekly times | Frontend `candidateTiming()` in V1/V2 weekly forms | Candidates only, require confirmation; not a backend central default |
| Lunch times | FE: previous day 20:30 publication, 22:30 response; meal date 13:00–14:00 | Confirm stakeholder policy |
| Dinner times | FE: meal date 00:15 publication, 09:00 response; 23:00–24:00 service | Late service hour must be confirmed, not silently assumed |
| Saved weekly timing | Backend validates submitted timing and stores it | Source for dated service construction; DB validates ordering |
| Dated service / published revision | Stored service timestamps and immutable revision snapshot | Later FE/template changes must not rewrite it |
| Automatic release buffer / grace | Prepared database policy: 3600 / 900 seconds, disabled initially | Explicit configuration/enablement required |
| Employee booking window | Existing backend eligibility logic | Not simply the weekly vendor form or displayed fallback setting |
| Booking active range | Existing `meal_settings`; fallback ends 31 Dec 2026 | Live range unverified; January must be checked before real testing |
| Photo retention | Explicit check-in policy/configuration | Confirm retention and run cleanup integration |
| Scheduler execution | External protected endpoint caller | No SQL-installed HTTP cron; verify real deployed schedules separately |

A sensible future improvement is one backend-owned defaults document consumed by the form, with explicit version/source and saved copies per schedule. That is a proposal, not an existing API. “Both shifts” should prefill each shift's distinct defaults, not copy Lunch times into Dinner.

## 6. Proposed nine tables: what goes where

| Proposed vendor table | Purpose | Original vendor tables consolidated |
|---|---|---:|
| `vendors` | Business identity/status | 1 |
| `vendor_memberships` | Business-linked owner/staff identity, permissions/security state | 4 |
| `vendor_services` | Typed weekly schedule and dated service, claims/cutover links | 4 |
| `vendor_service_revisions` | Immutable published counts, rates and booking roster | 3 |
| `vendor_service_activity` | Typed staff assignment, attendance, scans/imports | 4 |
| `vendor_financial_documents` | Typed invoice roots, versions, adjustments | 4 |
| `vendor_payments` | Payment/reversal records and references | 3 |
| `vendor_events` | Append-only audit, actor/reason/history | 11 |
| `vendor_operations` | Typed policy/session/request/upload/email/release operations | 21 |
| **Total** | **Proposed, not yet migrated/refactored** | **55 → 9** |

Existing Auth, profiles, preferences, bookings, meal settings/reviews, legacy check-ins, mail recipients and token tables stay outside this count. Views, RPCs, triggers, indexes and Storage do not disappear because there are fewer tables.

Typed rows need required-field constraints, tenant-safe references and kind-specific indexes. Historical child records must reference the captured supplier/revision, not silently follow a service's later reassignment. Immutable snapshots are intentional history, not redundant mutable copies to delete.

See the existing [55-to-9 mapping](superpowers/specs/2026-12-07-vendor-schema-table-mapping.csv) and [consolidation design](superpowers/specs/2026-12-07-vendor-schema-consolidation-design.md) for proposed fields/types and constraints. They are design inputs, not production schema proof.

## 7. API and DB execution model

Browser → authenticated Express route → validation/permission checks → repository → Supabase RPC/transaction → tables. Private files go through protected upload/read handlers and Storage. Native Auth account/password calls and SQL operations are separate systems, so pending-operation recovery matters; neither mocked tests nor a successful SQL migration proves the native reset/session contract.

API routes use prefixes `/api/vendor-platform`, `/api/auth/vendor-platform`, `/api/meal-checkin` and `/api/cron`. The accompanying API CSV lists the principal workflow operations and RPC families. Route placeholders such as `:id` are identifiers, not literal URLs. Mutations generally need current versions/idempotency keys; never call cron/security routes directly from an untrusted browser.

### Representative request data (illustrative, not commands to run on production)

| Action | Data the client must supply | Result to check |
|---|---|---|
| Book | `date: 2027-01-04`, permitted `choice: veg` | One eligible employee booking; token result; no duplicate booking |
| Materialise | Meal date and API shift `day` or `night` | Dated draft referencing the chosen effective weekly schedule |
| Publish | Current expected version, expected preview counts, reason; idempotency header | New immutable revision and updated service version, not email delivery confirmation |
| Accept | Current `revision_id`, `expected_version`, decision | That exact latest revision accepted; stale action rejected |
| Fulfil | Revision/version, status `preparing` or `dispatched` | Valid transition and audit record |
| Assign staff | Staff/service identifiers and current assignment/permission state required by command | Assignment scoped to this vendor/service |
| Photo check-in | Multipart newly captured photo and idempotency key | Finalized attendance only after private upload succeeds |
| Scan | Service and QR token from the employee; idempotency key | One active scan for that side/booking; duplicate does not increase count |
| Reverse scan | Scan ID, expected state version and reason | Audited reversal; invoice stays unchanged |
| Invoice | `invoice_number`, `invoice_date`, `billing_month: 2027-01`, declared total in paise, uploaded file ID, service IDs and expected version | Calculated eligible total matches submitted claim; immutable submission version |
| Payment | Actual external payment date/method/reference, amount in paise, current expected balance/version | Recorded ledger payment; no bank transfer |
| Release worker | `{"meal_date":"2027-01-04","shift":"day"}` plus dedicated server secret in Bearer header | Released, already handled, not due or attention status; no secret in frontend |

This table explains responsibilities rather than replacing the exact validation schemas in backend services. Different commands use different version fields; do not construct a generic mutation payload for every endpoint.

## 8. What must change before a complete January preview?

1. Choose/reconcile nine-table design versus prepared 55-table implementation before database rollout; do not mix schema packages.
2. Add coherent loopback-only simulated date/time for employee bookings, release, attendance, scanning and invoice eligibility. January dates cannot pass today's next-day booking gate simply by changing fixtures.
3. Add an employee booking preview adapter using the real eligibility rules. Current preview seeds bookings and does not mount the real booking API end to end.
4. Seed the proposed two-business, two-shift, four-week data and distinguish completed, current and upcoming services without making incompatible dates/statuses.
5. Confirm January active range/holiday calendar, real Lunch/Dinner times, release buffer, recipients and scheduler responsibilities. Do not send real email while demonstrating.
6. Resolve the accepted-revision guard difference between automatic-policy modes.
7. Complete live ratings attribution/canonical scale; Dinner feedback is an additional gap, not a feature demonstrated by fake Lunch reviews.
8. Wire and verify attendance photo cleanup/retention operationally.
9. Verify native Supabase owner/staff auth, reset/revocation, RLS/Storage and concurrent publication/scanning in a safe approved environment. No such live check occurred here.
10. Then build the combined Lunch/Dinner setup form and UI refinements, with partial-save handling and consistent default provenance.

## 9. Optimisation priorities

- Preserve existing employee bookings as the single editable source; publish immutable snapshots only when needed.
- Keep frontend/API contracts stable while replacing repository internals for the chosen schema.
- Centralise timing/default provenance before adding more client-side copies.
- Preserve transaction consistency, tenant checks, idempotency and audit before reducing physical table count.
- Measure indexed service/date/tenant queries and bounded snapshot size on representative disposable data. Nine tables alone does not guarantee faster or simpler code.
- Keep hot operational rows indexed by kind/status/due time; use purpose-specific retention instead of deleting all operations indiscriminately.
- Explicitly test booking/token rollback and email failure boundaries: they are not one atomic database/email operation.

## 10. Review order

First review the simple daily loop and example money. Next confirm timing, employee shift limitations and invoice ownership. Then review the proposed table mapping with the developer. Only after that approve the new preview dataset/UI and schema conversion. This guide changes no application behaviour, SQL, production records or notifications.

## Implemented local review update

The [January preview review guide](vendor-platform-january-preview-review.md) supersedes the proposed preview setup in section 8: the isolated January dataset, walkthrough and V2 Both-shift/default timing controls now exist. The employee bookings remain seeded; live Auth/ratings and schema consolidation remain pending. The example partial payment in the running preview is Everyday Kitchen only; the second supplier remains submitted for hands-on finance review.
