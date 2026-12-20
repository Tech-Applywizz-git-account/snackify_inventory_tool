# Controlled live acceptance and mobile handoff

**Not executed or authorized by preparing this matrix.** Each row needs a named operator, approved account/service scope, timestamp, expected/observed result and redacted evidence. A local pass does not mark a row complete.

## Production-only isolation rules

There is no test Supabase project. Local application code pointing at the production project still writes production. Do not run memory preview seeders, `__local` helpers, fictional account lists,2099 clocks or demo SQL there.

Service allocation is by date/shift, not a separate test tenant/calendar. A vendor name beginning TEST does not isolate shared employee bookings, weekly overlap checks, old reports or billing. Reserve an explicitly approved unoccupied date/shift/calendar slot or use a consented legitimate pilot service. Staff camera/scanning acceptance must happen during the actual approved service time—never replace the production clock to simulate it. Confirm effects on existing bookings, recipients/reports, invitations/recovery notifications and external integrations first.

If a test cannot be safely isolated, leave it unverified and keep the affected activation held. For financial writes use finance-approved genuine pilot evidence or explicitly approved accounting test records with a reporting/reversal plan; marking a fake payment is not harmless because it enters persistent finance history. Do not alter real invoices/orders/employees merely to fill a test box. Audit/approved history is retained; cleanup is not wholesale deletion.

Owner/staff identities are separate from employees, one active vendor membership each; use approved unused addresses/numbers. Agree who controls passwords/mailboxes/phones and what notifications may occur. No shared test secret or real bearer token in screenshots/logs. Image tests need approved non-sensitive camera content or consented staff photography; use no unrelated employee images.

## Acceptance matrix

|ID|Who / action|Required result|Gate / evidence status|
|---|---|---|---|
|L01|Existing employee + existing mobile + legacy user sign in/refresh/logout|Old access/session/booking routes keep intended behavior; no accidental vendor role/account conversion|Pending; existing-app gate after shared schema change|
|L02|Approved signup/guest cases and existing view APIs|Ordinary company/Gmail allowance preserved; invited Gmail vendors bypass staff cap; backend view reads succeed; anonymous/guest identity boundary intentional|Pending native + deployed consumers; separate guest-auth defect remains tracked before public activation|
|L03|Admin invites unused external owner; owner accepts via Vendor access|No Invoice/employee account prerequisite; own business only; conflict asks admin to resolve; approved invitation/redirect destination|Pending designated mailbox/capture approval|
|L04|Owner recovery plus direct native-provider password path|Old credentials fail; application authorization denies stale/revoked sessions across current clients; approved reset completes safely; recovery cannot bypass the server generation/hold contract|Pending native/direct-SDK proof; no custom replacement session infrastructure added|
|L05|Authorized narrow no-SMS phone/password probe|Native creation/login works with intended configuration; no actual SMS/reset/configuration outside approved scope; confirm the provider gate only after result|Pending reserved operation/probe review; public staff API intentionally blocked while unverified|
|L06|Owner creates staff; staff first password change|Restricted bootstrap cannot operate; new unique password required; full session only afterward; no silent employee-account conflict conversion|Pending native staff scope|
|L07|Owner staff reset/deactivate/reactivate during two active sessions|Old password/session operations rejected; deactivation denies access; reactivation uses new temp credential/change; already recorded history retained|Pending immediate API denial + refreshed/native session observations|
|L08|Refresh/logout/Employee↔Vendor switch, repeated app launches|Correct role restored; logout/mode switch clears sensitive state; no privilege/cached photo leak; current deployed web and employee mobile remain compatible|Pending native/token/client lifecycle|
|L09|Owner assign/change/remove before/after dispatch|Only eligible own staff, reason/audit/version checks; dispatch remains possible without staff; removed staff denied; replacement needs its own assignment/check-in|Pending designated service|
|L10|Admin previews/publishes/revises; owner responds/prepares/dispatches|Frozen published snapshot visible only to assigned vendor; stale response rejects; accepted-revision locking honored where release policy enabled; preparing/dispatched retained|Pending manual pilot first; response deadline/cutoff agreement|
|L11|Staff camera check-in before/start/end; reset/assignment removed during upload|Only assigned permitted full-session staff; once/service; database deadline enforced; pending/error/expired lease never unlocks; late camera/encoding cannot restore cleared media|Pending actual time/camera/private Storage; no gallery/offline bypass|
|L12|Owner photo view; other owner/staff/admin/finance/office attempts|Captured business's current active owner only; no public URLs; denied/late response clears preview; historical removed staff retained; expiry blocks read|Pending native private Storage/API authorization; server cannot attest camera liveness/location|
|L13|Office and vendor scan same eligible token; duplicate/reversal/revision/cutover|Independent sides, one active confirmation per side; authorized reasoned reversal; staff check-in gates only staff new confirmations; owner/office/history/exact replay still correct|Pending trusted roster/legacy provenance, real scan window, compatible readers|
|L14|Owner submits/revises; finance returns/approves/adjusts|Exact published quantities/rates/extras; approved snapshot locked; revisions/adjustments audit; file private; scans do not change bill|Pending approved financial evidence/document scope|
|L15|Finance records/reverses payment; owner statement; reconciliation hold|No actual transfer from app; recorded external evidence/balance correct; reasoned reversal/hold clearance audited; stale versions reject; financial roles only|Pending finance approval/reporting plan; no fabricated real-accounting history|
|L16|Worker release at cutoff/late cutoff, duplicate invocation/missing setup|Within configured window publish valid service once with system provenance; missing/late/setup/conflict held for admin; manual publication preserved|Pending caller type/date/time/secret/cadence; no cron configured|
|L17|Count mail/internal report coexistence/retry/ambiguous failure|Both copies same revision, owner scoped; publish survives failure; no duplicate/obsolete sends; max3 lifetime attempts; ambiguous provider result reviewed|Pending approved addresses/provider/caller; old report alone is not new vendor sending|
|L18|Private invoice/proof/photo upload/read and maintenance cleanup|Correct native limits/permissions; same-key retry protected near lease expiry; expired/abandoned object cleanup bounded/retryable; no valid confirmed photo deletion; metadata/history retained|Pending managed privileges/API/concurrent requests, retention/operator and crash-after-abort reconciliation|

