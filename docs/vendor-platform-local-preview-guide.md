# Complete local vendor preview guide

This guide covers the simulated local data provider. The V2 workspace is the only app UI. For the production-shaped nine-table preview, use the compact browser test configuration.

## 1. Start here

- Actual web Vendor login: http://127.0.0.1:5190/app/vendor/login
- Internal role login: http://127.0.0.1:5190/local-role-login
- Actual app Employee/Vendor entry: http://127.0.0.1:5190/app/
- Local captured invitation/recovery/count-email inbox: http://127.0.0.1:5190/local-inbox
- API health: http://127.0.0.1:4011/health — must say `simulated-supabase`.

The preview uses simulated data and captured email. The browser displays product routes under `/app`. The local role sign-in and inbox support workflow testing.

For the simplest review: **Admin → Owner → Staff → Office → Finance → Other owner**. Review one section at a time. Use Account menu → Sign out between accounts. Separate tabs share login; for simultaneous roles use different browser profiles or browsers, for example Chrome for owner and Safari for staff.

### Direct shortcuts after sign-in

Use the matching role first; these links do not bypass login or permissions. Dates/month are preselected where supported.

|Role / screen|Direct local link|
|---|---|
|Admin Daily meals,25Nov|http://127.0.0.1:5190/app/vendor-operations?from=2099-11-25&to=2099-11-25|
|Owner selected main service|http://127.0.0.1:5190/app/vendor/services?from=2099-11-25&to=2099-11-25&service_id=e5f9551b-7cac-482f-b2ef-892fc3abd0c3|
|Owner/staff main scanner|http://127.0.0.1:5190/app/vendor/services/e5f9551b-7cac-482f-b2ef-892fc3abd0c3/scan|
|Office main scanner|http://127.0.0.1:5190/app/vendor-office/services/e5f9551b-7cac-482f-b2ef-892fc3abd0c3/scan|
|Owner December invoices|http://127.0.0.1:5190/app/vendor/invoices?month=2099-12|
|Finance December invoices|http://127.0.0.1:5190/app/vendor-finance?month=2099-12|
|Finance December payments|http://127.0.0.1:5190/app/vendor-payments?month=2099-12|
|Owner December statement|http://127.0.0.1:5190/app/vendor/statement?month=2099-12|
|Second owner December service list|http://127.0.0.1:5190/app/vendor/services?from=2099-12-16&to=2099-12-16|

Service-ID shortcuts last only while this API's memory dataset exists. The review home contains older milestone helper text; use this current guide's invoice names, dates and latest attendance/automation explanation.

## 2. Credentials and which login to use

All accounts below were verified against the running local API. These are fictional and are not production credentials.

|Role|Identifier|Password|Login page / selection|
|---|---|---|---|
|Leadership / main admin|admin@example.com|LocalAdmin123!|Internal role login|
|Platform admin|platform-admin@example.com|LocalPlatformAdmin123!|Internal role login|
|Main vendor owner|staff-demo-owner@example.com|StaffOwnerPassword123!|Vendor login → **Owner**|
|Vendor staff|India **+91**, phone **9900000101**|StaffDemoPassword123!|Vendor login → **Staff**|
|Office|office@example.com|LocalOffice123!|Internal role login|
|Facility manager|facility@example.com|LocalFacility123!|Internal role login|
|Finance|finance@example.com|LocalFinance123!|Internal role login|
|Second vendor owner|other-owner@example.com|OtherOwnerPassword123!|Vendor login → **Owner**|
|Employee permission-check fixture|employee@example.com|LocalEmployee123!|Internal role login; vendor management should be denied|

For staff, keep **Country code = +91** and enter **9900000101** in Phone number. Do not put +91 into both fields. No SMS is sent. The provided staff account has already completed its initial password change; create a fresh staff account to review that step yourself.

Internal role login simulates an already verified employee session/MFA so that you can inspect role access. It does not prove real Outlook/employee login. Facility is for delivery work, not the office scanner. Finance has no staff-photo or scanning access.

