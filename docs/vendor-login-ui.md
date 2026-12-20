# Employee / vendor sign-in consistency — 2026-11-24

Both sign-in pages now reuse the existing ApplyWizz dark branded layout, header home link, form card and responsive two-column structure. Employee introductory content remains; vendor introduction describes counts, services, invoices and statements.

- Employee page title: **Employee sign in**. One secondary link after the form: **Are you a vendor? Vendor sign in** → `/vendor/login`.
- Vendor page title: **Vendor sign in**. One secondary link after the form: **Are you an employee? Employee sign in** → `/login`.
- The secondary link stays below the shared form card content during employee multi-step authentication, allowing someone on the wrong sign-in path to recover.
- Vendor email/password, password clearing, invitation guidance and recovery remain. Existing employee multi-step and legacy vendor authentication handlers are unchanged.
- Existing sign-out/cache-clearing mode guards still apply. Signed-in vendor header has no Switch access link. The presentation does not grant employee/vendor dual access.
- The isolated preview's employee link clears its simulated session and opens its actual-app employee adapter; production links use the application's router and existing mode guard.

Files: shared `LoginLayout.jsx`, employee `Login.jsx`, vendor `VendorLogin` in `Views.jsx`, local preview link adapter, updated browser title expectations, and `frontend/tests/login-layout.test.mjs`.

Validation: production web build passes (existing bundle-size/Browserslist warnings); two server-rendered component checks pass for reciprocal route/placement/branding and owner fields/recovery/guidance; fresh read-only review found no actionable issue; `git diff --check` passes. Browser authentication flows were not rerun for this change. No server was started for verification; no accounts, provider configuration, production data, notifications or migrations were changed. Prior uncommitted work preserved.

## Owner / Staff selector update

Vendor login now defaults to Owner with an empty email field. Staff has a separate editable country code (+91 India initially) and empty national phone number; switching clears password/errors. See [selector handover](vendor-login-owner-staff-selector.md). This supersedes the interim combined Email or phone field/+91 prefill; authentication and permissions are unchanged.
