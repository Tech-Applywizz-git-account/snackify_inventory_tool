# Vendor milestone 8 — invoices and reconciliation

2026-11-24. Local implementation only. No production accounts/settings, live storage, remote migration application, real notification, cron configuration or mobile changes. Payments remain a later milestone; staff remains v2.

## What works

Owner → Your invoices → select billing month, upload a PDF/JPEG/PNG, enter invoice number/date/declared total and select published services. The server derives the vendor and expected values. It saves a new immutable invoice version with exact service revision, quantities, extras, agreed rates and line totals. Invoice numbers are trimmed/case-normalised and unique per business. Billing period is one calendar month; invoice date is independent.

Submitted invoices can be returned by admin/leadership/finance with a reason. Owner can resubmit a returned invoice as a new version, including a replacement attachment. Earlier versions, files and review history remain accessible. Approved invoices cannot be edited, returned or resubmitted.

Expected amounts use **saved final preparation quantities including extras × agreed rate**, in integer paise. Delivery is whole-service delivered/not delivered; no delivered quantity was invented. Approval requires:

- Declared total exactly matches expected total.
- Every selected service is still on the submitted source revision and has an accepted count.
- Operations has confirmed delivery as delivered; pending/not_delivered blocks approval.
- The business/owner is active and no selected service has been approved on another invoice.

Approval locks the invoice/version, quantities/rates/amounts and delivery evidence into an immutable snapshot. Permanent unique service claims and ordered service locks prevent concurrent double-counting. Later operational count or delivery revisions leave that approved financial base unchanged. Current operational checks are displayed separately; a subsequent failed delivery exposes a hold for the later payment workflow.

Finance can append an explicitly approved invoice-level debit/credit adjustment with signed amount, reason, actor and optimistic adjustment count. Credits cannot create a negative adjusted balance. Adjustments and original approval remain separate, append-only records. This is manual internal reconciliation, not automatic per-service recalculation, tax calculation or payment processing. There are no payment records in this milestone; paid-amount, refund and overpayment guards must be added/verified with the payment milestone before it is enabled.

## Private attachments

Uploads/downloads go through authenticated backend endpoints. MIME and file signature must agree; supported formats are PDF, JPEG and PNG. Runtime maximum must be configured (1 KiB–10 MiB); local limit is 1 MiB and route hard cap 10 MiB. Uploads are bounded in memory and rate-limited per authenticated owner. Server generates object IDs/paths; it never trusts a supplied vendor/path/hash/expected amount.

Files live in private `vendor-platform-invoices` storage. The prepared migration creates a private bucket where supported and adds a restrictive direct-client storage policy, overriding pre-existing permissive policies for this bucket. The storage adapter checks that the bucket is private before upload/download. No public or signed download URL is returned.

Backend proxy rechecks active native owner admission/vendor scope or active finance role/session for each request. Finance can access files linked to invoice versions; owners access ready files for their current business. Bytes/hash are checked before response, submission and approval. Downloads force attachment/no-store/nosniff and a generated safe filename. Approved-file metadata is immutable; storage writes use upsert=false.

Signature checks do not prove content is safe or a full valid PDF/image. File scanning, retention, quotas and provider policy review remain launch gates. Already downloaded/in-flight files cannot be recalled. No OCR/AI extraction or third-party document processing is used here.

Upload ambiguity leaves a private pending record rather than deleting an object that may have committed. Reusing its key returns UPLOAD_PENDING; reselect the file to start a new upload. There is no automatic cleanup job. Operators need a reviewed orphan-file procedure/grace period; never remove referenced/approved files. Actual Supabase storage permissions, upload/error/cleanup behavior and native concurrency remain E2E checks.

## Permissions and integrity

- Owner: own current business only, approved native session required by SQL policy; cannot approve or adjust.
- Admin/leadership/finance: review all vendor invoices and append approved adjustments, with current profile/native session and existing employee AAL policy (AAL2 except existing leadership exception).
- Operations/ordinary staff/external vendor staff: no financial/file access.
- Financial commands use version checks, request-key replay and database transactions; client-computed totals never become expected amounts.
- Private file IDs and invoice IDs are checked server-side, including current membership on idempotent replay. Direct anon/authenticated SQL/storage access is denied.
- Revoked access clears invoice details, form/file inputs and request-key cache. Refresh/selection are serialised in finance UI; stale responses are ignored and adjustment inputs reset when target/version changes. The finance race regression was observed failing before the fix.

## Web and API

Owner route: `/vendor/invoices`, linked from owner dashboard. Finance route: `/vendor-finance`, linked for admin/leadership/finance in existing navigation. Local review also exposes Invoice review.

All API routes are under `/api/vendor-platform`, use the existing bearer/native middleware and no-store responses:

