# V2 Vendor businesses: details modal and meal setup

Implemented locally, 9 December 2026.

## What changed

- Each business row offers **View details**. It opens a centred desktop dialog or full-screen mobile dialog, using the existing keyboard/focus handling from weekly setup. Close/Escape returns to the same row and page position.
- The modal shows business name/status, owner name/email, owner access, invitation status, and the selected vendor's current/upcoming weekly meal assignments with their effective dates. Historical/cancelled defaults are excluded. Separate saved Lunch/Dinner defaults stay separate; the summary does not invent a combined assignment.
- Weekly meals load on demand through the existing weekly API. Loading, failure/retry and empty states are explicit; closing the dialog ignores late results. No activity log or new recovery actions were added. Existing directory invitation/resend and Sign-in help remain in place.
- Active businesses have **Set up meals →** in their row and modal. It opens Weekly vendor setup with the vendor preselected in a new form. The weekday, shift, dates, pricing and timings remain reviewable; no record is saved automatically. Missing/inactive vendor targets are rejected rather than replaced with another business.
- The page-level **Weekly setup →** shortcut remains secondary and opens the general list without an unrelated meal-date query.

## Review

Open http://127.0.0.1:5198/january.html and choose Company leadership, then Setup → Businesses. Or, once signed in, open http://127.0.0.1:5198/app/v2/vendor-admin.

1. Select **View details** for Everyday Kitchen; inspect owner/access and January weekly assignments.
2. Close the dialog and verify the same row retains focus.
3. Open it again and select **Set up meals**; verify the vendor is selected but nothing is saved. Cancel edit when finished.
4. Use the page-level **Weekly setup →** to inspect all weekly defaults.
5. On a phone-sized screen, details fill the viewport and actions remain inside the dialog.

## Scope and verification

V2 frontend only; uses existing read APIs and existing weekly-save endpoint. No backend, SQL, production changes or Git commits. V1 remains available. The optional `preserveContext` setting on the V2 Link component defaults to existing behaviour; this page's generic setup shortcut explicitly opts out of date context.

- New browser scenarios first failed on the missing View details action.
- Ten focused checks passed: four business-modal/setup scenarios plus existing sign-in help and weekly dialog scenarios.
- Full V2 browser suite: **40 passed**.
- Frontend production build passed; existing bundle-size/Browserslist warnings remain.
- Mobile screenshot visually inspected. [Mobile](assets/vendor-business-details/mobile.png) · [Desktop](assets/vendor-business-details/desktop.png).

Checks use Chrome and isolated simulated data. Physical devices, native Supabase/Storage and production behaviour are outside this UI verification. The existing admin list API retains its current 200-business limit; this task does not add directory pagination or change that backend contract.