Changing/resetting/deactivating a demo account changes this memory dataset. Its listed password may then stop working. Prefer a newly created spare staff account for reset/deactivation exercises.

## 3. What dates and values to select

Most empty screens are caused by the date/month filter. **Do not leave Today selected for the future examples.** On a daily/service/scanner page, set both **From date** and **Through date** to the date below, then Refresh/Apply filters. Choose **Lunch** or `day`, not Dinner.

|What you want to review|Date / month|Business / record|Current purpose|
|---|---|---|---|
|Main owner/staff/office flow|**25 November 2099**, Lunch|Demo Staff Kitchen|Existing published service; main account/assignment/check-in/scanning example preserved|
|Submitted invoice and review|**2 December 2099**, Lunch; billing month **December 2099**|`demo-review-open`|Accepted, prepared/dispatched and office-delivered example; invoice submitted, not yet approved|
|Paid invoice and history|**9 December 2099**, Lunch; billing month **December 2099**|`demo-review-paid`|Approved ₹525 invoice with ₹525 recorded payment and ₹0 outstanding|
|Vendor isolation|**16 December 2099**, Lunch|Other Review Kitchen / second owner|Second vendor's published service; first owner should not see it|
|Automatic-release example|**1 July 2099**, Lunch|Demo Staff Kitchen|Unpublished draft; automatic policy is currently **off**; optional mode in section 10|
|Manual review-window example|**8 July 2099**, Lunch|Demo Staff Kitchen|Unpublished draft for manual publication/review-window exercises|
|Weekly defaults|Weekly setup → **Current / Upcoming / History**|Demo Staff Kitchen|Current Monday, upcoming Wednesday, ended Monday and cancelled Friday examples|

Current weekly examples were prepared relative to the 3 December 2026 review date: Current Monday begins26November2026; ended Monday covers5–12November2026; upcoming Wednesday is23December2026; cancelled Friday is1January2027. Future2099 single-date defaults also appear in Upcoming. Historical arrangements remain for audit rather than being deleted.

The main camera/scanner demonstration uses a fixed local clock: **25 November 2099, 1:01 pm IST**, inside its **1–2 pm** service. This is deliberate; you do not need to wait until2099. Merely selecting a different date does not move the attendance clock. Review staff check-in on25November; later finance dates are for invoice/delivery examples.

Standard published Lunch quantities in these examples:

|Choice|Booked|Extras|Prepare|Rate|Amount|
|---|---:|---:|---:|---:|---:|
|Vegetarian|2|2|4|₹100|₹400|
|Non-vegetarian|1|0|1|₹125|₹125|
|Total|3|2|**5**||**₹525**|

Billing uses the published preparation quantities/rates/extras, not office or vendor scan totals. Extras do not create fake employee QR tokens.

## 4. Admin / leadership — what each menu is for

Sign in as admin@example.com through Internal role login. The actual app opens vendor Overview.

|Select|What to do / what to expect|
|---|---|
|**Overview**|Set Workspace date25Nov2099 and refresh. Use its context links to the relevant work. Summary cards are bounded previews, not every historical record.|
|**Businesses**|See Demo Staff Kitchen and Other Review Kitchen. Create another fictional business/owner if reviewing onboarding. Use a new example.com email; do not reuse an existing employee identity. Open its captured invitation in Local inbox, choose a password, then sign in through Vendor access. Resend/recovery status actions are here.|
|**Weekly setup**|Current shows the regular Monday arrangement; Upcoming shows scheduled future arrangements; History shows ended/cancelled ones. Review vendor, Lunch/Dinner, dates, rates, extras and confirmed operational times. Add weekly default creates an arrangement; it does not itself publish a count or confirm a meal scan. End/cancel retains history and does not rewrite published services.|
|**Daily meals**|Set From/Through25Nov2099 → Meal shift Lunch → **Apply filters**. Follow published count, owner response, preparation/dispatch, office delivery and email state separately. **Review counts** opens the selected service. The main example is already published; July drafts are for reviewing publication without changing it.|
|**Deliveries**|Choose25Nov2099 to record the observed whole-service result and reason. Administrative corrections append history.2Dec/9Dec already have Delivered examples.|
|**Invoices**|Billing month December2099 → Refresh invoices. `demo-review-open` is submitted; `demo-review-paid` is approved/paid. Admin can review the same financial actions as finance.|
|**Payments**|Statement billing month December2099. Open the approved paid invoice and inspect payment and balance evidence. This records external money movement; it does not send money.|
|**Office scanning**|Select25Nov2099 in both date fields → choose Lunch → Open scanner. This is the office confirmation side, independent from vendor scanning.|
|**Scan comparison**|Filter25Nov2099/Lunch. Compare office-only, vendor-only and matched confirmations; see section7.|