| Method/path | Purpose |
|---|---|
| POST `/invoice-files` | Owner multipart `file`; Idempotency-Key required. |
| GET `/invoice-files/:id` | Checked private binary download; no reusable storage URL. |
| GET `/invoices?month=YYYY-MM` | Own or finance-visible recent invoices (max 100). |
| GET `/invoices/candidates?month=YYYY-MM` | Owner's published, unclaimed service choices. |
| GET `/invoices/:id` | Scoped versions, reconciliation, approval, adjustments and history. |
| POST `/invoices` | Owner initial submission or returned resubmission. |
| POST `/invoices/:id/review` | Finance approve/return using expected_version and optional/required reason. |
| POST `/invoices/:id/adjustments` | Finance signed correction, expected_adjustment_count, reason, approval_confirmed=true. |

Submission body: invoice_number, invoice_date, billing_month, declared_total_paise, file_id, service_ids and expected_version=0; resubmission additionally invoice_id and latest expected_version. Financial POSTs require Idempotency-Key. No payment, notification, arbitrary file URL, recipient or client-vendor override is accepted.

## Default-off configuration and unapplied migration

Prepared `0068_vendor_invoices.sql` requires the reviewed 0061/0062/0064/0065/0067 schema. 0066 is part of the separate email milestone. The old recovery experiment remains excluded.

Required future approvals/settings:

- Reviewed strict native session guard and SQL policy enabled; live verification from milestone 7 is still mandatory.
- `VENDOR_INVOICES_ENABLED=true` plus `VENDOR_OWNER_SESSION_GUARD_ENABLED=true`; otherwise invoice routes stay disabled.
- `VENDOR_INVOICE_BILLING_BASIS_CONFIRMED=true`: approve preparation-count/extras/rate basis and treatment of taxes/extra charges. None are guessed/calculated automatically.
- `VENDOR_INVOICE_MAX_BYTES`: integer 1024–10485760 and approved file retention/scanning/quota policy.
- Verify private bucket/name, restrictive storage policy, storage service permissions and proxy behavior in the actual provider.
- Confirm invoice approval/adjustment owners and any separation-of-duties requirement. Current authorised finance roles may approve and adjust; no two-person workflow was invented.

Migration/runtime defaults do not activate invoicing. No remote SQL or storage bucket was created. Review/backup/apply only approved dependencies during a separately authorised rollout, before enabling flags. Current operational hold and adjusted balances must be honoured by future payment implementation. Full statements/payments, bank/proof records, statutory tax documents and refund/credit settlement remain outside this milestone.

## Local review

http://127.0.0.1:5190/vendor-local.html?next=%2Fvendor-finance

Fictional admin: `admin@example.com` / `LocalAdmin123!`. Automated invoice demo uses billing month **2099-11** (future dates avoid test deadline conflicts). Demo PDF bytes are synthetic test fixtures; upload a real local PDF/image to review a readable document. Select that month, then open its invoice to inspect approved revision 2, locked expected amount and separate credit. Current ephemeral owner details can be found in Local email inbox; invoice-test owner password is `InvoiceOwner123!`. API restart clears fictional users, invoices and private memory objects.

For a fresh journey, invite/activate a fictional owner, publish and accept a service count, record delivered through operations, then owner → View invoices. Try a mismatching amount, finance return, owner revision, exact approval and a separate signed credit. Published but unaccepted/unconfirmed/failed services can be submitted for review but cannot be approved until reconciled.

Start local API with `node backend/local/vendor-milestone.mjs`; frontend from its directory with `npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5190 --strictPort`. All identity/storage/mail data is simulated, SQL uses disposable PGlite, and real env is ignored.

## Validation and changes

10 focused service/SQL/storage tests cover return/resubmission, exact approval, immutability, adjustment bounds, cross-vendor/role/session denial, MIME/hash checks, upload retry binding, stale source/delivery holds, competing approval claims, direct-client RLS and restrictive storage against an older allow-all policy. Browser journeys cover actual app finance guard/refresh race and real local upload/download/return/revise/approve/credit/owner read-only/mobile width. Final results below.

Changed: prepared 0068; new invoice service/repository/router/storage modules; default-off server/router wiring; InvoiceViews/invoice client and owner/finance routes/navigation; multipart/binary support in shared client; local private-memory store and review navigation; invoice SQL/storage/browser tests; design/plan/checklist/handover. No dependencies installed, lockfile edits, commits, deployments, real messages, production data/auth/storage actions or cron changes. Existing uncommitted work remains preserved. Disposable test DBs close; preview remains running. Generated screenshots/downloads are ignored test artifacts and contain fictional data only.


Final evidence: 10 focused invoice tests pass; 13 browser journeys pass; final two-invoice browser recheck additionally verifies financial cache clearing after 403. Web build passes (existing bundle/Browserslist warnings). Full backend: 312 total / 303 pass / 9 unchanged baseline failures, matching milestone 1 names. Fresh code review found the refresh/adjustment-target race; it was observed failing, fixed with request generation/busy/selection reset and re-reviewed without further important findings. Corrupted attachment and public-bucket checks also have red/green regressions. Existing production role/RLS administration and real auth/storage behavior are not proven by these fixtures; verify them before enabling financial access. `git diff --check` passes.

Current ephemeral demo owner (valid only until this local API restarts): `invoice-1795495348553-6597@example.com` / `InvoiceOwner123!`. Open `/vendor/login`, then View invoices and billing month 2099-11. This account is fictional and is not a production credential.
