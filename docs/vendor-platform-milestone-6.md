# Vendor milestone 6 — meal-count email endpoints

2026-11-23. Local implementation/review completed. No production changes, real email, applied migrations, cron configuration or schedule changes.

## Implemented

- Internal copy uses existing `meal_report` TO/CC resolution, including its existing active-role fallback when no TO recipients are configured. External owners are not added to that global mailing list.
- A separate copy goes only to the active owner of the assigned vendor. Both copies use the same saved published revision: vendor, meal date, lunch/dinner, booked/extras/final preparation quantities and revision number. No employee names, addresses, rates, amounts or another vendor's data are included. Owner copy links to `/vendor/services` under the configured app URL.
- Revision 1 is labelled Meal count; later revisions are labelled Revised meal count with the revision number. Counts are never recalculated during retries.
- Two unique immutable email tasks per revision (internal + owner). Matching repeated requests/concurrent invocations reuse these tasks. Successful tasks are not resent. Active owner/profile/business/email and current revision are rechecked before submission; unsent old-revision tasks become obsolete.
- Pending/processing/sent/failed/obsolete status, attempt count, next attempt time and safe error code are stored persistently. Admin can use **Check email status** under Weekly allocation and counts.
- Safe temporary failures retry with configured exponential delay, attempt cap and provider Retry-After (numeric seconds). Permanent failures require review. Timeouts/network failure after submission, provider 5xx/408, expired submitted leases and lost acknowledgement are treated conservatively as unknown delivery; automatic resending is blocked.

“Sent” means accepted by the provider, not confirmed inbox delivery. Duplicate task prevention is implemented; exactly-once external email delivery cannot be guaranteed with this provider interface. A submitted message cannot be recalled if membership changes or a process pauses after the final check. Active submission leases block count republication; expired/unknown submissions remain reviewable. Manual investigation/resend authorization for an unknown outcome is intentionally not an automatic reset button.

## Endpoints — backend URL, no scheduled callers added

Both POST endpoints require `Authorization: Bearer <dedicated VENDOR_COUNT_EMAIL_SECRET>`, at least 32 characters. They reject query-string secrets, accept no caller-supplied recipients/content, and return `Cache-Control: no-store`. They use a separate default-off flag, no fallback secret from old cron jobs.

| Method / path | Body | Behavior |
|---|---|---|
| POST `/api/cron/vendor-meal-count` | `{"meal_date":"2026-11-25","shift":"day"}` | Resolve the already-published service, prepare the two tasks and attempt due sends. `night` is the other shift. Missing published count/configuration returns 422. |
| POST `/api/cron/vendor-email-retry` | `{}` | Recover expired claims and process at most 20 due retryable tasks within a bounded request budget. Unprocessed jobs remain for a later call. |
| GET `/api/vendor-platform/admin/services/:id/count-email-status` | none | Existing authenticated admin/leadership access; returns safe job status fields without addresses, bodies or secrets. |

The count endpoint **does not automatically materialize or publish a new count**. That remains the existing explicit admin publication workflow. This prevents the email/portal from showing independently calculated numbers. A future automated publication workflow would need its own approved scope.

Example requests (documentation only; not executed against production):

```sh
curl --request POST "$SNACKIFY_BACKEND_URL/api/cron/vendor-meal-count" \
  --header "Authorization: Bearer $VENDOR_COUNT_EMAIL_SECRET" \
  --header 'Content-Type: application/json' \
  --data '{"meal_date":"2026-11-25","shift":"day"}'

curl --request POST "$SNACKIFY_BACKEND_URL/api/cron/vendor-email-retry" \
  --header "Authorization: Bearer $VENDOR_COUNT_EMAIL_SECRET" \
  --header 'Content-Type: application/json' \
  --data '{}'
```

These are Express backend endpoints. No new Vercel proxy/function or scheduled caller was created. A future scheduler must call the actual backend URL with POST and the dedicated bearer header. Existing GET-style Vercel triggers will not automatically call these new endpoints.

## Required launch configuration — left unset in production

| Setting | Required value / decision |
|---|---|
| `VENDOR_COUNT_EMAIL_ENABLED` | Default off; explicitly enable only after review, schema/provider checks and coexistence approval. Platform/allocation functionality must already be approved/configured. |
| `VENDOR_COUNT_EMAIL_SECRET` | Dedicated secret, minimum 32 characters; never put in URLs/client code. |
| `VENDOR_PLATFORM_APP_URL` | Approved owner-facing app origin; no embedded credentials. |
| `VENDOR_COUNT_EMAIL_SENDER` | Approved Graph sender mailbox; verify app permissions and sender policy safely before enabling. |
| Existing `MICROSOFT_TENANT_ID`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | Must be configured; no real provider call was performed in this milestone. |
| `VENDOR_COUNT_EMAIL_MAX_ATTEMPTS` | Integer 1–10, to be approved. |
| `VENDOR_COUNT_EMAIL_RETRY_SECONDS` | Base delay, integer 1–86400; exponential delay/provider hint capped at one day. |
| `VENDOR_COUNT_EMAIL_LEASE_SECONDS` | Integer 30–600 and at least three times the provider timeout. |
| `VENDOR_COUNT_EMAIL_TIMEOUT_MS` | Integer 1000–15000; provider authentication and submission each bounded. Batch work stops before its 45-second budget lacks room for another attempt. |
| `VENDOR_COUNT_EMAIL_COEXISTENCE_CONFIRMED` | Must explicitly be `true` after deciding how old internal reports coexist. This is a human launch acknowledgement, not automatic duplicate detection across old/new senders. |