**Service count publication** means saving/releasing a dated frozen count revision to the assigned vendor. It is not employee booking, staff assignment, check-in or a meal scan. Opening a page or viewing a preview does not publish anything. Use an explicit Publish now/Send count action where offered. A later published revision is new history; it does not rewrite an approved invoice.

The main25Nov owner has already accepted its published count in this running dataset. If Accept count is absent, continue with the next available preparation/dispatch action; do not assume the page is broken.

## 5. Vendor owner — services, staff and privacy

Sign in as staff-demo-owner@example.com through Vendor login → Owner.

1. **Overview:** select Workspace date25Nov2099 and refresh. This is your business summary, not the admin workspace.
2. **Services:** From25Nov2099 / Through25Nov2099 → Refresh services → select Lunch.
3. **Count response:** review revision/quantities. If awaiting response, Accept count or reject with a reason. If already accepted, review the status/history instead. A stale acceptance cannot accept a newer revision silently.
4. **Preparation:** after acceptance, use Mark preparing, then Mark dispatched as available. Dispatch is separate from office delivery confirmation.
5. **Serving staff:** view assigned staff; Assign staff/Change staff/Remove requires a reason. Routine service assignment is here. Account creation/global permissions remain on Staff. Assignment can be changed after dispatch; previous actions stay audited. Dispatch does not require assigned staff because the owner can scan.
6. **Staff check-ins:** see assigned people who have not checked in and confirmed attendance/time; View photo appears only when a retained photo exists. Removed staff attendance remains in history. Only the current authorized owner of the captured business can download the photo.
7. **Scan vendor meals / Scan meals:** owner can scan for their business without a staff attendance photo. The normal vendor-side scan window and eligible published booking rules still apply.
8. **Scan comparison:** review office/vendor differences for your business.
9. **Invoices:** select December2099. Open `demo-review-open` to inspect a submission and `demo-review-paid` to inspect the locked approved version. Download invoice attachment gives you a fictional sample PDF. For a new submission, use a unique invoice number, date, matching published service, amount and attachment. The25Nov service can be explored under November2099; do not invoice the same service twice.
10. **Statement:** Statement billing month December2099. You can see approved amount, adjustments, net paid and outstanding; the owner cannot record a finance payment.

### Staff account actions

Owner → **Staff**:

- Add staff: name, phone (India +91 by default) and action reason → Create staff account. A generated temporary password appears once; you do not type it into the creation form.
- Staff's first sign-in requires choosing a new password before operational access. No SMS.
- Permissions and services: grant scanning permission and, separately if wanted, reversal of that staff member's own scans. A scanning grant alone is not a service assignment.
- Services → select the meal → Serving staff: assign the person to that particular service.
- Reset password: enter a reason → Confirm reset. The owner does not type the replacement password; a new temporary password is generated and shown once. Old credentials/application access are invalidated by the implemented guards, and a fresh password change is required. Native Supabase behavior remains a live-test gate.
- Deactivate staff: reason → confirm; future operations should be denied. Reactivation generates fresh temporary credentials rather than restoring an old password.

Use a spare fictional number for this exercise, for example India +91 /9900000102, and copy its newly displayed temporary password. Reset/deactivation of9900000101 will intentionally invalidate the guide's staff password.

## 6. Vendor staff — camera check-in and meal scanning

