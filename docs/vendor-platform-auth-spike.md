# Vendor authentication spike — mock/static findings

Date: 2026-11-23 (IST). Scope: isolated authentication spike only; no full vendor feature authorized. Live provider checks were deferred by the user during this chat. This is not a release acceptance report.

## Environment and safety

Existing configuration points to remote Supabase projects without verified development status. The user confirmed there is no separate test project and instructed us to skip live authentication. No remote Supabase requests, account creation, password resets, auth setting changes, migrations or notifications were performed. No application server was started with production credentials.

Docker was initially unavailable in the sandbox; Docker Desktop was started with local permission, but the live attempt was stopped before any container/image/project/account was created. Supabase CLI 3.2.0 was downloaded into a temporary npm cache, then removed. Local Docker inventory showed no running containers. Cleanup command reported Docker Desktop not running. No dependency or lockfile changes were needed.

## Evidence levels

- **Mock transport:** existing installed `@supabase/auth-js` 2.105.4 serializes requests correctly against an in-memory fetch fixture. This cannot establish server acceptance, provider configuration, SMS delivery behavior, ban semantics or revocation.
- **Existing application handlers:** injected provider/profile responses exercise current middleware and auth router directly. These expose existing behavior; no new auth/session implementation was introduced.
- **In-memory SQL:** PGlite executes the existing migration 0057 trigger functions on a minimal synthetic schema. This checks that trigger's behavior, not GoTrue or the complete database migration chain. The in-memory database is closed after the test.
- **Source inspection:** mobile provider/navigation/logout and legacy authorization reviewed. No device or UI mode-switch test was run.

Passing characterization tests deliberately demonstrate some unsafe current behavior. A test named `GAP` passing is evidence of a gap, not acceptance of the desired requirement.

## Requested verification results

| Requirement | Observed result | Status against desired v1 |
|---|---|---|
| Phone/password creation and login without SMS | SDK sends admin create with phone/password/phone_confirm and password grant with phone; no OTP endpoint is called by the SDK fixture. Current trigger accepts synthetic phone-only vendor rows, stores empty email. | Mock/SQL contract passes; live account/login/no-SMS behavior **unverified**. Existing email-only vendor login rejects phone-only input. |
| Mandatory first password change | Current middleware ignores first-password metadata; current vendor login returns ordinary tokens without a restricted scope. | **Gap reproduced**, not implemented. A UI prompt or metadata alone is insufficient. |
| Owner resets staff; old credentials/sessions rejected | SDK exposes admin password update. Existing app has no owner/staff membership-reset workflow. Middleware has no independent credential-version/current-session check beyond provider getUser and active profile. | **Not implemented / live unverified**. Mocking password rejection would only restate an assumption, so it is not reported as a pass. |
| Immediate denial after deactivation | Same simulated token is admitted while profile active and denied with 403 on next request after profile becomes inactive. | **Pass for current profile check with mocked provider**. Membership/business deactivation, direct RLS/storage paths, races and live bans remain unverified. |
| Refresh/logout/mode switch | SDK emits native refresh grant and session-local logout. Mobile logout clears existing main/Snackify tokens, but external Vendor mode/provider does not exist; root still requires main user. | Transport passes; live refresh/revocation and end-to-end Employee/Vendor switching **unverified / not implemented**. Late-response, persisted-cache and device behavior not tested. |
| Employee/legacy vendor compatibility | Confirmed owner email/password and rejection of inactive/unconfirmed owners pass injected-handler checks. Existing meal-check-in mocked route suite passes. Employee utility test script passes. | Partial regression evidence only. Legacy guards permit unscoped resources and do not enforce first-password/session restrictions. Existing baseline failures remain. |

## Commands and observed results

From repository root:

`node --test --test-reporter=spec backend/spikes/vendor-auth/*.test.mjs`

Result: **15 tests passed, 0 failed**. Includes six boundary checks plus their parent test, four existing-handler tests, three SDK transport checks and one in-memory SQL test. No production modules were modified.

`node --check backend/spikes/vendor-auth/provider-probe.mjs`

Result: syntax passes. Executing without explicit disposable localhost configuration exits **2 / BLOCKED** before network access. This optional live probe is retained for a future separately authorized local run; it was never run against a provider. It is not a session infrastructure implementation. It does not prove owner authorization or mobile switching even if run in future.

From `backend`:

`node --test --test-reporter=spec tests/auth.test.js tests/admin.test.js tests/mealCheckinService.test.js`

