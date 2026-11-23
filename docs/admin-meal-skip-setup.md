# Enable admin meal booking management

This feature is implemented locally. The live database has not been changed.

## Fixed admin deadlines

The admin feature uses fixed deadlines: Day 20:00 IST and Night 23:45 IST before the meal date. Night 23:45 is the fallback even if there is no Night entry in cron.job, or the Vercel job has not been verified. Verifying the email sender is not required to enable this fallback. Creating these functions does not schedule, send or guarantee any email.

The database Day job is already active according to the supplied job list. Night email automation is separately configured by the existing Vercel deployment. Missing Night database job is expected with that setup.

## 1. Optional: inspect report schedules (read only)

In the Supabase SQL Editor, first run:

```sql
SELECT to_regclass('cron.job') AS cron_jobs_table;
```

If it returns `cron.job`, inspect the meal-report jobs:

```sql
SELECT jobid, jobname, schedule, active
FROM cron.job
WHERE jobname IN (
  'meal-booking-night-report-daily',
  'meal-booking-night-shift-report-daily'
)
ORDER BY jobname;
```

Expected UTC schedules and admin deadlines:

| Shift | Scheduled email | Admin Skip closes |
|---|---|---|
| Day | 20:30 IST before meal day; pg_cron `0 15 * * *` | 20:00 IST before meal day |
| Night | 00:15 IST on meal day; current Vercel cron `45 18 * * *` | 23:45 IST before meal day |

The old `0041` database migration scheduled the night email at **22:15 IST** (`45 16 * * *`). The new function deliberately disables admin changes for a shift if its named database job conflicts with the expected schedule. It does not change or disable cron jobs.

If the old night job is still active, verify that the current 00:15 IST Vercel job is deployed and working before changing the scheduler. Only after that verification, the obsolete duplicate database job can be removed with:

```sql
-- Optional scheduler correction; NOT required to create the functions.
-- Run only after confirming Vercel is already handling the night report.
SELECT cron.unschedule('meal-booking-night-shift-report-daily');
```

If no replacement scheduler is running, configure the verified production report schedule first instead of removing the only sender. Never run an old cron migration to enable this feature.

## 2. Create the database functions

Open `supabase/migrations/0060_admin_meal_skip.sql`, copy its entire contents into a new Supabase SQL Editor query, and click **Run** as the database owner. Run the whole file together; it includes a transaction, function definitions, restricted permissions and a PostgREST schema-cache reload.

Prerequisites are the existing meal, token and audit schema, including migration `0042` and `0054`. This migration adds **two backend-only functions**, a shared eligibility/deadline policy and the atomic Skip operation. It adds no table or column and does not modify normal users' booking windows.

Alternatively, if PostgreSQL's `psql` is installed and `DATABASE_URL` is already set to the intended database connection string, run from the project root:

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/0060_admin_meal_skip.sql
```

Use a direct database/session-pooler connection from Supabase's Connect panel. Keep the URL/password out of source control and chat. This is a targeted single-file apply; do not run all historical or rollback SQL files.

## 3. Verify function installation

```sql
SELECT
  to_regprocedure('public.snackify_admin_meal_policy(date,timestamp with time zone)') AS policy_function,
  to_regprocedure('public.snackify_admin_skip_meal(uuid,uuid,text,jsonb,uuid)') AS skip_function;

SELECT
  has_function_privilege('authenticated', 'public.snackify_admin_skip_meal(uuid,uuid,text,jsonb,uuid)', 'EXECUTE') AS normal_user_access,
  has_function_privilege('service_role', 'public.snackify_admin_skip_meal(uuid,uuid,text,jsonb,uuid)', 'EXECUTE') AS backend_access;
```

Both function names should be present. Expected permissions: `normal_user_access = false`, `backend_access = true`.

Then deploy/restart the backend and frontend through the normal project workflow. The backend continues to require the existing server-only `SUPABASE_SERVICE_ROLE_KEY`. Do not put that key in a browser or mobile app.

## API contract

- `GET /api/admin/meal-bookings?date=YYYY-MM-DD`: authenticated leadership-only complete date list; includes counts, per-shift deadlines, next working date, server time and per-row eligibility. Search/shift/status filtering can be performed locally for the approximately 150–200 expected records.
- `POST /api/admin/meal-bookings/:id/skip`: same authorization; requires `Idempotency-Key` UUID and JSON `{ "reason": "Employee requested cancellation", "expected": { "choice": "veg", "booked_at": "<value from GET>", "token_usage_id": "<value from GET, or null>" } }`. Copy `expected` exactly from the current list response. The API obtains the admin identity from the authenticated session.
- Keep the same request ID and body when retrying an uncertain network response. Generate a fresh request ID for a separately reviewed action.
- `409` means state/cutoff/schedule conflict; refresh before another action. `503 ADMIN_MEAL_SKIP_SETUP_REQUIRED` means the migration is missing. There is intentionally no non-transactional fallback.

Charging must finish before a food booking can be skipped. The UI marks unsettled charges read-only; the transaction rechecks the receipt and amount. Genuine zero-price meals require a settled zero-charge receipt and a zero-price catalog entry. Rebooked meals with a newer charge retain previous refund history while refunding the current charge once.

## Local verification

```sh
cd backend
node --test tests/adminMealSkipMigration.test.js tests/adminMealBookingsRoute.test.js
```

The SQL tests use isolated in-memory PostgreSQL, not the live Supabase project. The migration is first compiled unchanged; a test-only clock substitution then makes cutoff boundary tests deterministic. Tests cover atomic rollback, permissions, charge-in-progress protection, repeat requests, rebooking and the obsolete night schedule.

## Booking-list error fixed: PGRST200

Read-only checks of the configured Supabase project identified `PGRST200`: PostgREST could not find a relationship between `meal_bookings` and `profiles` for the original embedded select. The policy function, preferences/check-in queries and standalone profiles fields all worked.

The backend now reads bookings and the matching profiles separately and joins them by user ID in application code. Profile reads are batched at 100 IDs and paginated internally. This requires no foreign-key/schema change and no additional migration. Restart the local backend, or deploy the corrected backend build, then refresh the list.

The corrected handler was verified with read-only queries against the configured database: HTTP 200, bookings loaded and profile names resolved. No bookings, wallets or schedules were modified. A regression test reproduces the missing-relationship schema and verifies profiles across multiple batches. Load failures now have a distinct user message and server-side stage/error-code diagnostics.