Each row is currently **pending live verification**, even where corresponding local automated tests passed. Record PASS/FAIL/UNVERIFIED with evidence; failures get an issue and corrective baseline rather than an undocumented production hotfix.

## Staged enabling

- **Schema gate:** fresh metadata/history, approved backup/recovery, executor/window/exact17 hashes and matching deployment pair. Installation keeps8 SQL policy rows and feature runtime flags off.
- **Existing-app gate:** L01/L02 smoke checks on deployed/current clients before new vendor activation.
- **Owner/native gate:** L03/L04 and approved mail/redirect destinations; isolate admin/owner pilot access. Staff/recovery can remain off until their specific proof.
- **Staff/camera/scan gate:** L05–L13/L18 plus real device/runtime/retention and compatible reader/cutover readiness. No PROVIDER_VERIFIED acknowledgement from mocked tests.
- **Finance gate:** L14/L15/private-file parts ofL18 with finance owner signoff.
- **Automation/mail gate:** L16/L17 and approved caller/coexistence/times. May be enabled after manual pilot; existing cron schedules are not changed by this plan.
- **Mobile implementation gate:** core API/business workflow agreed, shared native identity/session/tenant boundaries and required camera/scanning/files pass. Mobile can then be integrated for stakeholder review without waiting for every web cosmetic change. Do not require web-only polish signoff as a substitute for mobile feedback.
- **Broad/public activation gate:** stakeholder signoff, safe operations and all applicable live cases/issues—including separately tracked guest-auth release disposition—resolved/accepted. Backend readiness is not proof that native mobile navigation/camera/session integration exists.

## Evidence/cleanup record template

|Case|Operator|Approved identity/service|Time/zone|Observed result|Evidence/issue|Cleanup disposition|
|---|---|---|---|---|---|---|
|Not started|||||||

Revoke temporary sessions, deactivate designated test identities/businesses when finished and follow approved document/photo retention and cleanup. Do not delete audit, approved/paid snapshots or broadly remove Auth users with historical references. Record any retained pilot/history and consent/privacy handling. Real notifications/provider/settings/deployment/SQL changes need separate explicit authorization; none occurred here.