Result: **90 passed / 7 failed / 97 tests** before product changes (none were made). Five vendor onboarding admin tests encounter incomplete mocked admin `listUsers` support; one admin URL expectation differs (`localhost` expected, configured default URL returned); one auth non-company-domain test returns 500 instead of expected 403. These were not repaired as part of the isolated spike. See existing test names/locations in `auth.test.js` and `admin.test.js`; do not label the baseline clean.

`DOTENV_CONFIG_PATH=/dev/null SUPABASE_URL=http://127.0.0.1:1 SUPABASE_SERVICE_ROLE_KEY=spike-no-network SUPABASE_ANON_KEY=spike-no-network node --test --test-reporter=spec tests/mealCheckinRoute.test.js`

Result: **4 passed / 0 failed** with permitted local listening and mocked persistence. Initial sandbox-only attempt failed with four `listen EPERM` hook failures; the isolated rerun resolved that environmental restriction. No real Supabase persistence is implied.

From mobile repository: `npm test` exited **0**; all seven commands passed (incentives, themes, runtime configuration, auth form, billing/payment helper, request lanes and store demo). This script does not include full employee sign-in, native camera, secure credential storage or vendor navigation coverage.

## Native capabilities and design recommendations

1. **Keep native Supabase identity/password/refresh first.** Admin `createUser` supports phone confirmation and password; the SDK can send these without invoking an OTP endpoint. Admin confirmation is not proof of phone ownership. Live feasibility with this project's provider settings remains a gate. [Admin createUser](https://supabase.com/docs/reference/javascript/auth-admin-createuser), [phone sign-in](https://supabase.com/docs/guides/auth/phone-login).
2. **Do not build the proposed opaque-refresh/encrypted-upstream registry yet.** Supabase documents session IDs and checking `auth.sessions` for current validity. Test whether a backend-only session-existence query plus server-owned first-password/reset/access state can meet immediate denial while retaining native refresh/logout. If adequate, this avoids duplicating token rotation and storing encrypted upstream refresh credentials. Exact service-side RPC/RLS access must be designed and verified; do not expose auth tables to clients. [Sessions](https://supabase.com/docs/guides/auth/sessions).
3. **Some application authorization state is still required.** Native passwords do not define our owner-to-staff permissions, one active membership, first-password restriction, vendor deactivation, reset-pending workflow or history. Enforce these on every external-capable endpoint and applicable direct storage/database path. A small backend access-state table may suffice; it is distinct from replacing the provider session system.
4. **Never infer immediate JWT invalidation from logout/reset.** Supabase states issued access tokens remain valid until expiry after sign-out. `getUser` behavior, native session removal and refresh invalidation after reset/ban need direct verification. Until then, keep explicit current-session/account-state checks as a requirement, with fail-closed reset handling. [Sign out](https://supabase.com/docs/reference/javascript/auth-signout).
5. **First-password scope must be backend-enforced.** Use server-controlled state and restrict legacy endpoints too; user-editable metadata and hidden navigation do not enforce it. Owner reset requires verified owner membership and same-vendor staff ownership, not direct client admin API access.
6. **Keep the email-only legacy login for existing owners; add explicit external staff contract later.** Do not pass staff through employee/guest bootstrap. Remove the three-person vendor cap deliberately when the membership model is implemented; change phone-only profile email from empty string to nullable with identity conflict rules. Preserve old profile IDs/history.
7. **Vendor mode remains separate future work.** Gate main providers, workspace bootstrap, notification/polling side effects and deep links. Test late async results after logout, offline local cleanup, secure refresh storage, relaunch and mode-switch identity isolation. Static inspection alone cannot certify these.

The full design's custom registry is now an **unvalidated candidate**, not a required build choice. Choose native session verification versus a custom registry only after a safe live check establishes the missing semantics. Any custom session infrastructure must be explained and reviewed before being built.

## Files and cleanup

Added only isolated spike files under `backend/spikes/vendor-auth/` and this report; added short evidence pointers to the existing design, plan and checklist. No application runtime import, package script, dependency, migration or mobile code was changed. Existing uncommitted lockfile changes and draft documents were preserved. Nothing committed or deployed.

All mock state is process-local; SQL fixture data is in-memory and closed. No provider users existed to delete. The abandoned CLI cache and temporary local test logs were removed after capturing results here; Docker cleanup was attempted as described above. The opt-in provider probe remains inert unless explicitly invoked with disposable localhost credentials and confirmation; it refuses remote URLs and redirects.

Remaining blockers: a separately authorized live environment/check for no-SMS login, reset/ban/getUser/session/refresh semantics; backend first-password/reset/membership policy not built; native mode switching not built; existing regression failures; and the operational/security launch gates in the design. User's instruction to proceed with mock/static work does not establish live-auth feasibility or approve production changes.
