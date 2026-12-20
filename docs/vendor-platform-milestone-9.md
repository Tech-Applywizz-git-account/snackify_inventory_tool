# Milestone 9 — Vendor payment records and owner statements

Implemented locally on 2026-11-24. This milestone records external payments already made; it does not transfer money, connect a bank, issue a refund, or generate a statutory tax document. Mobile integration and vendor staff accounts remain deferred.

## Delivered behavior

Finance can record a partial or full INR payment against one approved invoice. Each record requires an actual payment date, method, reference and positive amount; note and private PDF/JPEG/PNG proof are optional. Future payment plans are not accepted. The server calculates outstanding from the locked approved invoice, approved adjustments and unreversed payments. An amount above outstanding is rejected.

A method/reference pair, ignoring reference case and surrounding spaces, can have only one active record across all invoices. For cash or other methods without an external reference, enter a unique internal receipt reference. A bank payment covering multiple invoices is outside v1; do not fabricate multiple records with the same reference. Reversing a mistaken record releases that reference for an explicit corrected entry.

Payments, full-record reversals and reconciliation clearances are immutable. A reversal requires a reason and preserves the original record/proof; it corrects the ledger only and does not refund money. There is no partial reversal or refund/vendor-credit balance. Approved credits cannot reduce the adjusted invoice amount below net payments already recorded. Reverse an incorrect payment first, then record the reviewed correction.

Delivery pending/failure and later count/response changes hold new payment recording. A later count revision does not rewrite the approved invoice. Finance must review the original and current quantities/rates/totals, owner response and delivery evidence, record any required approved adjustment through Invoice review, and explicitly approve a reconciliation with a reason. Clearance binds the exact current evidence and adjustment count. It cannot override unaccepted counts or unconfirmed/failed delivery; further changes invalidate clearance. Reversals remain available while a hold exists so mistaken records can be corrected.

Owners see their own business's approved invoices, adjustments, payment history, reversal reasons, current balance and checked private proof downloads. They cannot record/reverse payments or approve clearances. Statements show **current balances for invoices in the selected billing month** and include all their payments/reversals regardless of payment date. They are not an as-of cash-flow or bank statement. Statement totals include all matching approved invoices, without the recent-invoice list's 100-row cap. Aggregate paise values are decimal strings and rendered with integer arithmetic to avoid rounding large totals.

## Review locally

Open http://127.0.0.1:5190/ and choose **Review payments and statements**, or directly:

http://127.0.0.1:5190/vendor-local.html?next=%2Fvendor-payments

Fictional administrator: `admin@example.com` / `LocalAdmin123!`.

- Finance payments/statement: `/vendor-payments`; invoice reconciliation/adjustments/payment panel: `/vendor-finance`.
- Owner: sign in through `/vendor/login`, then **View payment statement** (`/vendor/statement`) or **View invoices**.
- The browser-generated invoice fixture uses billing month **2099-11** (or a later free Wednesday if tests share existing data). Select that billing month. Its final balance is paid, with original payment, audited reversal and corrected record visible.
- Find the fictional `invoice-…@example.com` owner in **Local email inbox**. That test owner's password is `InvoiceOwner123!`.
- To try a fresh record, create another delivered/accepted service and approved invoice, or reverse a local test payment with a reason and record its correction.

Local API: `node backend/local/vendor-milestone.mjs`. Frontend from its directory: `npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5190 --strictPort`.

The preview uses simulated identities/mail, disposable PGlite and private byte buffers. It ignores real provider env, sends no notifications and resets all fictional data/proofs on API restart. Synthetic PDF bytes in automated tests demonstrate transport/integrity only; use a readable local document to review scan quality.

## Permissions

| Action | Owner | Admin / leadership / finance | Operations / ordinary staff / vendor staff |
|---|---|---|---|
| Read statements, invoice/payment history | Own active business | All businesses | Denied |
| Download payment proof | Own business, only once linked to a payment | Ready proof, including pre-record upload | Denied |
| Upload payment proof | Denied | Approved invoice only | Denied |
| Record payment | Denied | Approved, unheld invoice; current version/balance | Denied |
| Reverse whole record | Denied | Current payment version + reason | Denied |
| Clear count reconciliation hold | Denied | Exact accepted/delivered evidence + adjustment count + approval/reason | Denied |
| Override failed delivery | Denied | Denied; correct through delivery workflow first | Denied |

Existing current-profile/native-session guards apply on every SQL command and read. Employee AAL2 is required except the existing leadership exception. Direct anon/authenticated table/RPC/storage access remains denied. Proofs reuse the private invoice bucket, separate metadata and paths, content signature/hash verification and an authorised binary proxy. No public or reusable signed URL is returned. Proof metadata and ready bytes are not overwritten. A failed/ambiguous upload remains private pending review; a new upload needs a new key. Retention/orphan cleanup policy remains a launch gate; no cleanup cron was added.

## API and data

