# Vendor sign-in: Owner / Staff selector

Implemented 2026-11-24. This replaces the combined Email or phone field that previously contained +91 before the user chose how to sign in.

## Current behavior

- **Owner** is selected on a fresh page. Its email field is empty and accepts an email address; password remains a separate field.
- **Staff** shows separate Country code and Phone number fields. Country code starts at **+91 (India)**; the number field starts empty. Country code is editable for other countries.
- Staff enters the local number without repeating the country code. The client combines the two fields into the existing E.164 identifier for the existing staff-login endpoint.
- Switching Owner/Staff clears password and errors. Non-secret identity fields remain available while switching within the same visit; a fresh page resets Owner, empty identities and India default.
- Controls are disabled during submission to prevent an in-flight login being switched to the other mode.
- Owner has the existing Forgot password link. Staff is directed to the vendor owner for reset; no staff self-service recovery was introduced.
- The existing Employee sign-in link, shared branding, home logo and role-based session routing remain.

## Scope and files

Updated `frontend/src/features/vendorPlatform/Views.jsx` for presentation/field handling only. Added `frontend/tests/vendor-platform/login-selector.spec.js`; updated existing owner/staff login locators/helpers and shared layout rendering assertions.

No backend authentication contract, permissions, staff lifecycle, schema, production configuration, SMS/notification, cron or mobile changes. The selector chooses how credentials are entered; the backend remains authoritative for the actual owner/staff membership. Real Supabase phone/password behavior remains unverified and gated off as documented in M1.

## Validation

- Observed the selector test fail before adding Owner/Staff controls, then pass.
- Two targeted browser journeys pass: selector/clearing/default+alternate country-code routing, and M1 owner create → staff first change → fresh login → owner reset/deactivation.
- Additional selector recheck verifies fresh mobile defaults and no horizontal overflow.
- Two shared login render checks pass. Production web build passes, with existing bundle-size/Browserslist warnings; `git diff --check` passes.
- Desktop Owner and mobile Staff views visually inspected. The complete browser/backend suites were not rerun for this presentation-only change; previous M1 results remain in its report.

All browser verification used local simulated identities or mocked login errors. Existing local preview data was preserved; no backend restart or real account/provider action was needed.

Review at http://127.0.0.1:5190/app/vendor/login. Refresh an already-open page to reset the form to the new Owner default. M1 demo credentials and remaining native-provider gates are in `docs/vendor-platform-staff-milestone-1.md`.

## Next milestone

M2: explicit staff scanning permissions and service assignments. Scanning and count comparison remain later milestones; neither was started by this UI change.
