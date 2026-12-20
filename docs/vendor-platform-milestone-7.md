# Vendor milestone 7 — owner recovery and approved native sessions

2026-11-23. Code implemented with local mocked/provider-simulated and disposable SQL checks. User explicitly deferred real Supabase verification to end-to-end testing. No production accounts/auth settings, real recovery emails, migrations, cron configuration or deployment were changed.

## Implemented contract

Supabase continues managing passwords, access/refresh tokens and native session IDs. The additional backend authorisation layer stores only native session_id, owner_id and credential generation; it issues no custom authentication/refresh token and stores no plaintext password.

1. A password login obtains a credential-generation ticket **before** native authentication. Only the verified matching owner/session can be admitted against that unchanged generation and a ready account.
2. Native recovery sessions and direct native password-login sessions receive no automatic vendor approval. Owner context and guarded write commands require an approved native session while SQL policy is enabled.
3. Recovery request uses a generic accepted response, sends a native single-use recovery proof only for an eligible owner, and blocks misconfigured policy before issuing/consuming a link. Existing public auth rate limits remain.
4. Verified recovery begins a pending operation, increments generation and removes all prior approvals. Native global sign-out runs before password mutation. The backend stages a server-owned app_metadata operation marker, then updates the native password with the same marker.
5. A draft auth.users password-change trigger increments generation and deletes approvals. It records a completion receipt for exactly one tagged write matching the current pending operation. Direct/untagged, repeated or abandoned writes hold the account in needs_recovery; stale completion cannot restore access.
6. Completion requires the matching pending nonce **and** its one password-write receipt at the current generation. It never activates a profile or admits a session. The owner must sign in again with the new password.
7. Partial native/DB failure remains held. There is no automatic stale-lock timeout, plaintext retry persistence or silent role conversion.
8. Explicit application logout deletes the server approval before native local sign-out and sensitive-cache clearing. Native session deletion also cascades its approval. Native refresh is expected to retain session_id; this remains a live verification gate.

The operation marker is non-secret server-owned metadata, not an authentication grant. It is not accepted from reset request bodies. Supabase's [admin API supports app_metadata updates](https://supabase.com/docs/reference/javascript/auth-admin-updateuserbyid), and its [user model merges supplied app_metadata fields](https://github.com/supabase/auth/blob/master/internal/models/user.go). The implementation stages the marker before changing the password; actual project update/trigger ordering and metadata preservation still require live E2E verification.

## Guarded paths and admin handling

`vendor_owner_context` requires approved generation/session when policy is on. `/me`, owner service reads and owner actions use that context. Count-response and fulfilment RPCs now recheck approval/native session under transaction locks; original unguarded implementations are no longer executable by service_role. Existing restrictive RLS and legacy-route denial for platform identities remain. Ordinary employee/legacy vendor behaviour stays outside the new policy.

Admin directory exposes **Owner recovery status** for active owners. Admin/leadership can inspect the last 20 safe authentication events and explicitly restart a pending/held recovery with a reason and identity-review checkbox. Restart appends audit, increments generation, removes approvals and sets needs_recovery; it does not reset a password, reactivate an owner, or grant access. The owner then requests a new recovery link. Late abandoned writes remain blocked through receipt/generation checks. Audit rows are append-only.

Endpoints:

- Existing public POST `/api/auth/vendor-platform/forgot-password` and `/reset-password`: default off, guard required.
- Authenticated POST `/api/vendor-platform/logout`: remove this owner's session approval before native logout.
- Admin GET `/api/vendor-platform/admin/vendors/:id/recovery`: safe phase/audit view.
- Admin POST `/api/vendor-platform/admin/vendors/:id/recovery/restart`: `{reason, identity_verified:true}`; existing admin MFA policy applies.

The admin checkbox records an assertion, not proof of identity. Operational identity-verification, incident review and escalation procedures remain launch gates. Do not use SQL policy disablement or profile activation as a recovery workaround.

## Prepared migration and default-off rollout

`0067_vendor_owner_session_security.sql` requires 0061/0062/0064 and adds:

