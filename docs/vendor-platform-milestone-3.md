# Vendor milestone 3 — web entry and session switching

2026-11-23. Local implementation only; production untouched.

## Delivered

The actual application's base URL offers Employee and Vendor access when signed out. Existing employee sessions retain their existing role landing and MFA checks; platform owners restore directly to their own business. `/access` explicitly opens the chooser. Selecting either mode signs out the current native session, removes the impersonation return ticket and unsubscribes this browser's push subscription before navigation. Native SDK session storage is cleared by native sign-out. React profile hydration now rejects stale responses after identity changes, and bootstrap completes its loading state. Platform accounts skip employee push auto-subscription.

The existing employee `/login` and legacy `/vendor/meal-check-in` routes remain. Opening employee login with a platform session first signs it out. Owners get a Switch access link. Owner API session denial clears only the session that made the denied request, rather than a subsequent user's session.

## Local review

- Actual web entry: http://127.0.0.1:5190/app/
- Administrator/invitation review hub: http://127.0.0.1:5190/
- Fictional admin: `admin@example.com` / `LocalAdmin123!`.
- Invite a fictional `@example.com` owner through the review hub, open its captured invitation in Local email inbox and choose a password. Use that owner at the actual web entry.
- The `/app` prefix is only the development harness mounting the actual App/provider/router. The built application's entry is `/`.

Start the API with `node backend/local/vendor-milestone.mjs` from repository root, and Vite with `npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5190 --strictPort` from frontend. The harness never loads production env, sends mail or calls Supabase. Memory data resets when the API restarts.

## Recovery experiment — BLOCKED for release

Recovery UI and an experimental reset service are exercised only against the local provider simulation. The deployed server's public recovery endpoints return FEATURE_DISABLED unconditionally through the default router configuration. No environment flag enables them and the deployed service has no recovery-email sender. Clicking Forgot password reports unavailability and refers the owner to an administrator.

The experiment uses native recovery proof, a generic request response, a database pending lock, global native sign-out before password mutation and matching-operation completion. Interrupted mutation stays locked and never reactivates a profile. Local tests pass for that proposed sequence. **These tests do not establish a safe native recovery design.**

Review found two unresolved requirements:

1. A native recovery proof may be exchanged directly through public Supabase APIs for a normal session, bypassing the application lock/password-change/fresh-login sequence. Native password update can similarly bypass server-controlled revocation. The application must enforce the recovery boundary at the provider/session authorization layer. Verify actual provider behavior safely before selecting a remedy.
2. An old request authorized before recovery may reach a response transaction after recovery completes. A temporary pending lock alone is insufficient. Validate the session inside the write transaction and serialize against revocation, with concurrency tests.

The experimental SQL is deliberately **outside the migrations directory**, at `backend/spikes/vendor-owner-recovery.experimental.sql`. Do not apply it. No custom token, refresh, session-admission infrastructure or provider hook was built. Such a change needs an explained design decision before implementation. An audited operator repair procedure and recovery/session lifetimes remain configurable launch gates.

## Verification and rollout

- 10 browser journeys exercise actual App entry, employee form navigation, owner restoration, explicit switching, direct employee login, legacy route guard, existing invitations/allocation and simulated recovery.
- Six recovery/service/SQL/gate tests pass, including rejection of recovery endpoints by default without provider calls. SQL checks run in disposable in-memory PGlite.
- Full backend: 273 tests, 264 passed, nine existing baseline failures (same names as milestone 1). Dummy loopback Supabase configuration, dotenv disabled.
- Web production build passes; existing bundle-size/Browserslist warnings remain.

This entry/session milestone adds **no deployable database migration**. Previously prepared 0061/0062 still require explicit production review/backup/approval before applying, in order, before enabling their dependent APIs. Do not wait for every future feature to review an isolated migration, but do not apply unreviewed drafts simply to remove the feature-disabled banner.

No remote account creation/reset, notifications, production data/auth settings, migration application, mobile edits, commit or deployment occurred. Existing uncommitted changes were preserved. Staff phone/password auth, native refresh/logout/global-revocation semantics and full employee MFA remain UNVERIFIED live. The local harness simulates identities and is not a staging environment.
