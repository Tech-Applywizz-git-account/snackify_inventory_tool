# Vendor deliveries — V2 UI review

Updated 9 December 2026. Local preview only; no production or database changes.

## What changed

- Today is the default. Today and Yesterday apply immediately. Past 7 days, month and custom range are available under Date range.
- Edited dates/month, meal shift and delivery status apply with **Apply filters**. A changed-filter message distinguishes edits from displayed results. The refresh icon reloads the applied date range.
- Month selection calculates the full calendar month, including leap years. The existing API limit remains 31 inclusive days.
- A single date displays meal cards; multiple dates use compact rows grouped by day. The heading identifies the applied dates and updated time.
- **View details** opens a read-only modal. **Confirm delivery** explicitly opens a form, with neither result selected initially.
- A delivery note is required. Authorised administrators can deliberately open **Correct result** and supply a correction reason. Earlier results remain in history.
- Desktop uses a centred modal; mobile uses the full screen. Closing restores focus to the originating action.

## What remains unchanged

Company-side confirmation is still implemented; whether it should be mandatory is deferred. This UI does not remove its existing invoice/payment approval dependency. Pending or not-delivered results can still prevent financial processing under the prepared database rules.

Existing API endpoints, permissions, feature flag, revision/version checks and idempotency remain. Facility users can confirm but cannot correct; office scanner access follows its existing role restrictions. Delivery confirmation records a whole service and is separate from vendor dispatch or employee meal scanning.

Only published services appear. The delivery list API does not return meal quantities or dispatch progress, so those are not invented here. Open Daily meals for published counts.

## Review locally

1. Open [January role chooser](http://127.0.0.1:5198/january.html) and choose the administrator.
2. Open [pending deliveries](http://127.0.0.1:5198/app/v2/vendor-deliveries?from=2027-02-01&to=2027-02-01). Compare View details with Confirm delivery.
3. Select a result and enter a note. Recording changes simulated local data. An administrator can then open Correct result; a facility user cannot.
4. Open [recorded week](http://127.0.0.1:5198/app/v2/vendor-deliveries?from=2027-01-04&to=2027-01-08), or choose a month and Apply filters.
5. Change a filter without applying: displayed dates remain unchanged. Refresh reloads the applied results.

Preview uses fictional data and an adjustable simulated clock. Today follows that preview clock; normal operation uses today's IST date.

## Screenshots

[Daily desktop](assets/deliveries-ui/day-desktop.png) · [Week desktop](assets/deliveries-ui/range-desktop.png) · [Confirmation desktop](assets/deliveries-ui/confirm-desktop.png) · [Confirmation mobile](assets/deliveries-ui/confirm-mobile.png)

## Verification

24 targeted browser checks passed across delivery UI, daily operations and role workflows. Delivery checks cover explicit confirmation/correction, history, permissions, month boundaries, Apply/refresh separation and mobile layout. A separate failed-save recovery check also passed, confirming the selected result and note remain available to retry. After the mobile width fix, the three delivery checks passed again. The production frontend build passed with existing chunk-size and Browserslist warnings.

Desktop daily/range and mobile confirmation screenshots were inspected. Live Supabase and production migration testing are outside this UI change. The wider suite's previously observed sign-out request-count issue was not changed or claimed resolved.
