# Daily services: cards, grouped ranges and centred modal

Implemented locally for design review on 9 December 2026. This is a reviewable V2 alternative, not a decision that the presentation is final. V1 remains available. No backend, SQL, production, auto-publication configuration or Git commit changes.

## What to review

- **Single selected day:** Lunch and Dinner cards show supplier, publication/revision, final count with booked/extras, vendor response/deadline, preparation, delivery, email and any issues. Only returned services are shown; the UI does not invent a second meal or treat unavailable counts as zero.
- **Multiple dates:** compact rows grouped chronologically by date, with Lunch before Dinner. Main counts/response and the existing next action stay prominent; secondary status is compact. Attention filtering and current-versus-released count warnings are retained.
- **Both layouts:** the same centred 900px maximum desktop modal; full-screen on mobile. Date, meal and supplier stay in its header. Escape/Close return to the originating row/card and preserve filters. URL/reload/service selection behaviour is retained.

## Detail views

**Count** shows the published snapshot first, with its revision, rates/amount and a secondary Review latest bookings action. A draft loads current bookings through the existing read-only preview automatically, without publishing. The existing publication reason, version checks, idempotency and policy/financial guards are retained. A rejected revision shows the owner's reason prominently.

**Activity** separates vendor response, preparation/dispatch, office delivery and previous revisions from the count task.

**Email** loads the existing sending status when opened. Existing retry reasons, eligibility and the three-attempt limit remain unchanged. Local email-capture tooling is hidden from this task modal. Email and count busy status are propagated to prevent modal dismissal during an in-flight operation.

Review weekly setup still opens the existing weekly screen. Review delivery now carries the exact service/date to the existing delivery screen. Those screens are not redesigned by this task. Automatic publication and accepted-count policy changes remain deferred.

## Review links

Sign in as Company leadership through http://127.0.0.1:5198/january.html first.

- Day: http://127.0.0.1:5198/app/v2/vendor-operations?from=2027-01-04&to=2027-01-04
- First week: http://127.0.0.1:5198/app/v2/vendor-operations?from=2027-01-04&to=2027-01-08
- For unpublished/rejection workflows, use fictional services and the matching count-review clock from the walkthrough. Do not infer production timing behaviour from the preview's simulated clock.

Open View count; compare Count, Activity and Email; close and verify the same filter/list position. Choose a custom multi-day range and inspect the grouped rows. Apply Needs attention to check how issue states appear. Publishing or recording a rejection changes only this isolated memory dataset.

## Screenshots and comparison

| View | Desktop | Phone |
|---|---|---|
| Day cards | [Open](assets/daily-cards-modal/day-1440.png) | [Open](assets/daily-cards-modal/day-390.png) |
| Grouped week | [Open](assets/daily-cards-modal/week-1440.png) | [Open](assets/daily-cards-modal/week-390.png) |
| Count modal | [Open](assets/daily-cards-modal/count-1440.png) | [Open](assets/daily-cards-modal/count-390.png) |
| Activity modal | [Open](assets/daily-cards-modal/activity-1440.png) | [Open](assets/daily-cards-modal/activity-390.png) |
| Email modal | [Open](assets/daily-cards-modal/email-1440.png) | [Open](assets/daily-cards-modal/email-390.png) |

Previous V2 presentation: [table](assets/daily-operations-ui/list-1440.png), [side panel](assets/daily-operations-ui/panel-1440.png). These are earlier captures, not screenshots of the new design.

A local four-file source snapshot is in `docs/review-snapshots/daily-before-cards-2026-12-09/`; see its README before restoring anything. No Git commit was required.

## Verification and limits

- The new layout regression failed against the old table before implementation.
- **27 relevant browser checks passed**, including all nine daily-page scenarios, weekly dialogs, business details and existing V2 workflows (invoice/payment/statement, assignment, scanning and delivery).
- New checks cover day cards vs grouped ranges, modal geometry at 1440/390px, tabs, visible rejection reason and immediate draft review without publication. Existing checks retain filter/apply/refresh, stale-response protection, focus/scroll/URL/reload and publication busy protection.
- Five existing model tests and the frontend build passed. Existing bundle-size/Browserslist warnings remain.
- Populated desktop/mobile day, range and all three modal views captured. Desktop/day/week/mobile captures visually inspected; page and modal had no horizontal overflow in geometry checks. Count tables may scroll horizontally inside their container on a phone.
- The earlier wider-suite sign-out request-count finding is still unresolved. This targeted run does not claim that authentication finding is fixed or that the full V2 suite is clean.
- Native Supabase, real notifications, production contention/permissions, physical devices and production migration remain outside these simulated UI checks.

## Follow-up — Email tab and category quantities

The Email tab now uses compact recipient cards for the current revision, status badges, attempt counts and an icon refresh with an accessible label. Failure details, retry policy and earlier revision history are secondary disclosures. Empty/current-revision-only, loading, disabled and error states remain explicit. Existing review/queue retry rules still prevent unknown-outcome retries and preserve the three-attempt limit. Redundant inherited section borders and spacing were removed from the modal.

Both daily cards and grouped rows now show every returned meal choice (Vegetarian, Non-vegetarian, Egg) with final quantity and booked/extras detail. Published snapshot lines take precedence over current booking counts; drafts use available current counts. Categories not returned by the service are not invented as zero. The grouped-range version uses a compact breakdown.

Verification: **10 daily browser checks and the frontend build passed**, including exact category assertions in day/range views, sent/failed email states, eligible review retry and blocked unknown-outcome retry. Populated desktop/mobile captures were checked at 1440/390px with no page/modal horizontal overflow. Existing wider-suite sign-out finding remains separate; no backend, database, scheduler or automatic-publication changes.

- [Daily category counts](assets/daily-cards-modal/categories-day-1440.png) · [Phone](assets/daily-cards-modal/categories-day-390.png)
- [Grouped category counts](assets/daily-cards-modal/categories-week-1440.png) · [Phone](assets/daily-cards-modal/categories-week-390.png)
- [Polished Email tab](assets/daily-cards-modal/email-polished-1440.png) · [Phone](assets/daily-cards-modal/email-polished-390.png)

## Count/Activity and stage review follow-up

Count and Activity have been polished to match Email. Multi-day rows are top-aligned with compact category cells. See [the stage review and screenshots](vendor-platform-modal-stage-review.md) for the eight-state desktop/mobile review, draft coverage and final 11-check/build results. Publication, billing, database and auto-release rules are unchanged.

## Draft refresh icon and published comparison — 9 December

The draft Count view replaces Review latest bookings with a compact refresh icon beside Current employee bookings (tooltip/accessibility label: Refresh booking counts). It displays when the successful preview was read and provides loading feedback. Published counts retain a labelled Compare latest bookings action.

Manual refresh/comparison clears the old preview while fetching, retains the publication reason, and resets a client-side “I reviewed the refreshed counts” acknowledgement. Publication requires a successful preview and acknowledgement after manual refresh. A failed refresh exposes no stale publication form; the icon remains available to retry. Initial automatic draft loading still displays the count without an extra refresh click. Server version/count/idempotency checks, policy locks, retry behaviour and automatic publication are unchanged.

Verification: 11 daily-page browser scenarios passed; the draft scenario also checks preserved reason, confirmation gating and timestamp. A focused extension checks failed refresh hides Publish, retry retains the reason, and the acknowledgement resets. Final build passed, with the existing bundle/Browserslist warnings. The previously recorded full-suite sign-out finding remains separate and unresolved.
