# M5 Stage 1 — local web review and credentials

Prepared25 November2026. **Stage2 is pending and M5 is not fully complete.** These are fictional local accounts. They do not exist in real Supabase, cannot sign in to production and do not prove real SMS-free phone authentication or employee MFA.

Current revised local review guide (1Dec2026): [Revised M5 — simple role walkthrough and remaining gates](vendor-platform-revision-milestone-5.md). Original Stage2/native/production and human acceptance remain pending. Start at the local review home's **Start your review** panel.

## Start here

Open http://127.0.0.1:5190/app/vendor/login for owner/staff. Internal roles use http://127.0.0.1:5190/local-role-login. The older local administrator entry http://127.0.0.1:5190/vendor-local.html remains available for invitations and token fixtures.

| Review identity | Login identifier | Local password | What to review |
|---|---|---|---|
| Leadership/setup administrator | admin@example.com | LocalAdmin123! | Businesses, allocation, delivery, finance and office views |
| Admin role | platform-admin@example.com | LocalPlatformAdmin123! | Administrative navigation/permissions with a distinct identity |
| Main owner | staff-demo-owner@example.com | StaffOwnerPassword123! | Own business, services, staff, scanning, comparison, invoices/statement |
| Other business owner | other-owner@example.com | OtherOwnerPassword123! | Own business only; main owner's services/staff/finance must remain hidden |
| Vendor staff | +919900000101 | StaffDemoPassword123! | Assigned service/scanner/comparison, password change; no finance or owner management |
| Finance | finance@example.com | LocalFinance123! | Invoice review, adjustments, payments/statement; no invitation/allocation/scanning authority |
| Office boy | office@example.com | LocalOffice123! | Office scans, comparisons, initial delivery results; no finance |
| Facility manager | facility@example.com | LocalFacility123! | Delivery work; no scan or finance permissions |
| Employee compatibility fixture | employee@example.com | LocalEmployee123! | Automated identity-mode/access-denial checks only; the full employee data/API/MFA environment is not provided by this vendor preview |

For staff login select Staff, keep country +91 and enter national number `9900000101`. Do not type +91 twice. Staff creation uses a full international phone identifier. Creating/resetting an account generates a temporary password shown once; the owner shares it directly, and staff must change it. No SMS is sent. If you reset/change this demo account, its printed password above will stop working; use the newly displayed password or restart/reseed the preview.

Internal role login simulates a verified session for local UI/backend permission review. It does not replace the real employee login route, Entra directory, TOTP enrollment or MFA acceptance test. Use a separately approved real account for those checks during Stage2; no real credential is included in this file. Sign out between roles or use separate browser profiles/contexts.

## Prepared review data

| Meal date | Main owner state | Review purpose |
|---|---|---|
|2099-11-25, lunch|Published, awaiting owner response; staff assigned; office2/vendor2/matched1/office-only1/vendor-only1|Count acceptance, preparing/dispatched, staff access, scanning and comparison |
|2099-12-02, lunch|Accepted, dispatched, office delivered; invoice `demo-m5-open` submitted|Finance return/approve, owner revision and payment workflow |
|2099-12-09, lunch|Accepted/dispatched/delivered; invoice `demo-m5-paid` approved and fully paid|Locked financial history, zero balance and statement review |
|2099-12-16, lunch|Other business's published service|Cross-business isolation; main owner/staff must not see it |

Invoice identifiers are normalised to lowercase. For finance/invoices/statements use billing month `2099-12`. Each fictional service has3 booked meals plus2 extras, published5, expected amount₹525.00 at the fixture rates. Comparison counts do not determine this amount. These future meal dates, simulated scan clock and present processing/payment timestamps are test isolation devices, not recommended production scheduling/accounting practice.

For scanning, use leadership's http://127.0.0.1:5190/local-scan-fixtures. Choose the meal date, Load fictional services, Prepare the selected service and copy a token. This changes only the local validation clock/window. For25Nov, token1 is initially scanned by both, token2 office only and token3 vendor only. Preparing another date changes the shared local scanner clock; prepare your intended date again if testing scanners in multiple windows. No real employee tokens are used.

## Review slowly, by role

### 1. Leadership/admin — business setup and counts

- [ ] Open Vendor overview and confirm the main navigation has one Vendors entry.
- [ ] Businesses: inspect both businesses. Invite a new fictional email if testing creation; use the captured link in Local email inbox, never a real recipient.
- [ ] Allocation & counts: choose a fixture date/service and inspect booked quantities, extras, revision and rates.
- [ ] Do not change a weekly default and assume previously published invoice history changes. Published revisions are snapshots; later corrections must remain audited.
- [ ] Check back navigation, account menu, sign-out and narrow viewport.

### 2. Main owner — invitation and daily operations