All routes are under `/api/vendor-platform`, authenticated and no-store.

| Method/path | Purpose |
|---|---|
| POST `/invoices/:id/payments` | Record external payment; amount_paise, payment_date, method, reference, optional note/proof_id, expected_payment_version, expected_outstanding_paise. |
| POST `/payments/:id/reverse` | Full accounting reversal; expected_payment_version and reason. |
| POST `/invoices/:id/payment-reconciliation` | Exact expected_payment_version, expected_adjustment_count, expected_evidence, approved_for_payment=true and reason. |
| POST `/invoices/:id/payment-proofs` | Finance multipart `file`; private reserve/upload/ready flow. |
| GET `/payment-proofs/:id` | Scoped, integrity-checked binary download. |
| GET `/payment-statement?month=YYYY-MM` | Own/all approved invoice current balances and aggregate totals. |

All financial POSTs and uploads require Idempotency-Key. Exact command retries return their saved result, conflicting reuse fails. Invoice/state locks serialize payment, reversal and approved adjustment; service locks serialize source count/delivery checks. Version/balance/evidence checks reject stale screens. UI serializes financial actions against selection/refresh/adjustment and clears private state on 401/403. Invoice detail advertises the current runtime payment capability; flags are not cached into the immutable database response.

## Migration and rollout gates — not applied

Prepared `supabase/migrations/0069_vendor_payments.sql` requires the reviewed invoice/session/allocation/delivery dependencies through 0068. It creates payment records, reversals, reference claims, proof metadata, settlement versions and reconciliation clearances; extends invoice documents and strengthens the adjustment floor. It reuses the existing private bucket. **No remote migration was applied.** Review/backup/apply approved dependencies and 0069 during a separately authorised rollout, before enabling payment routes. Do not simply enable flags against an older schema.

New default-off runtime settings:

- `VENDOR_PAYMENTS_ENABLED=true` only after invoice/session prerequisites and verification pass.
- `VENDOR_PAYMENT_PROOF_MAX_BYTES`: required integer 1024–10485760. Choose an operational limit; it is deliberately not guessed in production.
- Existing invoice billing-basis confirmation, private bucket, size/retention/cleanup and strict native session guards remain prerequisites.

No cron job, scheduler or real email is needed for manual payment recording/statements. Existing count-email cron/caller deployment decisions are unchanged.

Configurable/business launch gates: confirm finance approval/reversal authority and any dual approval requirement; INR/preparation-count/tax/extra-charge basis; reference rules for multi-invoice transfers; file size, readability, retention, scanning, quota and orphan cleanup; rollout/backup plan. Any bank/refund/multi-invoice allocation or as-of reporting scope requires a later explicit design.

Live checks still required before financial access is enabled: actual Supabase native authentication/session revocation/recovery/employee compatibility; real Postgres concurrency/privilege behavior; actual private bucket/service permissions and upload/download ambiguity handling; production role administration/RLS integrity. Local models do not establish these provider behaviors. Staff phone/password authentication remains unverified and deferred to v2.

## Files and cleanup

New: prepared 0069; payment service/repository/router; payment client/panel, statement view and integer money helper; payment SQL/service/router tests; plan and this report. Updated: invoice capability/floor integration, server/router wiring, owner/finance routes/navigation, local SQL/private-memory harness, invoice/browser checks, design and checklist. No dependency installation or package-lock edits were needed for this milestone. Pre-existing uncommitted changes were preserved.

Disposable test databases close after each case. Temporary scripts/logs and ignored screenshots contain fictional data only; the two loopback preview servers remain available for review. No production data, auth settings, accounts, migrations, storage, notifications, deployment, commits, mobile code or cron configuration was changed.

## Validation

- 8 payment-focused SQL/service/router/precision checks pass, including competing writes, credit floor, proof isolation/corruption, reconciliation and default-off routes.
- 14 browser journeys pass, including partial/final payment, overpayment rejection, reversal/corrected reference, owner proof/read-only statement, finance evidence approval, revoked-access clearing and mobile width.
- Web build passes; existing Browserslist/bundle-size warnings remain.
- Full backend: 320 tests, 311 pass, 9 unchanged baseline failures (legacy onboarding mocks, localhost redirect expectation, enrollment status and reminder-time cases documented in milestone 1). No new failures.
- Fresh read-only review found missing/inaccessible reconciliation evidence; fixed by rendering quantities/rates/totals and source evidence inline, then re-reviewed with no remaining actionable finding.
- Visual inspection of finance desktop and owner mobile screenshots completed. Extra preview navigation now wraps; the initial mobile overflow regression is fixed. The finance test now waits for initial selection to finish before injecting a delayed refresh.
- `git diff --check` passes. Migration SQL was exercised only in disposable local PGlite, never remotely.

Current ephemeral demo owner: `invoice-1795498541847-3317@example.com` / `InvoiceOwner123!`, billing month **2099-11**. Valid only while this local API remains running; no production credentials are involved.
