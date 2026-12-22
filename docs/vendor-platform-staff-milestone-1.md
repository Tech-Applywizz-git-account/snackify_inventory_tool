# Staff milestone M1 — local implementation, live provider unverified

Implemented locally on 2026-11-24. Scope: owner-managed staff accounts and authentication restrictions only. Service permissions/assignments, meal scanning and comparison remain M2–M4; mobile remains last. No production SQL, accounts, auth settings, notifications or migrations were changed.

## What works in the local model

- Active owner adds staff by name, explicit international E.164 phone and reason, within their own business. Identity conflicts preserve existing accounts/roles and return an admin-resolvable conflict.
- Staff uses the shared Vendor sign-in page with phone + password. Owner continues using invitation email + password. Employee/legacy vendor flows remain separate.
- Temporary password is generated server-side and displayed once to the owner. It is not stored in application data, audit, request replay, browser storage or the report. Dismiss, navigation or window blur clears the display. If lost, use an audited reset; an exact request replay does not reveal it again.
- First login admits a native session with password-change scope only. Staff must prove the current password, choose a different strong password, then sign in afresh. Before that, owner/services/finance/file operations are denied. Direct native login/refresh does not create a full application admission.
- Owner reset invalidates application session approvals and advances the credential generation before the native password update. Old passwords are rejected in the model after a successful reset; old access and refreshed-session paths remain denied. Ambiguous provider/reset completion stays held.
- Deactivation revokes staff admission. Reactivation requires a new temporary credential/change/fresh login; it never revives the old session.
- Native password changes without the exact pending operation receipt put the account on hold. Late/second/superseded writes cannot complete the wrong operation.
- Database invalidation also covers profile deactivation/role changes, membership removal/reassignment/deactivation and business deactivation. Restoring those fields cannot restore an old staff session. Existing employees and owners do not acquire staff credential state.
- Staff routes allow minimal current context, password change and logout in M1. A fully changed-password staff account has a Staff workspace placeholder; no assignments/scanning/finance/owner administration are exposed yet. Restored sessions resolve the actual membership role before landing/navigation.
- Owner can see staff states, reset, deactivate and reactivate. A failed initial provisioning is visible as a held provisioning reservation, grants no membership/application access, and requires reviewed operator repair. No automatic deletion or unsafe attach of an uncertain native identity.

## Authentication implementation

Supabase remains the password/token/refresh authority. New application admission rows bind native auth.sessions IDs to staff generation, restricted/full scope and an absolute expiry. This extends the existing owner pattern; there is no second token issuer, encrypted provider-refresh store or opaque refresh handle.

The prepared adapter uses admin-created phone identities with explicit phone confirmation and no fabricated email; it then uses native phone/password sign-in. The owner is recorded as having attested the number, with provenance `owner_asserted_no_sms`; that is not proof of phone ownership. Real creation without SMS and actual provider password/session behavior are NOT verified by these fixtures.

The API performs no SMS/email/Telegram operation for staff. Temporary passwords and native tokens never enter application audit/idempotency data. Credential create/reset/change are fail-closed multi-step operations, not falsely represented as an atomic database/provider transaction. Interrupted provisioning/native operations require reviewed repair/reset; no automatic fallback to a ready state.

Default route throttles: staff login10/IP/15 minutes, password change5/actor/15 minutes, shared owner credential mutations10/actor/15 minutes, plus existing backend limits. These values need security/operational approval before activation. The session limit is an absolute application-admission lifetime; sliding idle timeout has not been added. Native session expiry/refresh and any further idle policy remain launch review items.

## Web/API paths

| Path | Purpose |
|---|---|
| `/vendor/login` | Owner email or staff E.164 phone/password |
| `/vendor/staff` | Owner-only staff creation and lifecycle management |
| `/vendor/change-password` | Controlled staff password change |
| `/vendor/staff-home` | Staff account workspace; no operational features yet |
| POST `/api/auth/vendor-platform/staff/login` | Native phone/password proof plus app admission |
| GET/POST `/api/vendor-platform/staff` | Scoped owner list/create |
| POST `/api/vendor-platform/staff/:id/reset` | Owner temporary-password reset |
| POST `/api/vendor-platform/staff/:id/deactivate` | Immediate application revocation |
| POST `/api/vendor-platform/staff/:id/reactivate` | Controlled reset; fresh login still required |
| POST `/api/vendor-platform/staff/change-password` | Current-password proof + controlled mutation |
| GET `/api/vendor-platform/me` | Authoritative minimal owner/staff membership context |
| POST `/api/vendor-platform/logout` | Revoke current admission, then SDK logout |

Financial/lifecycle POSTs require Idempotency-Key; staff mutations use expected_version and reason. Replays return status, never a temporary secret. Permission changes and scanning routes are not added by M1. Direct owner/finance URLs redirect staff to their proper landing; API denial is authoritative.

## Prepared migration and flags

`supabase/migrations/0070_vendor_staff_access.sql` is prepared and UNAPPLIED remotely. Requires reviewed0061/0067 and production's existing profile schema/trigger prerequisites. It adds staff access policy/credentials/admissions/operations/audit; adds an attested phone-only reserved-creation branch while preserving0057's employee/legacy-vendor profile behavior; adds native password and status invalidation triggers. It does not enable its SQL policy or create users. Review actual auth schema/trigger ownership/privileges before any approved rollout.

