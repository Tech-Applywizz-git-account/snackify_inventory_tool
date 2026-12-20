# January 2027 local review — flexible weekly setup

Updated 8 December 2026. This is a fictional, memory-only preview. No production database/Auth settings, migrations, real notifications or payments were changed.

## Open the preview

Start at **http://127.0.0.1:5198/january.html**. It lists the role credentials and opens the actual V2 screens with simulated sessions. Use the “January walkthrough / change role” link above the product header to return.

The older preview and screenshot gallery remain separate; their 2099 data has not been replaced.

## What changed

| Before | After | Why |
|---|---|---|
| Add one shift at a time | Choose Lunch, Dinner or Both Lunch and Dinner | Faster when one supplier serves both shifts |
| All timing fields immediately editable | Use default timings per shift; clear it to customise | Easier setup while preserving manual flexibility |
| Example permanently split suppliers by shift | Everyday Kitchen Mon/Tue/Thu; Non-veg Day Kitchen Wed/Fri, each supplying both shifts | Demonstrates weekday/shift assignment instead of a hardcoded Lunch/Dinner supplier |
| Scattered far-future review data | Forty Jan 4–29 services plus actionable Feb 1/3 examples | Shows a full month and allows hands-on review |

“Both” shares the chosen vendor/date range/prices for convenience but saves **two independent records**. For different suppliers or prices, add shifts separately. Each has its own timing defaults and confirmation. Existing edits load their saved timing values; suggested defaults do not overwrite them.

Default suggestions still originate in the V2 frontend model, `weeklySetupModel.js`. Backend validation and saved values remain authoritative. This is not a production timing-policy change. Dinner's suggested 23:00–24:00 still needs stakeholder confirmation.

## Review slowly, in this order

1. **Weekly setup:** click Review / add weekly defaults. Weekly lifecycle uses the real date, so January defaults appear under Upcoming during December review. The service clock does not change weekly lifecycle/edit rules. They run Jan 4–Feb 5. Try adding Both on a non-overlapping future range; confirm Lunch and Dinner independently. Do not overwrite January examples just to test the form.
2. **Booking source:** return to the walkthrough; select Jan 4, then View seeded employee bookings. These are rows in the existing booking table, with separate Lunch/Dinner employee cohorts. This is a viewer, not an employee booking end-to-end test. Use Show QR / token for manual scanner input or a QR on another device.
3. **First week:** select Jan 4–8 and either shift. Company daily meals shows published counts; assigned owner sees only its supplied service. Preparing/dispatched/delivered history has already been exercised through local APIs.
4. **Compare scanning:** first-week services have two office scans and two vendor scans: one matched, one office-only, one vendor-only. Choose service/scanning time before testing another scan. Scans do not change invoice totals. The remaining January services have no fabricated consumption records.
5. **Try a new service:** choose Feb 1 for Everyday Kitchen or Feb 3 for Non-veg Day Kitchen. Choose **Use count-review time**, open the owner, accept the latest count and mark preparing/dispatched. Assigned staff is already available; change it from the service if needed.
6. **Try staff attendance:** return to the walkthrough, select the same date/shift, choose **Use service / scanning time**, then Open assigned staff. Capture a fresh camera photo. No attendance photo is pre-created. Camera denial must leave scanning locked. Use another seeded employee's matching token for a scan after successful attendance.
7. **Monthly invoices:** open the January owner invoice and statement. Everyday Kitchen: **₹148,800 approved; ₹100,000 recorded paid; ₹48,800 outstanding**. Non-veg Day Kitchen: **₹117,000 submitted**, awaiting finance review. Combined published total: **₹265,800**. A submitted invoice is not yet an approved payable balance.
8. **Finance:** approve or return the non-veg supplier invoice, then review payment recording. Payments are ledger records only. For a February 2 payment, select Feb 3 Lunch and Use count-review time (Feb 2 evening) before opening finance; the future-payment check remains enforced.
9. **Feedback:** owner Feedback contains fictional Lunch reviews dated Jan 28/29. Use a date range covering January. Live vendor attribution and Dinner feedback are still pending; this preview does not prove those features in production.

The preview clock is shared by this one memory API. Review one date/shift at a time and reload product tabs after changing it. Domain clocks cover publication/response, scan, staff attendance and payment-date validation. Some SQL audit/creation timestamps still reflect the real execution date; they are not evidence that these fictional January events actually occurred.

The walkthrough's “seeded state” summaries describe the initial scenario; use the actual product page for current state after you make changes. Restarting/reseeding restores fictional data by creating a new memory process, not by resetting production.

## Credentials — local preview only