- [ ] Existing demo owner signs in directly through Vendor access without an employee/Invoice account.
- [ ] Services: both dates25Nov in range, select lunch, review/accept published counts, then preparing and dispatched.
- [ ] Owner can open their scanner without assigning themselves.
- [ ] Comparison: verify published5 versus3 scannable bookings and2 extras, independent counts and drill-down groups.
- [ ] December invoices: submitted example and locked paid example appear; owner cannot approve, adjust or record payments.

### 3. Staff — create, first change, assignment and reset

- [ ] Owner: Staff → Add staff with a fresh fictional phone, name and reason. Read the generated-password explanation; copy the once-only temporary password.
- [ ] Fresh staff login must require password change; operations/finance are denied until controlled change and fresh login.
- [ ] Owner grants scan permission and assigns a specific published service. Reversal is separate and starts disabled.
- [ ] Ready staff lands on Assigned services, can scan/compare only assigned services, and sees no rates/payments/attachments.
- [ ] Owner removes permission/assignment or deactivates staff; next request/refresh must deny/remove the data. There is no live push-disconnect promise.
- [ ] Owner Reset password: reason only, no owner-chosen password field. Confirmation produces a new temporary password once. Old credentials/sessions must be rejected; test local behaviour now, real Supabase separately.
- [ ] Verify reset/reactivation instructions, password-change flow, logout and mode switching clear sensitive state.

### 4. Office — independent confirmation

- [ ] Internal office role: Office scanning, prepare appropriate fixture date, scan the same token as the vendor.
- [ ] Either office-first or vendor-first works; same-side repeat does not increase counts.
- [ ] Vendor owner/staff share one vendor-side count, not separate per-person counts.
- [ ] Reverse with a reason only if authorised. Office boy may reverse their own office scans; owner reverses own-business vendor scans; staff needs reverse-own grant.
- [ ] A deliberately lost reversal response can be retried in the same open form with the same request key. Refresh remains appropriate after leaving the form or changing context.
- [ ] Facility manager retains delivery rights but receives no scanner/finance authority. Delivery is a status/result, not an editable delivered quantity.

### 5. Finance — review and record payment

- [ ] Internal Finance login → Invoices, billing month2099-12, select submitted `demo-m5-open`.
- [ ] Inspect expected amount and attachment. Return with a reason if testing revision; owner uploads a replacement and resubmits. A mismatch must block approval.
- [ ] Approve an exact invoice. Approved snapshot remains locked; corrections use a separately approved adjustment.
- [ ] Record fictional partial/full payment with a unique reference; overpayment/stale writes must fail. This records metadata, not a money transfer.
- [ ] Inspect `demo-m5-paid`, net paid₹525.00/outstanding₹0.00 and owner statement. Payment reversal/replacement is audited; never silently delete records.
- [ ] Confirm office/staff/other owner cannot access finance/files through direct URLs or API requests.

### 6. Other owner and compatibility

- [ ] Other owner sees their16Dec business/service only, not main-owner staff, scans, invoices or payment proofs.
- [ ] Vendor↔Employee entry switches sign out the current identity and clear sensitive caches.
- [ ] Existing legacy vendor routes remain distinct from invited platform access. Legacy scan provenance is not guessed as office/vendor.
- [ ] Normal employee enrollment/MFA/real directory and complete normal employee pages remain Stage2 checks; local mocked unit/entry tests are not that proof.

## Capture requested changes before migration approval

Record role, page URL, date/service/invoice, steps, expected/observed behaviour and whether the issue blocks review. Screenshots must not include temporary passwords, session tokens or real employee data. Use [issue log](vendor-platform-issue-log.md). Review wording/navigation, role permissions, the generated reset flow, office correction rules, scan windows/late allowance, policy limits and retention. Published-count billing and India default were already chosen; they are not silently reopened.

The migration inventory is a draft now. Finish UI/workflow changes, then regenerate/finalise its checksums and reconcile actual remote history before asking to apply anything.

## Restart the isolated review

Leave these running in separate terminals from the repository root:

```sh
node backend/local/vendor-milestone.mjs
```

```sh
cd frontend
npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5190 --strictPort
```

On an empty restarted API, from the repository root, run once:

```sh
node backend/local/seedWebReviewDemo.mjs
```

This seeds M3/M4 then the Stage1 invoice/other-business examples. It refuses a non-simulated health mode. Restarting API4011 erases all local data; rerunning a seed against an already populated API is not supported. Normal frontend5173/backend4000 use configured Supabase and are separate; the fake credentials do not work there. No remote changes occur from these commands.

## Evidence status