Vendor login → **Staff** → Country code+91 / Phone9900000101 / Password StaffDemoPassword123!.

1. **Assigned services:** From25Nov2099 / Through25Nov2099 → Refresh assigned services. Only permitted, assigned published services should appear.
2. Select **Scan meals** on the service, or use the Scan meals tab → same date → Open scanner.
3. **Service check-in:** Open check-in camera → Take photo → review → Confirm photo check-in. Meal-token/QR controls stay locked until the server confirms it.
4. If already checked in for that service, the saved time appears; no second photo is needed on reload or another sign-in.
5. Then paste a fictional meal token and Confirm vendor meal, or scan a camera QR if you have one displayed on another device.
6. Staff can see assigned-service scan comparison. They cannot see invoices, owner staff-management actions, other businesses or download attendance photos.

A new camera photo is mandatory for attendance. There is no gallery/file fallback, manual override or offline queue. Camera permission/HTTPS-or-localhost is required. This is not face matching, location proof or server-verifiable camera liveness.

Only service time allows staff check-in/new staff scans. Dispatch alone does not unlock scanning. Replacement staff need their own check-in. An unassigned person or someone without permission must be denied even if they previously checked in.

The default review staff has **Reverse own scans disabled**. A disabled reversal button is expected; an owner must explicitly grant it if you want to review authorized own-scan reversals. A permitted reversal requires a reason, retains history and does not change the published bill.

## 7. Get fictional meal tokens; review both scan counts

There is no full employee booking/QR-generation workflow in this isolated vendor API. It seeds synthetic employee bookings. Use the helper tokens rather than real employee data.

1. In an administrator helper window open http://127.0.0.1:5190/vendor-local.html?next=%2Flocal-scan-fixtures . Sign in with admin@example.com / LocalAdmin123! if asked. This helper has its own local sign-in, separate from the actual `/app` UI.
2. On **Fictional scan fixtures**, Meal date =25Nov2099 → **Load fictional services** → **Prepare2099-11-25 day** (the button may show a space between date/shift).
3. Copy Fictional meal token1,2 or3 from its text area.
4. Return to the already signed-in staff/owner or office scanner and paste a token. Every side requires a server response; copying a token does not confirm a meal.

A useful sequence on a service with no existing confirmations:

|Action|Expected result|
|---|---|
|Office confirms token1|Office1 / vendor0|
|Vendor owner OR checked-in staff confirms token1|Office1 / vendor1; matched1|
|Office confirms token2|Office2 / vendor1; office-only1|
|Vendor confirms token3|Office2 / vendor2; vendor-only1|
|Repeat an already confirmed token on the same side|Already confirmed; count does not increase|
|Authorized user reverses a confirmation with reason|Only that side's active count decreases; audit remains|

Your earlier review may already have recorded scans; inspect current totals before comparing exact numbers. Owner and staff share the single vendor-side count; they do not each get another confirmation for the same booking. Office is a separate side.2extras have no employee token. Billing still uses5prepared/₹525.

Preparing helper tokens moves the **local scan clock** to that chosen service. For this main camera exercise keep preparing25Nov2099. Preparing a different date can make the old scanner show its window closed; prepare25Nov again. The helper does not move the separate attendance clock.

## 8. Office and facility

**Office:** Internal role login → office@example.com.

- Overview: select25Nov2099 and refresh.
- Deliveries: From/Through25Nov2099 → Refresh deliveries → select Lunch → Delivered or Not delivered → observation reason → Record delivery result.
- Office scanning: same date → Open scanner → paste a token from section7 → Confirm office meal.
- Scan comparison: same date/shift; review matched and one-sided records.
- If a delivery correction is unavailable, use admin for an audited correction; office does not inherit all administrative rights.

**Facility:** Internal role login → facility@example.com.

- Overview and Deliveries are available.
- Use25Nov2099 for pending delivery,2Dec or9Dec for delivered history.
- Facility is not an office-scanning, finance, business-invitation or owner-photo role.