Runtime staff access stays off unless all deliberate gates pass:

- Existing `VENDOR_PLATFORM_ENABLED`, strict owner-session guard and its reviewed SQL policy/dependencies.
- `VENDOR_STAFF_ENABLED=true` and `VENDOR_STAFF_PROVIDER_VERIFIED=true`. Neither was set in production or env files here. Provider-unverified service is rejected, not treated as tested.
- `vendor_staff_policy.enabled` explicitly enabled only as part of a separately approved rollout; migration default false.
- Required `VENDOR_STAFF_PASSWORD_MIN_LENGTH` integer12–64; uppercase/lowercase/digit and max128 apply. Password-change UI reads the server's minimum.
- Required `VENDOR_STAFF_TEMP_SECONDS` integer60–604800.
- Required `VENDOR_STAFF_SESSION_SECONDS` integer60–86400 (absolute admission lifetime, refreshed native JWTs cannot extend it).

These are supported bounds, not recommended launch values. Confirm actual policy/expiry/rate settings, phone-country/attestation procedures, operator repair and password handoff before enabling. Staff self-service recovery is not exposed in v1; native direct recovery must not bypass the admission guard.

## Live verification still required

Use a separately authorised safe provider test before activation: phone-only admin creation without SMS; actual profile trigger; temporary password restriction; current-password change; metadata-marker/password-write ordering and native trigger receipts; native session IDs/refresh/sign-out; reset/deactivation/legacy status edits rejecting old access/refreshed sessions; unknown direct password/recovery actions; owner and employee compatibility. The provider may revoke or retain native tokens independently; this code's immediate guarantee is rejection of obsolete **application** admissions. Upstream token/refresh revocation semantics remain unverified.

Only production currently exists. This milestone did not use it for tests. Do not treat a mocked native adapter, PGlite concurrency or synthetic browser session as provider proof. No global Auth setting change is authorised. If native capabilities cannot support this contract, review alternatives explicitly before adding any custom authentication infrastructure.

## Local review and cleanup

The isolated local preview uses fictional native identities, in-memory password hashes/session maps and disposable PGlite. It ignores provider env and captures invitations locally, with no real delivery. Owner and staff counts/scanning do not exist in M1. Owner can create a local staff account, read its once-only password, sign out, complete staff change, then revisit owner reset/deactivation.

Review: http://127.0.0.1:5190/app/vendor/login

Fictional owner: `staff-demo-owner@example.com` / `StaffOwnerPassword123!`. Open **Staff** in the vendor navigation. Use a fictional phone such as `+19995550101`, read the temporary password once, dismiss it, sign out and sign in with that phone/password. Complete mandatory change/fresh login. Return as owner to reset/deactivate/reactivate. No pre-generated staff password is saved in this report. The account exists only in the current preview memory.

The loopback-only preview API4011 and frontend5190 remain available for review. Actual employee/backend servers were not used for these tests. Do not paste real passwords or phone numbers into the demo. Preview restart clears all accounts and test passwords. Native simulated application admission expires according to the configured fixture values; it is not a production credential.

Test databases close after each case; generated browser screenshots are ignored and temporary passwords are dismissed before screenshots. Source changes preserve earlier uncommitted work. No dependencies/package-lock edits, commits, deployments, cron/mobile or production modifications were needed.

## Changed files and plan rulings

New prepared0070; staffRepository/Service/Router and native adapter methods; runtime router/server gates; staff client/management/password/workspace views; membership-aware navigation provider and ExternalAccountGate; owner/phone login routing; local native/profile bootstrap; lifecycle/router/native/browser tests and updated login selectors; plan/checklist/report.

Ruling: keep credential orchestration in staffService with native adapter/repository boundaries rather than a redundant staffAuth wrapper; auth lifecycle tests live in vendorStaffLifecycle, native-adapter and router test files. Keep all earlier milestone dependencies in the existing checkout. Administrative repair of uncertain provisioning is an operator launch gate, not a guessed reset or deletion UI. Do not advance M2 until M1 review/demo is complete.

## Final evidence

- 14 focused checks pass: staff lifecycle (including external status invalidation), native-adapter contract, endpoint scope/throttling and login-layout rendering. Existing owner session/recovery tests also passed in the combined26-check run.
- 18 complete local browser journeys pass, covering the new staff lifecycle and existing owner recovery, allocation/dispatch/delivery, invoice/payment and navigation. An additional final staff journey confirms mobile reload restores the correct staff workspace, with one shared header and no owner/finance navigation.
- Full backend:334 tests,325 pass,9 unchanged baseline failures (legacy onboarding mock listUsers omissions, localhost redirect expectation, enrollment status and reminder-time cases documented earlier). No new backend failures.
- Production web build passes with existing Browserslist/bundle-size warnings; `git diff --check` passes.
- Fresh review found credential mutation throttling and out-of-band status restoration risks; both fixed, tested and re-reviewed with no remaining actionable findings. Owner desktop and stable staff mobile screenshots inspected.
- Initial test failures exposed fictional internal trigger-bootstrap order and a null anonymous membership context; fixed. The owner recovery form test remains Email, while login now uses Email or phone. These checks do not modify provider behavior.

All phone/password-without-SMS/provider-session/security settings remain live unverified and default off. No real staff credential, user identity or SMS was used.
