# Vendor milestone 5 — operations delivery confirmation

2026-11-23. Local implementation only. No production data/settings/accounts, migration application, real messages or mobile edits.

## Delivered behavior

Internal operations (`office_boy`, `facility_manager`) and admin/leadership can record whole-service **delivered** or **not delivered** for a published vendor service. A 3–500 character reason is required for either result. Each immutable event records actor, role, server timestamp, event sequence and the observed count revision. Owners and admins see the same read-only history. Owner dispatch/acceptance is not required for operations to record its own observation, and dispatch never automatically confirms delivery.

Operations can record the initial result. Admin/leadership can append an opposite-result correction with a reason. Corrections never edit/delete earlier evidence. Matching keyed retries replay exactly once even after count republication; new stale commands, altered key reuse and same-result duplicate commands fail. A later count revision preserves the whole-service delivery result and evidence revision. Pending whole-service delivery notification records remain relevant when a count is superseded.

`not_delivered` exposes an earnings hold marker. A subsequent audited delivered correction removes that provisional marker. This milestone does not create invoices/payments or mutate approved/paid financial snapshots; future finance must retain its own locked evidence/adjustment workflow. Delivered alone does not establish payment eligibility.

## Permissions and data

- Internal operations require AAL2; leadership keeps its existing internal exception. Finance, ordinary employees, owners and external vendor staff cannot use delivery commands.
- The command locks the service, current active internal profile and matching native `auth.sessions` row inside its transaction. A revoked/deactivated actor cannot commit a request queued until after revocation/deactivation. Native platform identities are denied even if an internal profile role were accidentally set.
- SQL functions/table access are service-only, RLS denies direct clients, and history has an immutable update/delete trigger.
- The operations API explicitly projects service identifiers/date/shift/vendor, version, revision identity/status and delivery history. It excludes prices, rates, line amounts and historical financial/count documents in both reads and command responses. Owner/admin service detail continues its existing authorized view.
- Service locking/version guards serialize conflicting confirmation, correction and count publication. Audit, version, request replay and notification outbox writes commit atomically.

## Web navigation and local review

Actual app: `/vendor-deliveries`, linked in internal operations/admin/leadership navigation, guarded by existing employee authentication/MFA. Owner service details show delivery history without write controls.

Local review link: http://127.0.0.1:5190/vendor-local.html?next=%2Fvendor-deliveries

Fictional administrator: `admin@example.com` / `LocalAdmin123!`. The local review navigation also has **Delivery confirmation**. The actual App route can be tested through the `/app` harness; its automated session is a simulated employee identity, not live employee MFA.

Create/invite a fictional owner and publish a future service using the existing review hub, then open Delivery confirmation, select its date range/service, choose a result, enter a reason and record it. The admin can append a correction. Sign in as the owner → View services and counts → select that service to inspect read-only delivery history. Test fixtures already created in the current preview may be inspected, but memory data disappears on API restart.

Local API: `node backend/local/vendor-milestone.mjs` at repository root. Web: `npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5190 --strictPort` from frontend. Both bind loopback; identities/mail are simulated, SQL uses disposable PGlite, real env files are ignored. Local preview servers remain available for review.

## Unapplied migration / launch gates

Prepared `supabase/migrations/0065_vendor_operations_delivery.sql` adds immutable delivery events, summary history and a transaction-checked delivery RPC; updates service documents and preserves whole-service delivery outbox events during count republication. It requires reviewed/applied 0061,0062,0064 first. There is no deployable 0063; the recovery experiment outside migrations must not be applied.

`VENDOR_SERVICE_DELIVERY_ENABLED` defaults off. Its API capability hides write controls while disabled; historical delivery remains readable. A future explicitly approved rollout must deploy compatible API/UI with flags off, review/back up the target DB, apply approved dependent migrations in order, verify native schema/session behavior, then enable the required platform/allocation/delivery flags. Nothing was applied here.

Still configurable launch gates: confirmation timing window/cutoffs, evidence/photo requirements, exception/correction authorization procedure, correction escalation recipients, and email/internal Telegram destinations. No automatic time rule, photo collection or notification worker was invented. Teams remains optional and disabled pending destination confirmation. Native Supabase refresh/logout/revocation semantics and schema grants remain unverified live. Owner recovery remains blocked/disabled; staff accounts/authentication remain v2.

## Validation / files / cleanup

Five delivery service/PGlite tests cover confirmation and correction, active role/AAL/session checks, immutable history, retries/conflicts/concurrency, evidence/history after republication, pending delivery outbox preservation, unpublished draft exclusion, money-free projections, disabled capability and direct-client denial. Eleven browser journeys cover the real operations route guard, refresh/correction regression, full admin confirmation/correction/reload, owner read-only history, narrow layout and prior vendor milestones. See final verification results below.

Changed: prepared 0065; backend allocation service/repository/router and server flag; local SQL/identity harness wiring; new DeliveryViews.jsx and shared owner/admin summaries; client, Pages/App/Layout and local review navigation; new vendorDelivery.test.js/delivery.spec.js and extended allocation browser journey; design/plan/checklist/report docs. No dependencies installed and existing lockfile changes preserved. No commits/deployments. Disposable test databases close after tests; generated screenshots remain ignored review artifacts. Only loopback preview servers remain running.


Final verification: 5 delivery tests pass; 11 browser journeys pass; web production build passes (existing bundle/Browserslist warnings). Full backend: 284 total / 275 pass / 9 unchanged baseline failures, same names as milestone 1. Fresh review findings on stale correction state and exact retry ordering were fixed and re-reviewed; additional regression protects delivery outbox records on republication. `git diff --check` passes. No live authentication claims are made.