There is no separate typed delivered-quantity basis for billing here. Whole-service delivery outcome/history, office meal scans, vendor meal scans and published billing are different records.

## 9. Finance — review, payment and statements

Internal role login → finance@example.com.

### Submitted example

Invoices → **Billing month December2099** → Refresh invoices → **demo-review-open**.

- Inspect published service lines, declared total ₹525, attachment and service acceptance/delivery evidence.
- Approve invoice locks the approved snapshot. To exercise return/revision instead, Return invoice with a clear Review reason; owner then uses Revise returned invoice and submits a new version.
- Choose one path for this example; approving/returning changes its current state. Use its history to review previous actions.

### Paid example

Invoices → December2099 → **demo-review-paid**.

- Already approved; ₹525 net paid, ₹0 outstanding.
- Inspect approval, original saved lines, attachment and payment history.
- Approved invoice data is not edited in place. Record approved adjustment requires an amount, reason and explicit confirmation; a credit is negative.

Payments → **Statement billing month December2099** → Refresh statement → select the invoice.

- Once you approve the open invoice, use its unpaid balance to review Record an external payment: amount, payment date, method, unique reference, note and optional proof.
- This records a payment already made; no bank/UPI transfer occurs.
- The paid example demonstrates a cleared balance. Reverse a recorded payment only as an intentional exercise with the required reason; it appends a reversal and changes the balance.
- If a service/count/delivery change creates a hold, inspect the reconciliation evidence. Clear reconciliation hold requires a reason and explicit reviewed-evidence confirmation. A stale balance/version requires refresh, not blind retry.

Owner Statement is read-only financial visibility. Staff, office and facility do not gain invoice/payment/photo permissions.

## 10. Counts, email and optional automatic-release review

### What is ready now

- The2Dec2099 published count has had its **two fictional email copies captured**: one internal final-count copy and one vendor-owner copy.
- Open Local inbox and find the2Dec count messages. Both use the same published revision/quantities; the owner copy contains only its assigned service information and portal link.
- Daily meals → select service → review its email status. Pending/sent/failed/review states are separate from published count status. Sending failure must not erase a published count.
- Duplicate/obsolete task protection and bounded retries are implemented. There is no infinite email retry loop. Sent means provider acceptance in real use, not proof somebody read the email; here the provider is simulated.
- Existing internal Meal bookings report TO/CC rules are reused by production code. The isolated demo supplies fictional internal addresses; it is not a full live operations-recipient-settings editor.
- Telegram/Teams and additional response/dispatch/delivery notifications are not newly implemented in this milestone.

### Why a draft does not automatically publish while you wait

Automatic release is implemented, but the **local release policy is currently off and no scheduler is configured**. Selecting a review time in a form is not a scheduled caller. The backend release endpoint must be invoked by an approved caller in production; no production cron was changed.

The July drafts are prepared for this optional local exercise. You can skip the command section and review all other features normally. These commands target only the memory API and use fictional local credentials/secrets. Do not substitute a production URL or real secret.

**A. Enter the1July automatic-review example:** run in a terminal. It sets a synthetic9pm previous-day clock with a9:30pm cutoff. Leave1July unpublished if you want to see automatic publication.

```sh
LOCAL_REVIEW_TOKEN="$(node --input-type=module <<'JS'
const base='http://127.0.0.1:4011';
const health=await(await fetch(base+'/health')).json();
if(health.mode!=='simulated-supabase')throw Error('Disposable preview required');
const response=await fetch(base+'/__local/admin-login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'admin@example.com',password:'LocalAdmin123!'})});
if(!response.ok)throw Error('Local login failed');
console.log((await response.json()).access_token);
JS
)"
curl -sS http://127.0.0.1:4011/__local/release-fixture \
  -H "Authorization: Bearer $LOCAL_REVIEW_TOKEN" -H 'Content-Type: application/json' \
  -d '{"enabled":true,"now":"2099-06-30T15:30:00Z"}'
```

