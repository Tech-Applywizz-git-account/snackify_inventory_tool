# V2 weekly setup: dialogs and edit navigation

Completed locally on 9 December 2026.

## What changed

- **View details** opens a read-only modal containing saved vendor, weekday/shift, effective dates, status/version, rates/extras and operational times in IST. Close or Escape returns focus to the original list action. Active/upcoming defaults also offer Edit default. Historical defaults stay read-only.
- **Cancel default / End default** opens a compact confirmation dialog. Existing reason validation, end-date field, version checks and idempotency key are retained. Published counts, scans and invoices are preserved; existing affected drafts still need review. Cancelling an upcoming default removes it from future scheduling; ending a current default retains its selected last applicable date.
- A pending lifecycle request disables dismissal and repeat actions. Errors stay inside the dialog and retain the entered reason. A version conflict refreshes the list and closes the stale confirmation.
- **Edit default** remains an inline form. The page scrolls to and focuses “Edit weekly default — weekday · meal”, with vendor/date context immediately below. No input autofocus or automatic mobile keyboard. Save/Cancel edit restores the previous list position and trigger; if the trigger no longer exists, focus falls back to the row or selected tab. Selected list tab stays intact when cancelling an edit.
- Mobile details use the full viewport; confirmations remain compact and scroll when necessary. Dialog keyboard focus is contained, background controls are inert, and page scrolling is locked until closed.

## Review

Open http://127.0.0.1:5198/january.html, select Company leadership, then Setup → Weekly setup. January defaults appear under Upcoming during December. Try View details, Edit default → Cancel edit, then Cancel default → Keep default. Confirm cancellation only on a fictional default you intend to cancel; reseeding requires a fresh memory API.

The January memory API/frontend were restarted and fictional fixtures restored. Any unsaved changes from a previous stopped memory process do not survive restart. No production services are contacted.

## Verification

- Before implementation, the three new browser scenarios failed for missing dialog semantics/contextual edit heading.
- Six focused checks passed, covering desktop/mobile details, focus containment/Escape/return, cancel validation, published-service access after cancellation, edit heading/scroll return after save/cancel, pending-request dismissal and failure messaging, plus existing both-shift timing/save behaviour.
- Full V2 browser suite: **36 passed**.
- Frontend production build passed. Existing bundle-size and outdated Browserslist warnings remain.
- Mobile details screenshot visually inspected; screenshots: [mobile](assets/weekly-dialogs/details-mobile.png), [desktop](assets/weekly-dialogs/details-desktop.png).

V2 UI only. No backend or SQL changes, production deployment, V1 changes or Git commits. Verification uses Chrome and isolated simulated database/accounts; physical-device and live production testing are not included.
