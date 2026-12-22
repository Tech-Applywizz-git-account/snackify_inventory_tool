# Vendor web milestone 1 — local handoff

Implemented 2026-11-23. Scope stops at businesses, owner memberships, administrator invitations, invitation acceptance/password choice, owner email/password login and an owner business dashboard. No staff phone authentication, service allocation, attendance or finance is delivered here.

## Open the working local milestone

Local preview: http://127.0.0.1:5190/vendor-local.html

Fictional administrator: `admin@example.com` / `LocalAdmin123!`.

1. Sign in as administrator, enter business name, owner name and a fictional `example.com` owner email, then Send invitation.
2. Open **Local email inbox** in the preview banner and follow that owner's acceptance link.
3. Choose matching passwords of at least 12 characters. Sign in using the invited email and chosen password.
4. The owner dashboard shows only that business, membership and owner account. Reload restores the local simulated session; Sign out removes it.
5. To return to administration, use Administrator in the local banner and the fictional administrator credentials again.

The banner explicitly identifies simulated Supabase/email. The same feature views, service and route handlers run here; only identity, repository and email adapters are in-memory. There is no external database connection, application env-file loading or notification delivery. State resets when the local API restarts. This is a working local milestone, not proof that the native Supabase invitation adapter has been live-validated.

To restart from repository root in two terminals:

```
node backend/local/vendor-milestone.mjs
```

From `frontend`:

```
npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5190 --strictPort
```

The API binds only 127.0.0.1:4011. Preview config ignores normal .env files and routes to this local API. `frontend/vendor-local.html`, `frontend/local/` and `backend/local/` are development entry points; the ordinary production Vite build excludes this preview.

## Implemented integration

- Express routes: public POST `/api/auth/vendor-platform/login` and `/accept`; authenticated GET `/api/vendor-platform/me`; administrator GET/POST `/api/vendor-platform/admin/vendors`; POST `/api/vendor-platform/admin/vendors/:id/invitation` to retry pending delivery.
- Web routes: `/vendor/login`, `/vendor/accept`, `/vendor`, `/vendor-admin`; Vendor access is linked from existing login and Vendor businesses from administration navigation.
- Existing Supabase email/password, recovery-link verification, refresh persistence and logout are reused. No custom refresh-token registry or encrypted upstream-token storage is added. Backend current-owner context checks native `auth.sessions` plus active profile, business and membership.
- New external accounts carry server-owned `app_metadata.vendor_platform=true`. They cannot enter employee layouts or legacy protected APIs. Database policies and view guards exclude them from legacy data while permitting their own profile read.
- Existing identities conflict rather than being silently changed. Only new Auth users are compensated after failed database creation; an ambiguous compensation failure requires explicit admin repair. Failed email preserves a pending business with a visible retry action.
- No passwords are emailed. Owners set a personal password on acceptance. Native proof is verified server-side; a database nonce serializes acceptance before password changes. Failed/expired/consumed invitation proof requires admin resend. A crashed acceptance lease expires after five minutes.
- The recovery session is revoked before admin password update, because native password updates can delete that session themselves. Source review supports this ordering; deployed-provider behavior is still a staged-validation gate.

## Migration: prepared, NOT applied

`supabase/migrations/0061_vendor_business_memberships.sql` creates businesses, memberships, audit events and backend-only helper functions. It enforces one current pending/active membership per person, preserves IDs/history, removes the obsolete three-person vendor trigger, checks native sessions, and adds dedicated-owner restrictions to legacy RLS-enabled tables/profiles and public views. No existing vendor is automatically backfilled or converted.

The SQL has only run inside an isolated PGlite test fixture. **No development, staging or production Supabase database has had this migration applied.**

It will need applying to an explicitly approved development/staging database, after existing migrations through 0060 and before enabling these routes against real Supabase. First review existing schema/view/RPC/storage compatibility and backup/rollback options, confirm the real database's latest migration number, then obtain approval for that environment. Never use the demo to apply SQL. Do not remove tables with membership/audit history to roll back; disable the feature first.

The production adapter is disabled unless `VENDOR_PLATFORM_ENABLED=true`. Enabling additionally requires explicit `VENDOR_PLATFORM_APP_URL`, Supabase configuration and existing Graph mail configuration. These settings were not changed. Do not enable against production during this milestone.

Before real enablement, validate native recovery generation for an unconfirmed admin-created account, confirmation/expiry/replay, password-change session behavior, native refresh/logout, membership denial and cross-vendor direct database/view/storage/RPC access in a safe environment. Inventory other definer routines/materialized views or tables without RLS before granting external users real access; the migration's table/view checks are not a claim that every historical RPC has been audited. Confirm native session schema/API compatibility. Staff phone authentication remains explicitly **UNVERIFIED** and has no supported route/UI in this milestone.

## Validation

- Focused Node service/middleware/PGlite tests: 12 passing. Covers role/MFA denial, identity conflicts, pending/active membership, native session presence, concurrent acceptance, recovery-session ordering, compensation, email failure/resend, view/table isolation and retained employee access.
- Three Playwright journeys pass against the local feature: invite→accept (including password mismatch)→owner login→reload→logout; existing employee identity conflict; and the real App routes/provider with simulated identity, including owner login, reload and logout. The App-route test caught and verified removal of an unnecessary employee-profile-loading gate from the owner page.
- Web production build passes. Browser-data age and pre-existing large bundle warnings remain.
- Final full backend suite: 248 passed / 9 failed / 257 tests. Pre-milestone working-tree baseline: 236 passed / 9 failed / 245 tests. Both runs have the identical nine failing names. The full backend suite has nine failures reproduced in a pre-milestone temporary snapshot using the same existing working-tree tests and dependencies. They are not introduced by this milestone:
  1. `preserves the existing endpoint while using fixed-password vendor onboarding`
  2. `uses the shared vendor confirmation workflow for vendor invites`
  3. `creates an unconfirmed vendor with the selected password and puts confirmation first in email`
  4. `explains when the database vendor-account limit has been reached`
  5. `returns a specific configuration hint when onboarding email delivery fails`
  6. `falls back to localhost when APP_PUBLIC_URL is missing`
  7. `returns 403 for non-company domain` (start-enrollment)
  8. `sends reminder emails only to active users who have not booked for tomorrow`
  9. `sends final reminder emails with a warning when triggered at or after 5:15 PM IST`

The baseline is not clean; these failures were left unchanged to preserve milestone scope. Test credentials were dummy/loopback only and dotenv loading was disabled for regression runs. No real account, password, configuration, migration or notification operation was executed. Mobile code and existing uncommitted lockfile changes are untouched.

## Review and scope rulings

A fresh code reviewer identified native-session ordering and definer-view isolation issues. Both were corrected and verified with focused regressions. Native Supabase remains live-unverified, so the local preview explicitly simulates it and real enablement remains gated. Native session checks replace the earlier speculative custom session registry for this milestone; if deployed-provider behavior does not support that contract, stop and review an alternative rather than silently building a new token system.

Do not expand into staff, allocation, attendance, notifications beyond owner invitation, or finance before this local milestone is reviewed.