Admin → Daily meals → From/Through **1July2099**, Lunch → Apply filters → Review counts → Review current count. Ready for review/cutoff information should appear. The prepared response deadline is10:30pm, after automatic cutoff plus grace. You may review quantities without publishing them.

**B. Move the synthetic clock to9:30pm and invoke the local release worker once:**

```sh
curl -sS http://127.0.0.1:4011/__local/release-fixture \
  -H "Authorization: Bearer $LOCAL_REVIEW_TOKEN" -H 'Content-Type: application/json' \
  -d '{"enabled":true,"now":"2099-06-30T16:00:00Z"}'
curl -sS http://127.0.0.1:4011/api/cron/vendor-count-release \
  -H 'Authorization: Bearer local-release-secret-for-preview-only-12345' \
  -H 'Content-Type: application/json' -d '{"meal_date":"2099-07-01","shift":"day"}'
```

Refresh Daily meals: it should show automatic publication if you did not manually publish first. Repeating the same worker request must not create another revision. If manually published first, it retains the manual result.

To capture only fictional emails for that newly released service:

```sh
curl -sS http://127.0.0.1:4011/__local/count-email \
  -H "Authorization: Bearer $LOCAL_REVIEW_TOKEN" -H 'Content-Type: application/json' \
  -d '{"meal_date":"2099-07-01","shift":"day"}'
```

For a separate manual example, set local release clock to `2099-07-07T15:30:00Z` with the same release-fixture request, then choose **8July2099** in Daily meals → Review counts → Review current count → reason → Publish now. This is the explicit manual path during the review window.

**C. Restore normal review mode when finished:** do this before returning to the November/December workflow. It turns off only the synthetic release policy; it does not erase the July publication.

```sh
curl -sS http://127.0.0.1:4011/__local/release-fixture \
  -H "Authorization: Bearer $LOCAL_REVIEW_TOKEN" -H 'Content-Type: application/json' \
  -d '{"enabled":false}'
curl -sS http://127.0.0.1:4011/__local/logout \
  -H "Authorization: Bearer $LOCAL_REVIEW_TOKEN" -H 'Content-Type: application/json' -d '{}'
unset LOCAL_REVIEW_TOKEN
```

The scheduled-caller/retry-worker deployment remains a launch task; these requests configure no cron. Existing internal report scheduling and new published-count email behavior still need their approved coexistence configuration.

## 11. Onboarding, recovery, navigation and access checks

|Review|Where / expected behavior|
|---|---|
|New owner invitation|Admin → Businesses → new fictional business/email → Local inbox → invitation → choose password → Vendor login Owner. No Invoice/employee account prerequisite.|
|Existing identity conflict|Trying to reuse an existing employee/vendor identity must require admin resolution; it must not silently change a role.|
|Owner password recovery|Vendor login Owner → Forgot password? → use a spare demo owner → Local inbox recovery link → choose new password. Existing/native-session revocation and direct provider edge cases remain live acceptance checks. Password changes invalidate the static guide credential for that account.|
|Admin recovery support|Businesses → active owner → recovery status/restart controls as available. Do not reset the main review account unless intentionally testing this path.|
|Mode switching / logout|Account menu Sign out; choose Employee or Vendor entry. Sensitive account state should not follow into the other role. Clicking ApplyWizz header returns to app home; vendor area uses its own role navigation.|
|Second vendor isolation|Sign in as other-owner@example.com → Services →16Dec2099. It sees Other Review Kitchen, not Demo Staff Kitchen's November/December services or photos. Main owner cannot see the second vendor's service.|
|Ordinary employee restriction|employee@example.com via local role login is a permission-check fixture. Vendor management routes should deny access. It is not a real employee booking/login implementation.|
|Legacy check-in compatibility|The actual legacy route is `/app/vendor/meal-check-in`, distinct from new `/app/vendor/.../scan` routes. It still requires an appropriate internal/legacy employee session; external owner/staff do not inherit it. Old-to-new scanning cutover and production historical data need their separate live checks.|

## 12. What this preview does not certify

