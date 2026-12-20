# Vendor web baseline — 6 December 2026

**Status: frozen local source candidate; NOT approved to apply, deploy or activate.**

The user approved locking the reviewed version as a baseline and preparing the migration rollout. A developer has reviewed the workflow; stakeholder acceptance remains pending. This package does not authorize production writes, account creation, password changes, emails, Storage operations, scheduler changes, deployment or mobile implementation.

Baseline ID: `vendor-web-2026-12-06-1e8645e876c8` · 484captured inputs · source archive 20743257bytes.

## What “frozen” means

`source-baseline.tar.gz` preserves the current web/backend source, build configuration, review/test sources and SQL references. `baseline.json` identifies every captured file and its SHA-256, current Git HEAD/branch and exclusions. `package.sha256` covers the archive, manifest, source file list, this guide, rollout/acceptance documents, read-only SQL and verification evidence. Use `verify-baseline.py` from this folder to check the package and detect drift in the corresponding live workspace files.

The current branch is `sk-kodam`, base HEAD450f4b6f44b4fa04755404d99024dc557d322a34. Most feature files are uncommitted/untracked. **That Git HEAD is not the feature release ID.** No commit/tag/merge/push was performed. The content hashes and archive, not HEAD alone, identify this candidate. This is a local snapshot, not a cryptographically signed release or immutable remote backup. Never alter its files to fit a later code change; prepare a new candidate/version instead.

No environment/credential files, dependency installations, generated frontend dist, browser sessions, private photo objects or production records are in the archive. Local preview code and synthetic credentials are included only for reproducibility, marked review-only; the production backend entry is `backend/src/server.js`, not `backend/local/vendor-milestone.mjs`. Local review ports/clock helpers must never be deployed as production API entrypoints.

Verify locally from repository root:

```sh
python3 docs/releases/vendor-web-2026-12-06/verify-baseline.py
```

Do not extract over the current dirty checkout. The snapshot contains no production database backup and does not preserve an in-memory review session/dataset. Configuration/credentials and deployment destinations remain external approval gates.

## What passed on 6 December

|Check|Result|Evidence|
|---|---|---|
|Full backend suite|443/443|verification/backend.log|
|Fresh-memory/no-env vendor browser suite|57/57|verification/web.log|
|Normal web build|Passed|verification/build.log|
|Migration checksums|78/78 references passed;17 are application candidates|verification/migration-checksums.log|
|Read-only SQL probes|32 column checks;17 candidate files install in a disposable fixture;8 policy rows disabled;2 private buckets;restricted RPC/Storage metadata checked|verification/read-only-queries.log|
|Working-tree whitespace|Passed|verification/whitespace.log|

These are local/code/embedded-Postgres results. They do not verify native Supabase password/session/managed-privilege behavior, real Storage APIs, actual lock contention, deployed artifacts, physical cameras, live notifications or stakeholders' business acceptance. Existing large-bundle and Browserslist build warnings remain. Explicit APNG animation regression coverage is deferred; accepted images normalize to a still JPEG. The pre-existing guest-login identity issue is separately tracked before public activation, not a new vendor schema dependency.

## Authoritative next-step files

1. [Rollout checklist](rollout-checklist.md) — exact order, existing-object effects, backup/deployment/stop gates.
2. [Live acceptance matrix](live-acceptance.md) — who tests what, results required before staff/mobile/public activation.
3. [Deployment and operations decisions](operations-decisions.md) — configuration names, pending destinations/times, notification and scheduler boundaries.
4. [Fresh schema drift SELECT](pre-install-schema-read-only.sql) — **first user action**, after confirming the intended project. Return its `remaining_preflight` JSON cell.
5. [Bucket/history SELECT](pre-install-buckets-read-only.sql) — second read-only metadata result; return `bucket_and_history_preflight`.
6. [Post-install SELECT](post-install-read-only.sql) — **do not run now**; only after the separately approved complete installation. It invokes no feature commands.
7. [Migration execution record](migration-execution.csv) — blank; no file is marked applied.

Copy migration-execution.csv and decision/acceptance templates to a new dated run-record folder before filling them. Keep this frozen package and its hashes unchanged; record fresh production outputs/approvals outside it.

The exact same prepared17 SQL candidates appear in the frozen inventory. No migration file was changed during this baseline task. There is no0063. Duplicate historical0041/0045/0046 and historical baseline SQL are references for reconciliation, not a wildcard application list. `docs/vendor-platform-handle-new-user.sql` is an explanatory extract: **do not run it separately from full0070**.

## Production evidence and remaining unknowns

The latest supplied catalog result is2December2026 at06:40:43UTC (12:10:43IST), executed by the user as postgres. It reported32 columns present, no vendor object collisions and no application migration history relation. Native Auth email/password varchar differences were locally compatible. Earlier exports supplied the existing signup source and five ordinary view definitions. We did not read the entire production schema or connect to production directly. `production-evidence-summary.json` records only source fingerprints/metadata, not Auth/account rows or secrets.

That evidence is four days old. The user previously said no vendor SQL was applied; this is not fresh schema attestation. Confirm project reference `bshwmjrkweedetraukem` in the dashboard; SQL's database name alone does not prove the project. Run the two pre-install SELECTs, export their JSON cells, review/redact any embedded source literals, and return them for comparison. Neither SELECT changes tables/functions/settings/data or reads accounts/passwords/session rows/file objects. Missing privileges/relations are a stop condition, not a reason to grant permissions or apply migrations to make the check pass.

A recoverable backup, restore operator, maintenance window, actual frontend/backend deployment targets and exact deployed revisions remain **unconfirmed**. Supabase database backups do not include stored object bytes; Storage recovery must be handled separately. [Official backup guidance](https://supabase.com/docs/guides/platform/backups).

## Mobile and stakeholder sequence

Proceed to the approved database rollout and controlled shared-backend/native-auth tests first. Once identity/session isolation, staff authentication, camera/scanning/file access and the core API workflow pass, start mobile integration for stakeholder review. Web cosmetics need not all be finalized before mobile. Responsive web is a reference, not a completed native integration: mobile still needs its own secure session/navigation, phone input, camera permissions and shared API handling. Final broad activation requires stakeholder approval and resolution/disposition of the separately tracked release issues.

Any later stakeholder change is tracked as a new change against this baseline. If SQL has been installed, use a new forward migration; do not edit/replay the installed17 files or rewrite approved/paid history.
