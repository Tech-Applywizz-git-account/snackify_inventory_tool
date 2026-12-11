# Grouped header trial

User selected the Grouped menus mockup and authorized trying it in the app, with exact restoration if rejected. Keep the header-only layout; do not touch backend/access rules. An exact pre-trial Layout.jsx snapshot is saved in the thread's visualization directory under navigation-rollback/Layout.jsx.before.

- [x] Add regression browser tests: role-based routes, grouped navigation, active group, mobile no-overflow, profile actions and Escape/click-outside close.
- [x] Implement HeaderNavigation.jsx using existing allowed route list and callbacks. Dashboard direct; Meals, Operations, Finance, Reports and Admin grouped; Settings/account actions in profile menu. Keep wallet balance and masked card available. Use disclosure semantics and native links. Tablet/phone uses header menu with accordion groups.
- [x] Replace only Layout header markup, preserve all existing navByRole arrays, refresh behavior, main/footer/modal and impersonation/sign-out handlers. Rename Attendance PDFs label to Attendance Reports.
- [x] Run browser tests, frontend build and targeted lint; inspect desktop/mobile screenshots; independent review. Leave changes local, no deployment or DB calls.

Rollback: restore saved Layout.jsx snapshot byte-for-byte; remove the new header component. This avoids rolling back any unrelated prior features.


Verification: 6/6 header-specific browser tests and 15/15 total frontend browser tests pass. Frontend production build passes. New component passes targeted Biome checks; git diff --check passes. Desktop1440 and mobile320 screenshots inspected. Independent review found no material issues. Exact role route arrays and role display labels were compared against the snapshot and remain unchanged. Backend/database/access rules were not modified for this trial. Support, review, card, wallet and sign-out remain reachable through the account menu. No deployment performed.

Restore snapshot: /Users/kodamsai2gmail.com/.codex/visualizations/2026/11/19/01a1f298-5bf8-77a1-88af-dddeebd954a3/navigation-rollback/Layout.jsx.before
Restore destination: frontend/src/components/Layout.jsx
After restoring that snapshot, HeaderNavigation.jsx is unused and can be removed together with its navigation-only test fixtures. Leave unrelated reporting/admin changes intact.
