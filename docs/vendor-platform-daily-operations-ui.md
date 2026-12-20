# Daily meal operations — V2 usability update

Latest presentation: see [day cards, grouped ranges and centred modal](vendor-platform-daily-cards-modal.md). The table/side-panel descriptions below record the preceding V2 iteration.

9 December 2026. Local implementation; auto-publication policy/configuration is deferred for a later discussion and has not been changed.

## Daily workflow

- Today (default when no dated link is supplied) and Tomorrow are primary shortcuts. Both load immediately using the selected meal shift. Yesterday and Past 7 days (today plus the previous six days) are secondary date presets. Next 7 days is available as a secondary date preset (today through the following six days); custom history/future ranges remain available, up to 31 inclusive days.
- Date, meal shift, attention filter and selected service survive links/reload. Custom date edits and meal changes stay local until Apply; an explicit message distinguishes edited filters from the results currently shown. Refresh is an icon beside Apply and reloads the applied range without applying draft edits. Loading/error/retry and mismatched-response handling are explicit; delayed older responses cannot replace a newer range.
- Needs attention uses the existing backend issue severity. Ordinary awaiting/pending states without a warning/error are not counted as attention. Empty attention results offer Show all services.
- The published count is primary: final quantity released to the vendor, with its own frozen booked/extras breakdown. Current count changes are highlighted separately by meal choice, even if totals happen to match. Missing counts are not displayed as zero.
- Future unpublished counts carry a caution that bookings may be incomplete. No authoritative booking-open flag is supplied by the current daily API, so this UI does not claim a guessed opening time or impose a new booking restriction.
- Publication information is compact, with an optional explanation and existing per-service timing. No release, acceptance, scheduling, revision-lock, email-retry or billing rules are modified.

## Count review

View count / Review counts opens a wide desktop side panel or full-screen mobile dialog. It identifies meal date, shift and vendor immediately. The existing count editor, preview/version checks, reason field, publication and email controls remain in use. Opening a published count does not create/publish a service. Load counts remains an explicit existing action for a missing service.

Closing removes service_id from the URL, preserves filters and restores the originating list row/scroll position. A direct link can reopen the review on reload; after explicitly closing it, reload does not reopen it. The dialog contains focus, supports Escape when idle, and prevents dismissal while the count editor or its list refresh is pending. Publishing keeps the editor mounted and refreshes the list's revision.

Only this V2 page keeps its component mounted across query changes; other V2 routes retain their previous lifecycle. The count editor exposes busy status through an optional callback, with no API changes. The shared dialog has optional side-panel styling/context; existing business and weekly dialogs keep their prior defaults.

## Review

Open http://127.0.0.1:5198/january.html → Company leadership → Daily meals.

For populated fictional data, open http://127.0.0.1:5198/app/v2/vendor-operations?from=2027-01-04&to=2027-01-04 . Choose a meal, Apply, View count, then close. For actionable test services use the walkthrough's February 1/3 count-review clock before reviewing/publishing. Today/Tomorrow use the real IST calendar; the preview's selected service clock remains separate.

Screenshots: [Desktop list](assets/daily-operations-ui/list-1440.png), [Mobile list](assets/daily-operations-ui/list-390.png), [Desktop panel](assets/daily-operations-ui/panel-1440.png), [Mobile panel](assets/daily-operations-ui/panel-390.png).

## Verification

- New custom-filter browser regression failed against the old page before implementation.
- Five new browser scenarios passed: presets/Apply/Refresh/attention/shift persistence; panel focus/scroll/URL/reload; custom date bounds; stale/mismatched responses; publication with busy dismissal protection and refreshed revision.
- Five model tests passed for valid/invalid ranges, URL context, exact preset bounds, informational notices and per-choice count differences.
- Final frontend production build passed. Full V2 regression: **44/45 passed** in each of two runs; the outstanding sign-out request-count assertion is documented below.
- Desktop and phone preview inspected at 1440px and 390px; page and panel had no horizontal overflow. Existing bundle-size/Browserslist warnings remain.

No backend, SQL, production, V1 or scheduler changes; no Git commit. Verification uses isolated memory data and Chrome, not live Supabase/Auth/Storage or physical devices. Auto-publication changes and production acceptance remain separate work.

### Existing sign-out regression observation

The first full run passed 44/45 checks. The existing failed-sign-out test observed three logout requests rather than its expected two, while the user-facing sign-out completed. Its isolated rerun passed. Authentication/client sign-out code has not been changed in this UI task. The repeated full run hit the same assertion. This remains an unresolved sign-out request-count finding; passing in isolation does not establish that it is fixed. All new daily-page browser scenarios passed in both full runs.

## Screenshot follow-up — dropdowns, publication and future-week planning

- Both date/meal selects retain native keyboard/touch behaviour, with a single custom chevron centred vertically and inset 12px from the right edge. Text reserves space for the icon.
- The publication icon and title share one header row with an accessible How publication works button; the explanation expands at full width below that row. Mobile stacks the title and disclosure cleanly. This changes presentation only, not publication policy.
- Restored Next 7 days (including today) under Date range: today through today+6, alongside Yesterday/Past 7 days/custom. It applies immediately, retains meal/attention context and survives reload. GET does not materialise or publish future services. Needs attention continues using existing backend warnings.
- Next step actions are deliberately unchanged for the later discussion.
- Verification: six daily-page browser scenarios and five model tests passed; final build passed. Desktop/mobile expanded publication layout and icon placement were checked at 1440/390px. Broader-suite sign-out finding above remains unresolved; this follow-up does not claim a clean full-suite run.

[Expanded desktop](assets/daily-operations-ui/publication-expanded-1440.png) · [Expanded mobile](assets/daily-operations-ui/publication-expanded-390.png)
