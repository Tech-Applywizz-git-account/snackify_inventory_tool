# M5 Stage 1 — local verification and review handover

25 November 2026. **Stage 1 only. M5 Stage 2, production acceptance and mobile remain pending.**

## What changed

- Staff creation/reset/reactivation explains that a temporary password is generated and shown once. The owner shares it directly; staff must change it. No password-entry field or SMS is needed in the owner's reset form.
- Reversing a scan keeps the same request key when the server succeeds but the response is lost. Retrying the same form avoids a duplicate correction. Refreshing/navigating away still requires checking the latest scan state.
- Added distinct fictional admin, finance, office and facility accounts and actual-app role review entry. Local verified sessions are simulated; this is not proof of employee MFA.
- Added a combined local workflow covering publication, owner response, preparing/dispatched, separate scans, reversal/comparison, delivery, invoice, approval/payment and staff reset/deactivation.
- Corrected nine outdated/environment-dependent test fixtures. Production authentication and cron implementation were not changed for those fixes.
- Prepared two businesses, staff, matched/unmatched scans, submitted and paid invoices with readable fictional PDF attachments.
- Prepared local migration inventory/checksums and a draft rollout worksheet. No migration was applied.

## Evidence and its limits

- Backend: 374 tests passed, zero failures.
- Browser: 26 of 26 passed on a freshly started isolated API. An earlier run against accumulated demo data had one email-count assertion failure; the clean rerun passed.
- Frontend production build passed; existing chunk-size/Browserslist warnings remain.
- Migration checksums and `git diff --check` passed.
- Fictional PDF parsed independently and rendered for visual inspection. Both seeded attachments were also downloaded through the authenticated API and parsed successfully; the paid invoice has zero balance and the other is submitted.

These checks exercise local simulated Supabase/storage/email and SQL test doubles. They do not establish real Supabase phone/password behavior, recovery bypass protection, provider-wide session rejection, database migration compatibility, multi-connection locking, physical camera compatibility or real notification delivery. Automated results do not replace your UI/workflow review.

## Decisions retained, in simple terms

- Employee and external vendor accounts are separate; account conflicts need admin resolution.
- One external user has one active business membership.
- Owners can scan; staff need the relevant permissions and service assignment.
- Office and vendor scan counts stay independent. A scan on one side does not complete the other side.
- Billing uses the published count sent to the vendor, including published extras. Scan differences do not change billing.
- Approved/paid history remains fixed; corrections use audited adjustments.
- Preparing and dispatched remain. Staff reset/deactivation must reject old sessions; real-provider verification is still required.
- Telegram meal-count integration is skipped. Existing cron jobs/configuration were not changed.
- Mobile starts only after web review, authorised migrations, real testing and workflow approval.

## What you review next

Use [the local credentials and role-by-role checklist](vendor-platform-web-e2e-checklist.md). Review slowly, record issues and request changes before migration finalisation. All passwords there are fictional local credentials and cannot sign into production.

Then review [the proposed workflow](vendor-platform-approved-workflow.md), [issue log](vendor-platform-issue-log.md), and [draft rollout and migration gates](vendor-platform-rollout.md). The workflow filename does not mean you have approved it.

## Attention before Stage 2

- Remote migration history is unknown. Existing duplicate version prefixes 0041, 0045 and 0046 need reconciliation; absent 0063 must not be invented. Do not bulk-run the migration directory.
- Native Supabase staff login, first password change, reset/recovery, refresh and session revocation remain unverified. Do not treat locally passing mocks as production proof.
- Real database permissions/locks, notification destinations, operational timing, backup/restore authority and safe test isolation need confirmation.
- Stage 2 needs separate explicit authorisation for the exact production project, migration/configuration actions and fictional test data. No real notifications or employee meal scans are authorised by this handover.

## Files and cleanup

Stage 1 touched local fixtures/seeding, staff reset explanatory UI, scan reversal retry handling, browser/backend tests and review/rollout documents. Prior uncommitted feature work is preserved. Local fixtures use memory only; setup sessions are signed out after seeding. Temporary verification files/logs are under `/tmp`. No production data/settings, cron configuration, mobile files, commits or deployments were changed by Stage 1. Normal user servers were preserved; isolated review servers provide the demo.

## Follow-up: migration readability and existing-app compatibility

See [migration impact and real-test sequence](vendor-platform-migration-impact.md) and the unexecuted [read-only preflight worksheet](vendor-platform-production-preflight.sql). The12 vendor candidates are now formatted/annotated; inventory hashes were refreshed, baseline files unchanged. This follow-up clarifies that user review concerns business fit, while engineering owns SQL/security checks. Installed SQL does not automatically activate scanning, cut over meals or connect existing cron to new email workers. FullM5/provider acceptance remains pending.
