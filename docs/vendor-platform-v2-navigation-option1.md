# V2 navigation — Option 1 completion

8 December 2026. Applied the user-approved grouped top navigation to all v2 pages and seven role types. V1, existing routes, backend permissions, database and authentication contracts remain unchanged. No Git commit, dependency installation, migration, production data/configuration or notification change.

## Review locally

Use the existing populated preview: http://127.0.0.1:5195/.

Owner/staff login: http://127.0.0.1:5195/app/vendor/login. Company-role login: http://127.0.0.1:5195/local-role-login. After sign-in, open http://127.0.0.1:5195/app/v2. Existing login destinations intentionally remain baseline screens; refresh a v2 page to see the updated header.

Example owner view: http://127.0.0.1:5195/app/v2/vendor?from=2099-11-25&to=2099-11-25.

Example company view: http://127.0.0.1:5195/app/v2/vendors?from=2099-11-25&to=2099-11-25.

Use existing fictional credentials and dates from [the complete review guide](vendor-platform-v2-complete-review.md). The previous 5190/4011 preview was not reset. Screenshot capture only signed into fictional accounts and read pages; no service/scan/invoice/payment was changed for these new images.

## What changed

| Before | After | Why |
| --- | --- | --- |
| Branding and links occupied separate rows; occasional actions had equal weight. | One desktop row with visible daily links and grouped secondary pages. | More room for work and fewer competing choices. |
| Always-visible sign out, separate name and comparison link. | Avatar/name/role opens account details, permitted account actions, Preview tools and sign out. | Matches the main Snackify interaction pattern. |
| Many flat owner/admin destinations. | Finance, Operations and Setup dropdowns where relevant. | Organises related tasks without hiding daily work. |
| Child routes had limited parent selection. | Selected child and its dropdown group are highlighted; scanner does not also select Services. | Clear location inside the workspace. |
| Mobile navigation was inconsistent between staff and other roles. | One compact role-aware menu with expandable groups and a separate account menu. | Predictable on phones; no hover requirement. |
| Some internal pages repeated a main Back to Snackify link under the header. | Root/home back links are omitted from the page body; internal return remains in account menu. | Avoid duplicate navigation. Task-specific back links remain. |

## Menus by role

| Role | Direct links | Dropdowns |
| --- | --- | --- |
| Company admin / leadership | My work, Daily meals | Operations: Deliveries, Office scanning, Scan comparison. Finance: Invoices, Payments. Setup: Businesses, Weekly setup. |
| Vendor owner | My work, Services, Scan meals, Staff, Feedback | Finance: Invoices, Statement. |
| Vendor staff | My work, Scan meals | No extra daily groups. Password change is in the account menu. |
| Office staff | My work, Scan meals, Scan comparison, Deliveries | None needed. |
| Facility manager | My work, Deliveries | None needed. |
| Finance | My work, Invoices, Payments | None needed. |

Menus are filtered through existing role/feature availability. Disabled owner features do not acquire links. Full staff access is required for staff work links. Existing comparison routes and service-specific comparison links remain available under existing permissions; owner/staff top-level scanning remains a direct daily action.

## Account and interaction behaviour

- Shows name, email when available, and actual role. No fabricated staff email or balance badge.
- Staff: Change password opens the existing baseline password page.
- Company roles: Back to Snackify returns through the existing app root.
- Preview tools: Open current version retains the corresponding baseline route/query. Both versions share the same session and records.
- Sign out uses the existing callback. Repeated activation is guarded, pending state stays visible, failure appears once, and retry remains available. The pending button uses aria-disabled plus the synchronous request guard so it does not lose keyboard focus when its label changes.
- One dropdown/account panel opens at a time. Outside pointer click, route/query/identity changes and responsive breakpoint changes close panels.
- Enter/Space use normal buttons. ArrowDown opens a dropdown and focuses its first link. Tab/Shift+Tab follow normal links. Escape closes the active disclosure and returns focus to its trigger; leaving the header with keyboard focus dismisses disclosures without trapping focus.
- At 1120px and below, navigation moves into the Menu disclosure. Mobile groups expand within it. Opening account closes navigation. At 320px and 390px, checked layouts have no document-level horizontal overflow.
- No Settings, Support, wallet or new account-management pages were added.

## Files

New: `v2/Header.jsx`, `v2/navigation.css`, `v2/navigationPolicy.js`, `v2-navigation.spec.js`, `v2-navigation-policy.test.mjs`.

Modified: v2 Frame to use the new header; v2 Pages/WorkspacePages to let Frame own logout error presentation once; existing v2 browser tests now open the account dropdown before comparison/signout, and Setup before Businesses.

Actual screenshots: `docs/assets/vendor-v2-navigation-option1/`: seven role header captures, admin desktop account/setup and owner mobile navigation/account. These are implemented-app screenshots. The earlier navigation choices remain design mockups; the comparison gallery has since been refreshed with all 30 latest V2 captures; the earlier gallery is archived under before-option1. The gallery manifest and capture-verification.json record unchanged V1 hashes and unchanged fictional business data.

## Preservation and evidence

Pre-edit snapshot (six source files with verified SHA256 copies): `/Users/kodamsai2gmail.com/.codex/visualizations/2026/11/23/01a20706-6215-7893-af6f-e4f1ee4a793e/vendor-v2-before-option1-2026-12-08/`.

Compared snapshot hashes: baseline VendorNavigation.jsx, navigationPolicy.js, vendor.css and App.jsx unchanged by this task. Earlier source snapshots remain available. No baseline route registration changed in this task.

- Pure policy/context tests: **8 passed** (five new navigation tests plus three existing v2 policy tests). New policy import failed before implementation, then passed.
- Complete simulated Playwright suite: **24 passed in 39.5 seconds** on disposable 4014/5194, including all prior owner/staff/office/admin/finance journeys.
- New browser coverage: exact menus/account actions for seven roles; capability policy; active group/child context; one-open/outside/Escape/ArrowDown; phone nested groups and 320/390px fit; signout failure/pending/retry; Tab and Shift+Tab focus leave.
- Frontend build passed. Existing Browserslist/large-chunk warnings remain.
- Independent read-only review found a keyboard focus-leave gap. A browser regression failed first, then passed after focus-leave handling. Pending logout initially lost focus due native disabling; kept focus with aria-disabled plus the existing synchronous request guard. The final full suite includes both cases.
- Actual desktop/mobile screenshots visually inspected; scoped CSS leaves v1 unaffected.

## Decisions and limitations retained

The brand returns to the role home (nonstaff home resets the working date/month, as before). Section links retain validated date/month context and discard selected-record IDs when switching sections. Task-specific service/invoice links keep their existing record context.

This is a navigation change, not an authentication rollout. Native Supabase, migrations/redesigned schema, real Storage, device camera acceptance, notification scheduling and invoice-generation decisions remain as previously documented. The official-invoice flow still uses vendor-provided upload. No current backend permission was broadened by hiding or showing a menu.