The local app simulates Supabase Auth, sessions, email and Storage while exercising the prepared SQL/business rules in memory. Real phone/password without SMS, recovery/session invalidation, native grants/Storage/concurrency, physical cameras, deployed image decoder, backup/migration/deployment pairing and operational notification/retention settings remain live acceptance gates. Camera-only UI is not server liveness/location proof.

Actual employee booking remains the existing workflow; the local vendor fixture seeds synthetic bookings rather than exposing the complete employee backend. Main Snackify areas outside this vendor fixture may not have all APIs/data connected. A provider integration or full employee workflow should not be judged by a static screen in this no-env preview.

Photo retention/cleanup is implemented but production duration/operator/cadence are not chosen here. Metadata expiry/deletion and upload-crash reconciliation need live verification. Explicit animated-PNG regression coverage remains a documented minor. The local photo map is memory only; do not use sensitive real documents/photos for reviewing a fictional scenario.

Prepared migrations are **not applied to production**. No real notification, payment transfer, cron setup, mobile change or production setting was made to prepare this guide.

## 13. Troubleshooting and restart commands

|What you see|What to check|
|---|---|
|Empty list|Set both dates to the intended2099 service; choose Lunch; set invoice/statement month to2099-12; refresh.|
|Wrong role/navigation|Sign out through Account menu. Do not assume a new tab is a new login. Use the correct internal versus Vendor login page.|
|Camera blocked|Use localhost/HTTPS and allow browser camera permission. Attendance has no gallery fallback.|
|Scanner window closed|Use25Nov2099 and prepare its fictional tokens again. Token-helper preparation for another service changes the shared local scan clock.|
|Check-in required|Complete that staff member's camera confirmation; owner/office do not use the staff prerequisite.|
|No assigned services|Owner must grant scan permission and assign a published service. Dispatch alone does not assign staff.|
|No View photo button|No confirmed retained photo yet, photo expired, or you are not the captured business owner. Staff cannot download it.|
|Cannot approve invoice|Inspect acceptance, delivery, published revision and declared/expected total evidence; refresh stale data.|
|No outstanding balance on a submitted invoice|Only approved invoices enter the approved payable statement; open/submitted is not automatically a payable amount.|
|Password from guide fails after reset|Use the new temporary/new chosen password; review actions change this in-memory account.|
|Everything vanished after API restart|Expected: memory data and sessions reset. Re-seeding is required; old service URLs then refer to removed records.|

Both servers currently run. To start them manually later, use separate terminals from the repository root:

```sh
node backend/local/vendor-milestone.mjs
```

```sh
cd frontend
npm run dev -- --config vite.vendor-local.config.js --host 127.0.0.1 --port 5190 --strictPort
```

The isolated preview is **API4011 + frontend5190**. Normal `npm start`/4000/5173 with environment files is a different setup and can point at remote services; it does not automatically restore this review dataset.

On a new empty preview, `node backend/local/seedStaffCheckinDemo.mjs` restores the main camera example only. It does **not** restore every finance/weekly/second-vendor example added for this3December guide. The expanded examples are active in the current memory process; ask to restore the complete dataset after a restart. Do not run multiple base seeders into already populated memory or blindly run old seed scripts; they assume different starting states. No server restart or base seeding was used for this guide, preserving the previous main review work.

Full automated suites previously passed443backend /57web after the attendance review fixes. This guide adds documentation and fictional local records, not application code or migrations. All credentials, invoice balances, service examples and server health were checked through the local API. Setup/verification sessions were revoked; user sessions and existing main-service history/photos/scans were not deliberately reset. New local invoice files and emails are fictional and disappear with the API process.

## 14. Record feedback simply

Use: **Role → Menu → Date/invoice → Action → Expected → Observed**.

Example: "Staff → Scan meals →25Nov2099 → Confirm photo → expected token field to unlock, but it stayed disabled."

You do not need to certify native authentication/security yourself. Review whether the work is understandable and matches the real job; note confusing actions, missing information or incorrect behavior. After fixes and agreement, the next stage is the approved migration/rollout package and controlled live verification. Mobile remains last.