- `vendor_auth_policy` (default disabled), credential generations/phases, native-session approval rows, immutable authentication audit.
- Native encrypted-password-change trigger and exactly-one operation receipt.
- Login/admission/logout/recovery/admin command functions with service-only permissions.
- Guarded owner context and response/fulfilment wrappers; direct clients cannot execute admission or repair commands.

The old `backend/spikes/vendor-owner-recovery.experimental.sql` is retained for historical tests, explicitly superseded, and **must not be applied**. Never apply both recovery designs.

Application flags remain false unless explicitly configured:

- `VENDOR_OWNER_SESSION_GUARD_ENABLED`
- `VENDOR_OWNER_RECOVERY_ENABLED` (requires the guard flag)

SQL `vendor_auth_policy.enabled` also defaults false. Merely applying 0067 does not enable the guard or recovery. Mismatched guard/policy configuration blocks protected recovery work; no unusable recovery proof is issued. Eventually enabling the policy invalidates previously unapproved owner sessions and requires a fresh password login. Coordinate application flags and policy as one reviewed rollout; no automatic enablement/migration occurred here. Existing cron/email scheduling is untouched.

## Live E2E release gates — deliberately NOT verified

Recovery must remain disabled in production until an explicitly authorised live procedure establishes:

- Project permissions allow the draft auth.users trigger and native-session FK/locks; provider schema/column types match. Auth-managed schema compatibility is a release gate, not an assumption to bypass if migration fails.
- Admin metadata staging/merge and password update ordering produce exactly one valid receipt without removing roles/platform flags or affecting employees.
- Recovery proof expiration/single-use behaviour, recovery-session identity, and direct native password/login calls cannot obtain vendor approval.
- Fresh password login, password reset/login races, refresh keeping session_id, global/local sign-out, native row deletion/cascade and retained access-token rejection work in that project.
- Concurrent native auth updates and DB write locks fail safely without unacceptable deadlocks; count-response/fulfilment cannot commit after completed revocation.
- Interrupted and late native writes, admin restart, link reuse, deactivation and employee MFA/legacy-route compatibility behave as modelled.
- Real recovery delivery, approved redirect URLs, password strength, recovery/session lifetimes, monitoring and manual identity checks are approved.

Mock/PGlite success is evidence for the application model only. If managed-provider behaviour differs, update the design before enabling; do not silently relax the restrictions. No test project or live account was created.

## Local review / tests

http://127.0.0.1:5190/app/ → Vendor access → Forgot password. Invite/activate a fictional owner through http://127.0.0.1:5190/ first; recovery links appear in Local email inbox. Only fictional local capture is enabled. Recovery strips the proof from browser history, collects/clears password inputs and requires a fresh login. Admin directory provides recovery status. All local data disappears on API restart.

Local API loads the same guarded SQL into in-memory PGlite and simulates native users/sessions/password updates; it does not load Supabase/Graph settings. Start with `node backend/local/vendor-milestone.mjs`; frontend uses its existing `vite.vendor-local.config.js` on loopback5190. Provider event ordering is simulated rather than established by this demo.

Validation evidence is recorded after final checks. No new dependency, commit, deployment, remote migration, live account/reset or real message was made. Existing uncommitted work and lockfile changes were preserved. Disposable SQL instances close after tests; preview servers remain available.


Final verification: 14 focused recovery/session tests pass (SQL, operation-tag adapter and policy mismatch); 11 browser journeys pass including simulated recovery/fresh login/old session rejection/logout/mode switching and prior milestones; production web build passes with existing warnings. Full backend: 302 total / 293 pass / nine unchanged baseline failures. `git diff --check` passes. Code review identified a delayed abandoned-write case; operation receipt/generation binding fixes it and has a red/green regression. Fresh correctness re-review found no further important issue. These are local/model results, not live Supabase evidence.


Files changed: prepared 0067; nativeAuth.js, repository.js, service.js, router.js and server flags; allocation service/repository session parameter; frontend vendor client/logout, new RecoveryAdmin.jsx and directory integration; local SQL/native simulation; new vendorSessionSecurity.test.js, updated recovery unit fixture and allocation browser admin-status assertions; design/plan/checklist/handover docs. Old experimental SQL received a superseded banner only and remains outside migrations. No cron files/schedules or mobile source changed. Temporary logs and ignored screenshots are test artifacts; no test database or fictional account exists in production.
