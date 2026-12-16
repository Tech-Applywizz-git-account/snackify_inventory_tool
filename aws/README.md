# Snackify on AWS (leave Supabase)

## Phased plan (no production downtime in Phase 1)

### Phase 1 — run SQL on **live Supabase** (now)

Goal: add empty auth tables **alongside** existing GoTrue. App keeps using Supabase Auth / Realtime / Storage. Zero cutover.

1. Open Supabase → **SQL Editor**.
2. Paste and run [`sql/001_bootstrap_app_users.sql`](sql/001_bootstrap_app_users.sql).
3. Confirm notice: `Phase 1 (Supabase): auth.users present — skipping app_users→profiles trigger.`
4. Verify tables exist: `app_users`, `auth_sessions` (can be empty).
5. **Do not** change Render/Vercel env, print-agent, or frontend yet.

Safe because: `CREATE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS` only; no drops; profile trigger skipped while `auth.users` exists.

### Phase 2 — end-to-end Supabase → RDS (later)

1. `pg_dump` from Supabase (schema + data).
2. Patch with [scripts/patch-dump-for-rds.ps1](scripts/patch-dump-for-rds.ps1).
3. Create RDS; restore dump; re-run `001_bootstrap_app_users.sql` (trigger installs when `auth.users` is gone).
4. Backfill `app_users` from former `auth.users` (same UUIDs as `profiles.id`).
5. Deploy API with `DATABASE_URL` + JWT auth; SPA to S3/CloudFront; bills → S3; print-agent API poll.
6. DNS/webhook cutover; users re-enroll TOTP; then disable Supabase.

## Target architecture (Phase 2)

- **SPA:** S3 + CloudFront  
- **API:** ALB → ECS Fargate → Docker (`backend/Dockerfile`)  
- **DB:** Amazon RDS Postgres  
- **Bills:** S3 (`BILLS_S3_BUCKET`)  
- **Crons:** EventBridge → `POST https://api…/api/cron/*`  
- **Print:** office LAN agent polls `/api/print/pending`

## Local parity

```powershell
docker compose up -d db
# apply schema: restore patched dump into snackify DB, then:
# psql $DATABASE_URL -f aws/sql/001_bootstrap_app_users.sql

cd backend
copy .env.example .env
# set DATABASE_URL, JWT_SECRET, OTP_HASH_SECRET, PRINT_AGENT_TOKEN
npm run dev
```


## Terraform

See [terraform/](terraform/) — creates VPC public subnets, RDS, ALB, ECS, ECR, S3 bills + SPA buckets (customize `terraform.tfvars`).

You must still push the Docker image to ECR and upload the SPA build to the SPA bucket.
