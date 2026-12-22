# Vendor workspace navigation — 2026-11-24

Approved UI update: one Vendors entry in main Snackify opens the internal Vendor overview (`/vendors`). A consistent vendor header and section navigation replace disconnected pages. Existing API rules, direct routes and data workflows remain unchanged.

## What changed

- Main Snackify consolidates vendor businesses/allocation/deliveries/invoices/payments into one **Vendors** entry on desktop and mobile. The existing legacy meal check-in link remains part of the employee meals workflow.
- Internal default view is **Vendor overview** with shortcuts and guidance. No fabricated metrics or new aggregate API were introduced.
- Vendor section navigation highlights the current page. Mobile has an explicit navigation toggle; route changes close it, and Escape returns keyboard focus to the toggle.
- Removed the redundant logo suffix (Operations/Administration/Vendor portal) and **Switch access** from the vendor header.
- Account disclosure shows current name/email/role with Sign out. External owners have no employee settings or employee-return link.
- Internal **← Back to Snackify** is a navigation action; it preserves the employee session. The local preview returns to its review home, while the actual app returns through its existing role home. It does not switch identities or create dual employee/vendor membership.
- Owner default remains their existing business dashboard, now with shared Overview/Services/Invoices/Statement navigation and existing business shortcuts.
- Existing deep links remain supported. Navigation visibility is not authorization: Protected routes and server-side API/session/vendor checks remain authoritative.

## Role visibility

| Identity | Vendor sections |
|---|---|
| Admin / leadership | Overview, Businesses, Allocation & counts, Deliveries, Invoices, Payments |
| Finance | Overview, Invoices, Payments |
| Facility manager / office boy | Overview, Deliveries |
| External active owner | Own Overview, Services, Invoices, Statement |
| Other employee roles | No new vendor management entry |

Production identity comes from the existing AuthProvider/session and employee profile. Owners are identified using the existing platform-owner session marker. Shared display components do not start extra Supabase subscriptions. The simulated preview hydrates its session identity from the existing checked local endpoint after login; saved claims are revalidated on reload.

## Review locally

Open http://127.0.0.1:5190/vendor-local.html?next=%2Fvendors and sign in with the fictional administrator `admin@example.com` / `LocalAdmin123!`.

Try Overview → Deliveries → Invoices → Payments; open the account menu; resize to mobile and open navigation; use Back to Snackify and return without signing in again. External owners use `/vendor/login`; their business dashboard has the owner-only navigation. Preview accounts/data are disposable and reset on local API restart.

Actual application route: http://localhost:5173/vendors, using an existing authorised internal employee account. Do not use fictional preview credentials there. Existing feature-disabled messages remain until the separately reviewed backend migration/configuration rollout; this UI update does not enable vendor APIs.

## Scope and changed files

New navigation policy, shared header/context, Auth-connected provider and Overview components under frontend/src/features/vendorPlatform. Updated VendorFrame, Pages/App routes, Layout/HeaderNavigation, vendor styles and isolated local adapter. Added role-policy/browser tests and updated old logout/back/navigation assertions to match the new design. Plan: docs/superpowers/plans/2026-11-24-vendor-navigation.md.

No SQL, production configuration/data/authentication, cron scheduling, external notifications, mobile code, package dependencies, commits or deployments changed in this UI task. Existing uncommitted changes were preserved. No migration is needed for navigation. Provider authentication/storage checks from prior milestones remain unverified; the UI does not resolve those rollout gates.

Disposable test databases and browser sessions close. The loopback preview remains available. Generated screenshots are ignored local test artifacts containing fictional data.

## Verification

- 17 local browser journeys pass, including the existing counts/delivery/invoice/payment/recovery/owner flows, new role-limited actual-app overviews, main-navigation consolidation, account disclosure, session-preserving return and mobile width.
- Navigation policy and environment-bootstrap regression checks both pass. No real account sign-in was performed in this UI task.
- Production web build passes with existing Browserslist and bundle-size warnings. The auth provider is separate from lazy page imports to preserve code splitting.
- Fresh review findings (stale test locator and mobile keyboard focus) fixed and re-reviewed with no remaining actionable finding.
- Inspected desktop financial workspace and mobile Overview screenshots. `git diff --check` passes.
- Initial owner preview crash was reproduced with browser errors and fixed by fetching checked session identity after its token-only login response. Full suite passed after the correction.

The broader backend suite was not rerun for this frontend navigation change; prior milestone backend baseline failures remain documented separately.

## Next

Continue the agreed full web end-to-end review, resolve defects and prepare the exact migration/configuration rollout checklist. Actual Supabase checks and production migration application require separate authorisation. Mobile remains last, after web review and confirmation.