Final automated counts and cleanup results are in [Stage1 report](vendor-platform-m5-stage-1.md). Browser coverage combines actual UI journeys with shared API/SQL fixture setup; the single-service test also carries one service through acceptance, progress, both scan orders, duplicate/reversal, comparison, office delivery, invoice, distinct-finance approval/payment, staff reset/deactivation and owner statement. It is not a claim that every setup step was entered through UI or that real Supabase was tested.

- [ ] User has reviewed all roles/screens above.
- [ ] Requested UI/workflow changes accepted.
- [ ] Draft inventory reconciled with authorised remote history and finalised.
- [ ] Explicit migration/configuration/test-data approval received.
- [ ] Stage2 real-provider/device/concurrency acceptance complete.
- [ ] Final web workflow signoff received. Mobile remains separate and unstarted.

### Running the automated browser suite

Run it against a newly started, empty isolated API before seeding manual review data. Its shared captured-email inbox is intentionally memory-only; reusing an API populated by an earlier suite can contaminate email-count assertions. After tests, restart only port4011 and seed the manual review package again. Do not reset the normal application/database.

## Revised milestone1 review — 1 December2026

Weekly defaults now open on Current with Upcoming/History tabs, readable dates, details and audited end/cancel actions. The main seed also loads current Monday, upcoming Wednesday, expired Monday and cancelled Friday examples. Upcoming/cancellation eligibility follows the first actual matching weekday. Existing published counts/scans/invoices remain preserved; changed unpublished drafts need an explicit refresh. Review [milestone1 handover](vendor-platform-revision-milestone-1.md), including replacement steps and known minor limits, before expanding to automation. Prior test counts above are historical; final revised milestone1 checks are381backend/29browser/build passing. Native/production acceptance remains pending.

## Revised milestone3 — manual daily operations

Primary admin navigation now has **Daily meals** (`/vendor-operations`) and **Weekly setup** (`/vendor-weekly`). In the actual isolated app these have `/app` prefixes; use the existing local-role login credentials. Choose25Nov2099/Lunch for published counts or2Dec2099/Lunch for accepted/dispatched/delivered service; Today can show missing configuration because main fixtures use future dates. Opening/filtering the read summary must not materialise a draft or send mail. Use Load counts explicitly for a configured uncreated service, then review/publish manually. Test stale publication, rejection, separated statuses, unavailable-read clearing and visible-filter Refresh. See [M3 handover](vendor-platform-revision-milestone-3.md). Older `/vendor-schedule` links still open the compatibility combined page; they are not primary navigation. Automation/milestone2 remains deferred.

## Revised milestone4 — role workspaces

The credential table above is unchanged. Internal role sign-in now opens useful role-specific Overview cards. Owner home adds services/scanners, staff onboarding and selected-month finance; full staff lands on **Staff workspace / Overview**, with assigned services as a separate link. Use25Nov2099 for the published service/scans and2Dec2099 for December invoice examples. Workspace date means selected day plus six service days; scan totals mean selected day only; invoice totals mean selected month only. Follow a task and verify the correct destination date/month. A disabled preparation/delivery feature must not offer its mutation task. Refresh after permission/deactivation failures must clear private data; an older successful owner context response must not restore it. Normal dashboards additionally require the separately reviewed/applied0075; the review API loads it in memory only. Current local evidence396backend/39browser/build pass, not native acceptance. Read [M4 handover](vendor-platform-revision-milestone-4.md) for role steps and the two minor limitations. M2 automatic release and mobile remain deferred.

## Revised M5 acceptance additions

- [ ] Human review: Admin25Nov2099 → Owner same service → Staff/Office independent scanners → Facility delivery → Finance December2099 → Other-owner isolation. Record expected/observed behavior in the revised M5 report. Automated tests do not tick this human-review box.
- Automated combined checks now explicitly compare5 published meals against2 scans per side,₹525 approved billing and an approved-edit409; cancellation preserves paid history.
- Revised emails are checked against exact published lines for one owner and one internal audience each revision. Old revision/current version must fail; actual UI accepts the latest revision while retaining rejection history.
- Real email caller/old-report coexistence, native Auth, migration history, physical devices and real DB races remain open. The local Capture local count emails control is on the compatibility allocation page, reached from Review weekly allocation/Open allocation and counts. Fictional scan tokens is a separate local administrator helper. Neither is a normal product action.
- Never assume Publish count starts an email scheduler. It publishes to the portal; the dedicated existing email endpoints need separately approved invocation/configuration. No cron was changed.

## Service-based staff assignment review

Owner → Services →25Nov2099/Lunch → Serving staff. Review assigned/access-unavailable states, optional empty-team Dispatch, per-person reason/confirmation and Change staff after dispatch (2Dec2099 seeded example). Setup should return to the same owned service. Removed staff lose future scans, not their old history; owner/office/finance rules stay separate. Read [service-staff handover](vendor-platform-service-staff.md). Native/production and user acceptance remain pending; photo check-in is not implemented.