Missing required configuration blocks sending. Internal recipient changes after job preparation fail that task for admin review instead of silently redirecting it; publication of a new revision creates new recipient snapshots. Changed/inactive owners make old jobs obsolete, not redirected to a replacement owner. There is no arbitrary “send to” override.

## Scheduling checklist for later — none configured here

1. Confirm lunch and dinner trigger times, timezone and exact meal date each invocation targets (including Sunday for Monday where applicable).
2. Confirm working-day/holiday rules and ensure the count is published before its email trigger.
3. Decide whether the old internal count report will be replaced, or deliberately remain separate. Existing reports still run as before; they can duplicate an internal email if both workflows are enabled. Dedupe covers only this new workflow.
4. Choose retry invocation frequency, attempt/backoff settings, monitoring and escalation owner; define manual handling for permanent failures/unknown submissions.
5. After separately approved migration/configuration/provider verification, configure an external caller for each count trigger and the retry endpoint. No caller, daemon or cron automatically runs these endpoints today.

Existing `vercel.json`, `backend/vercel.json`, `api/cron/*`, `backend/src/routes/cron.js`, and `backend/src/lib/mealReports.js` have no changes. The server mounts a new narrowly scoped router without intercepting old cron endpoints; a regression test verifies old-route pass-through. Existing Telegram/report behavior is untouched. No new Telegram/Teams or response/dispatch/delivery notifications were implemented.

## Migration and review

Prepared `supabase/migrations/0066_vendor_count_email.sql`: service-only/RLS-protected task table, immutable recipient/count snapshots, claim/begin/finish/expiry/status functions, and publication guard. Requires reviewed 0061/0062; the full current feature stack also uses 0064/0065. Recovery experiment 0063 remains outside deployable migrations. All remain unapplied remotely.

A future rollout must review/back up the target DB and apply only approved dependent migrations before enabling flags. Verify actual native owner schema, recipient resolution, Graph mailbox/permissions and provider response behavior in a safely authorized check. Owner recovery remains disabled; staff accounts remain v2. No live authentication/email behavior is claimed verified.

## Local review and validation

http://127.0.0.1:5190/vendor-local.html?next=%2Fvendor-schedule — fictional admin `admin@example.com` / `LocalAdmin123!`.

Load a published service, then **Capture local count emails**. That button exists only in the development harness and captures messages in memory. Check the two sending statuses and open **Local email inbox** to read owner/internal copies. Repeating capture does not add duplicate messages. New publication creates a revised-count message. Preview restart clears fictional data. Local recipients are `local-operations@example.com` / `local-manager@example.com`; no production recipient table or Graph configuration is loaded.

Start API with `node backend/local/vendor-milestone.mjs`; start frontend from its directory with `npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5190 --strictPort`. Local SQL is disposable PGlite. The protected local endpoints use a clearly fictional backend-only secret; tests may invoke them without external services.

- 10 focused SQL/service/route/provider-mock tests pass: snapshot/scope, uniqueness/concurrency, retry timing, ambiguous outcomes, expired leases, nonce checks, stale publication, inactive owner, configuration failure, immutable/RLS boundaries, protected endpoints and legacy cron pass-through.
- 11 browser journeys pass, including captured revised owner/internal messages, status tracking, repeated-send dedupe and prior vendor milestones.
- Web build passes; existing bundle/Browserslist warnings remain.
- Full backend: 294 total / 285 pass / nine unchanged baseline failures (same names as milestone 1). Dummy loopback Supabase credentials; dotenv disabled.
- Fresh review found an incompatible timeout/batch setting; fixed with a failing/passing regression and re-reviewed without additional important findings.

Files: new countEmailService/Repository/Router/Runtime modules and 0066; new bounded Graph count adapter/shared optional auth signal; default-off server integration and admin status route; CountEmailStatus/client/shared admin detail; local capture/store/inbox; count-email SQL/router/provider tests and allocation browser assertions; design/plan/checklist/report. Existing uncommitted changes/lockfiles preserved; no dependencies installed, commit, deployment or remote migration. Disposable test databases close; loopback preview remains running. Generated screenshots are ephemeral ignored test artifacts.
