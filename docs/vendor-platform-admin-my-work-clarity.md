# Admin My work — daily operations and monthly finance

Implemented 8 December 2026. This updates V2 labels, summaries and navigation into existing workflows. No migration, production data, Auth configuration or real notification/payment changes.

## What changed

| Previous | Current |
|---|---|
| Vendor overview under My work | My work |
| Work for [date] with a redundant administration caption | Meal operations · [date], with Work date controls |
| Next actions mixed daily issues with monthly invoice statuses | Daily Lunch/Dinner service cards; separate Finance · [month] section |
| Services: 2 / Need attention: 0 | Named meal periods and “No meal issues for this date” scoped only to meals |
| Invoice number · submitted/approved as a generic task | Review invoice / Review payment with supplier name and invoice reference |

The daily cards show the supplier, publication state, published count, response (including overdue), preparation and delivery. They link to the matching dated Daily meals workflow. Missing/unavailable details do not become zero counts.

Finance explicitly describes the billing month, separate from the selected meal date. It shows status totals and bounded action links:

- Internal submitted invoice → Review invoice.
- Internal approved invoice with nonzero balance and enabled payments → Review payment or Review credit balance.
- Fully paid invoice → no payment task.
- Returned invoice → awaiting vendor correction; the vendor owner gets a correction action instead of an internal review task.

“Review payment” is deliberate: this overview does not determine all payment holds. The existing payment screen rechecks balance/evidence/permissions before allowing any payment record. No transfer is initiated by these links.

The queue covers up to five invoices. Empty summary text does not claim the full billing month has no other work; full-month invoice/payment links are provided.

## API and DB

The existing `GET /api/vendor-platform/workspace?date=YYYY-MM-DD&scope=day` now projects `daily.services` and `finance.actions` from the existing daily service/repository results. Monthly tasks are excluded from the day-scoped general task list. Default/V1 callers retain prior task behaviour.

No new RPC/table/schema is required. Existing row/role/session checks remain, including the final authorization recheck after reads. Supplier/invoice references stay within the existing authorized scope. Private attachments, employee booking details and credential data are not added to the workspace DTO. Money comparison uses BigInt, and amounts remain paise strings.

## Review

Open http://127.0.0.1:5198/january.html → Company admin Open role. The memory API was restarted/reseeded, so sign in again if an old tab has an expired preview session.

Select January 4. Both meals are delivered in the fictional example, so the daily area shows no meal issues. Finance · January 2027 separately includes:

- Review invoice — Non-veg Day Kitchen (submitted invoice).
- Review payment — Everyday Kitchen (approved, ₹48,800 outstanding after a recorded partial payment).

The date picker changes meal-day content and chooses the explicitly labelled billing month; it does not claim invoices were submitted on that meal date. The preview has future fictional dates and real execution audit timestamps; it is not production evidence.

Desktop/mobile screenshots: `docs/assets/january-preview/admin-my-work-desktop.png` and `admin-my-work-mobile.png`.

## Verification

Eleven backend workspace tests passed, covering role/tenant boundaries, date scope/default compatibility, precise balances and status-specific finance tasks. Targeted admin/owner browser checks passed, including mobile layout and separation of day/month. All 32 V2 browser tests and the final frontend build passed. The running January memory preview also passed desktop/mobile verification with updated screenshots. Independent review found a missing overdue label; corrected and added to the browser regression. Native Supabase and production end-to-end verification remain pending.
