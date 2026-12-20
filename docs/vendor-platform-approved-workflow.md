# Proposed vendor workflow — approval pending

Status25 November2026: **NOT APPROVED FOR PRODUCTION. M5 Stage1 local review only; Stage2 and user signoff pending.** The filename is a handover destination, not evidence of approval.

1. Admin invites an external owner and creates their business. Existing employee/vendor identity conflicts are resolved by admin, never silently converted.
2. Owner accepts the invitation, chooses a password and enters Vendor access without employee/Invoice enrollment. One active vendor membership per external identity.
3. Owner creates phone/password staff. System generates a temporary password shown once; owner shares it directly. No SMS. Staff must change it and log in freshly before operational use. Real native capability remains unverified until Stage2.
4. Owner grants scanning and assigns individual services. Owner has implicit scanning scope for their own business; staff has no finance, owner count acceptance or dispatch authority.
5. Admin publishes counts/rates/extras as an immutable revision and roster snapshot. Owner reviews/accepts the current revision and marks preparing/dispatched. Revised counts require new review; email failures do not erase publication.
6. Office and vendor independently confirm each booked meal. Owner/staff share one vendor-side count. Either order works; same-side duplicates do not inflate totals. Scope, current booking/revision and approved time window are checked server-side.
7. Authorised corrections reverse a scan with a reason and version, preserving audit. Comparison shows active sides, matched/unmatched evidence and historical/revision warnings. Meal choice is part of matching. Extras do not create fake booking tokens.
8. Office records delivery result/status with a reason; correction authority remains role-limited. No delivered-quantity form is introduced.
9. Owner submits invoice/attachment for eligible published services. Finance reconciles with published quantities/rates/extras and existing response/delivery rules. Office/vendor scan totals never recalculate billing. Approved history is locked; financial corrections require an audited adjustment.
10. Finance records external payment metadata/proof. Partial/full payment, reversal and reconciliation are audited. Owner can read their own statement; staff/other businesses cannot access finance or files.
11. Owner reset invalidates old staff access before issuing a new once-only temporary password; reactivation does not restore old credentials/admissions. Failures remain held for review. Direct SDK recovery/refresh/native trigger behaviour must pass Stage2 before enablement.
12. Sign-out and identity-mode switching clear sensitive state. Both future mobile and web use these same Snackify APIs; mobile starts only after final web approval.

## Review decisions retained

Published-count billing; separate employee/vendor identities; one active membership; India default; preparing/dispatched; two independent scan sides; generated temporary staff passwords; reasoned audit corrections; no real notifications/cron or mobile changes in Stage1. Unknown historical actor/shift is not guessed. Ambiguous data and missing configuration fail closed.

## Signoff record

- Local implementation/automated evidence: see [Stage1 report](vendor-platform-m5-stage-1.md).
- User role-by-role UI review: pending.
- Operational settings and historical-data mapping: pending.
- Exact applied migration history/checksum reconciliation: pending.
- Production migration/configuration and controlled test identity approval: pending.
- Native Auth, real device and multi-connection acceptance: pending.
- Final approved version/date/approver: **not supplied**.

No blank/pending item is treated as implied approval by local tests or a request to continue Stage1.

## Revised M5 manual clarification —1 December2026

The current local workflow uses manual count publication. Admin's Publish count updates the owner portal, not a scheduler. The existing vendor email preparation/retry endpoints need approved caller/provider/TO-CC/coexistence configuration; old internal report cron does not call them automatically. Internal and owner final-count emails use one frozen revision, but local captured messages do not prove real delivery. Optional timed internal review/buffer/release remains deferred. Latest practical walkthrough: [revised M5 report](vendor-platform-revision-milestone-5.md). All approval fields above remain pending; original real Stage2 is not completed by this local package.

## Service-side assignment local refinement

Owners now assign/change individual staff from the selected published service, before or after dispatch. Every change has a reason/audit; assignment is optional for Dispatch because owner scanning remains. Staff account creation/reset/deactivation and global permission setup stay on Staff; old assignment entry stays compatible. Removal denies future access while history/financial snapshots remain. Photo attendance is still a separate planned feature. See vendor-platform-service-staff.md. Real/human approval fields remain pending.