| Role | Identifier | Password |
|---|---|---|
| Company leadership | admin@example.com | LocalAdmin123! |
| Everyday owner | regular-owner@example.com | JanuaryOwner123! |
| Non-veg owner | nonveg-owner@example.com | JanuaryOwner123! |
| Everyday staff | +919900000201 | JanuaryStaff123! |
| Non-veg staff | +919900000202 | JanuaryStaff123! |
| Office | office@example.com | LocalOffice123! |
| Facility | facility@example.com | LocalFacility123! |
| Finance | finance@example.com | LocalFinance123! |

For manual staff sign-in select Staff, India +91, then enter the remaining ten digits. These are fictional accounts, not production credentials.

## Start commands after stopping the preview

From the repository root, terminal 1:

```sh
VENDOR_LOCAL_SCENARIO=january-2027 VENDOR_LOCAL_API_PORT=4016 node backend/local/vendor-milestone.mjs
```

Wait for the API listening message. Terminal 2, from the same root, seed the fresh API once:

```sh
VENDOR_LOCAL_API_PORT=4016 node backend/local/seedJanuaryReview.mjs
```

The seed refuses a non-January/non-simulated API or a nonempty inbox; it does not reset existing review data. If seeding fails, inspect the error, stop only this disposable API, and restart a fresh instance before seeding again.

Terminal 3, from `frontend`:

```sh
VENDOR_LOCAL_API_PORT=4016 npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5198 --strictPort
```

Keep API and frontend terminals running. None of these commands use normal application env files or contact Supabase. Do not use `npm run start` for this isolated fixture.

## API / DB scope

- Business, invitation, weekly, publication, response, assignment, fulfilment, scanning, delivery, invoices and payments use the existing handlers/repositories and original prepared SQL in an ephemeral PGlite database.
- `__local/january/*` routes are **preview-only**: scenario metadata, synthetic booking insertion/viewing, QR generation, clock selection and fixture manifest. They are not mounted by production `server.js`.
- January-only memory SQL substitutes the payment-date comparison clock. No migration file is changed. The future-date guard remains a comparison against the selected simulated date.
- Existing `meal_bookings` is still the booking source. No new production table, schema consolidation or Both-shifts batch endpoint is introduced.
- The proposed nine-table redesign remains a separate task, not completed by the preview.
- Native Supabase account/password/session behaviour, real email delivery, employee booking/token charging, live review attribution, private Storage/RLS, cleanup execution and production concurrency remain unverified here.

## Partial saves

Both-shift input, money, extras and timing order are validated before the first request. Two API commands are sequential, not one database transaction. If Lunch succeeds and Dinner is rejected, Lunch stays saved and the form retains Dinner only for review/retry. Unknown network/server outcomes disable submission until the user reloads and checks existing records. A refresh failure after a confirmed save must not invite resubmission.

## Verification record

- Model tests: separate times, manual/edit preservation, input validation, partial success and unknown result handling.
- January data test: 40 unique date/shift pairs; vendor assignment by weekday; ₹265,800 total.
- V2 browser regression suite: all 25 tests passed. Six model/data tests passed. The running January walkthrough probe passed role links, QR display, statement balance and desktop/mobile overflow checks; five screenshots are in `docs/assets/january-preview/`. Final frontend build passed.
- Frontend build passed; existing large-bundle/Browserslist warnings remain.

## Timing confirmation/UI correction — 8 December

“Use default timings” fills suggested values. The separate confirmation means the admin has checked those times for the service. Both shift confirmations and the final schedule review are required before Save is enabled; changing form values clears the applicable confirmation/review. Save remains visible but disabled, with guidance naming the required shift confirmations. The submit handler and backend checks remain in place.

Fixed legacy negative help margins in the V2 weekly editor. Browser regressions now verify that timing paragraphs do not overlap at 1440px and 390px, and that reviewing the schedule without confirming both shifts cannot enable Save. Both targeted tests passed.

## Owner sign-in help simplification — 8 December

The V2 business directory keeps owner identity/email together and puts exceptional account support under Sign-in help. Normal sign-in/sign-out activity is no longer rendered here; backend audit records and recovery APIs are retained. Ready status is labelled “No recovery issue detected”; interrupted recovery retains the authorised restart action with a reason and identity verification. This is a UI change, with no database migration or authentication-policy change.

## Weekly review typography/actions polish — 8 December

The review summary now groups meal/supplier/dates, prices and per-shift timing rows, with 12–14px secondary/body text and a 16px heading. Missing values read “Not selected yet” / “Rate not entered” instead of currency/dash placeholders. Removed implementation configuration text from the final confirmation summary. Desktop action buttons use intrinsic widths with a 44px minimum height; mobile stacks them with Save first. Existing confirmation, version and save validation are unchanged. Targeted browser checks and build passed; desktop/mobile preview screenshots refreshed.

## Day-focused My work

See [the My work implementation/review guide](vendor-platform-day-focused-my-work.md). Owner My work now has one selected day, an icon refresh and separate tomorrow response reminders; Services keeps its detailed workflow/history. V2 Quick links are removed. Normal dates use real IST today, while this isolated preview retains its fictional service clock.
