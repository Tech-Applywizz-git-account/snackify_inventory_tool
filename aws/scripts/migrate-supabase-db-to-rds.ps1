# Migrate Supabase Postgres → AWS RDS
# Loads backend/.env in THIS process only (does not print secrets).
#
# Required in backend/.env:
#   DATABASE_URL    = RDS postgres URI
#   SUPABASE_DB_URL = Supabase Postgres URI (Database settings → URI)
#
# Usage:
#   .\migrate-supabase-db-to-rds.ps1
#   .\migrate-supabase-db-to-rds.ps1 -RestoreOnly   # reuse newest dump in aws/tmp

param(
  [switch]$RestoreOnly,
  # Drop and recreate public schema on RDS before restore (needed after a partial failed restore).
  [switch]$Clean
)

$ErrorActionPreference = "Stop"
# Supabase is Postgres 17+ — pg_dump must be >= server major version.
$PgBin = $null
foreach ($v in @("18", "17", "16")) {
  $candidate = "C:\Program Files\PostgreSQL\$v\bin"
  if (Test-Path (Join-Path $candidate "pg_dump.exe")) {
    $PgBin = $candidate
    break
  }
}
if (-not $PgBin) { throw "PostgreSQL client tools not found under C:\Program Files\PostgreSQL\" }
Write-Host "Using client tools: $PgBin"
$env:Path = "$PgBin;$env:Path"
$env:PGCONNECT_TIMEOUT = "15"

$Root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$EnvFile = Join-Path $Root "backend\.env"
$DumpDir = Join-Path $Root "aws\tmp"
$DumpFile = Join-Path $DumpDir ("supabase-public-{0}.dump" -f (Get-Date -Format "yyyyMMdd-HHmmss"))

if (-not (Test-Path $EnvFile)) { throw "Missing $EnvFile" }

Get-Content $EnvFile | ForEach-Object {
  $line = $_.Trim()
  if ($line -and -not $line.StartsWith("#") -and $line -match "^(.*?)=(.*)$") {
    $name = $matches[1].Trim()
    $val = $matches[2].Trim().Trim('"').Trim("'")
    Set-Item -Path "Env:$name" -Value $val
  }
}

function Assert-PostgresUrl([string]$Name, [string]$Url) {
  if (-not $Url) { throw "Missing $Name in backend/.env" }
  if ($Url -notmatch '^postgres(ql)?://') {
    throw "$Name must be a postgres:// URI, not an https:// Supabase API URL"
  }
}

function Ensure-SslMode([string]$Url) {
  if ($Url -match "sslmode=") { return $Url }
  if ($Url.Contains("?")) { return "$Url&sslmode=require" }
  return "$Url`?sslmode=require"
}

$Source = $env:SUPABASE_DB_URL
if (-not $Source) { $Source = $env:SUPABASE_DATABASE_URL }
$Target = $env:DATABASE_URL

Assert-PostgresUrl "SUPABASE_DB_URL (or SUPABASE_DATABASE_URL)" $Source
Assert-PostgresUrl "DATABASE_URL" $Target

$Source = Ensure-SslMode $Source
$Target = Ensure-SslMode $Target

New-Item -ItemType Directory -Force -Path $DumpDir | Out-Null

Write-Host "[1/4] Testing source (Supabase DB)..."
& "$PgBin\psql.exe" -d "$Source" -c "select current_database(), current_user;"
if ($LASTEXITCODE -ne 0) {
  throw "Cannot reach Supabase Postgres. Check SUPABASE_DB_URL host/password."
}

Write-Host "[2/4] Testing target (RDS)..."
$rdsOut = & "$PgBin\psql.exe" -d "$Target" -c "select current_database(), current_user;" 2>&1 | Out-String
Write-Host $rdsOut
if ($LASTEXITCODE -ne 0) {
  if ($rdsOut -match "password authentication failed") {
    throw "RDS reachable, but DATABASE_URL has the wrong user/password."
  }
  throw "Cannot reach RDS. Check Publicly accessible + security group 5432."
}

$ExistingDump = Get-ChildItem -Path $DumpDir -Filter "supabase-public-*.dump" -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1

if ($RestoreOnly) {
  if (-not $ExistingDump) { throw "No dump in $DumpDir — run without -RestoreOnly first." }
  $DumpFile = $ExistingDump.FullName
  Write-Host "[3/4] Reusing dump: $DumpFile"
} else {
  Write-Host "[3/4] Dumping public schema from Supabase → $DumpFile"
  & "$PgBin\pg_dump.exe" -d "$Source" --format=custom --no-owner --no-acl --schema=public --file="$DumpFile"
  if ($LASTEXITCODE -ne 0) { throw "pg_dump failed" }
  Write-Host ("       dump size: {0:N1} MB" -f ((Get-Item $DumpFile).Length / 1MB))
}

Write-Host "[3b] Preparing Supabase-compatible schemas/extensions on RDS..."
# Supabase defaults often call extensions.uuid_generate_v4(); RLS policies call auth.uid().
# Write to a temp .sql file so PowerShell does not strip quotes around uuid-ossp.
$prepFile = Join-Path $DumpDir "rds-prep.sql"
$prepSql = @'
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $fn$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
$fn$;
CREATE OR REPLACE FUNCTION auth.role()
RETURNS text
LANGUAGE sql
STABLE
AS $fn$
  SELECT NULLIF(current_setting('request.jwt.claim.role', true), '');
$fn$;
'@
[System.IO.File]::WriteAllText($prepFile, $prepSql)
& "$PgBin\psql.exe" -d "$Target" -v ON_ERROR_STOP=1 -f $prepFile
if ($LASTEXITCODE -ne 0) { throw "RDS prep (extensions/auth) failed" }

# Default: clean public when restoring into a partially-failed RDS, or when -Clean is set.
# First successful empty restore can also use Clean safely.
if ($Clean -or $RestoreOnly) {
  Write-Host "[3c] Resetting public schema on RDS (DROP CASCADE)..."
  & "$PgBin\psql.exe" -d "$Target" -v ON_ERROR_STOP=1 -c @"
DROP SCHEMA IF EXISTS public CASCADE;
CREATE SCHEMA public;
GRANT ALL ON SCHEMA public TO PUBLIC;
GRANT ALL ON SCHEMA public TO CURRENT_USER;
"@
  if ($LASTEXITCODE -ne 0) { throw "Failed to reset public schema" }
}

Write-Host "[4/4] Restoring into RDS (public schema)..."
# Do NOT use --exit-on-error: harmless 'already exists' / policy noise must not abort data restore.
# pg_restore writes progress to stderr; with $ErrorActionPreference=Stop that becomes a terminating error.
$prevEap = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$restoreLog = & "$PgBin\pg_restore.exe" --dbname="$Target" --no-owner --no-acl --verbose "$DumpFile" 2>&1
$restoreExit = $LASTEXITCODE
$ErrorActionPreference = $prevEap
$restoreLog | ForEach-Object { Write-Host $_ }
Write-Host "pg_restore exit code: $restoreExit"

$restoreErrors = @($restoreLog | Where-Object { "$_" -match "ERROR:" })
# Filter expected noise
$serious = @($restoreErrors | Where-Object {
  "$_" -notmatch 'schema "public" already exists' -and
  "$_" -notmatch 'policy .+ already exists'
})
if ($serious.Count -gt 0) {
  Write-Host "----- restore errors ($($serious.Count) serious / $($restoreErrors.Count) total) (first 40) -----"
  $serious | Select-Object -First 40 | ForEach-Object { Write-Host $_ }
}

Write-Host "[5/5] Disabling Supabase RLS on public tables (API uses app JWT, not auth.uid())..."
$rlsFile = Join-Path $DumpDir "rds-disable-rls.sql"
$rlsSql = @'
DO $do$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.relname AS tablename
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
  LOOP
    EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY', r.tablename);
  END LOOP;
END
$do$;
'@
[System.IO.File]::WriteAllText($rlsFile, $rlsSql)
& "$PgBin\psql.exe" -d "$Target" -v ON_ERROR_STOP=1 -f $rlsFile
if ($LASTEXITCODE -ne 0) { Write-Host "WARN: could not disable RLS (counts may look empty)" }

Write-Host "[verify] counts on RDS:"
& "$PgBin\psql.exe" -d "$Target" -P pager=off -c "SELECT count(*) AS public_tables FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';"
& "$PgBin\psql.exe" -d "$Target" -P pager=off -c "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1;"
& "$PgBin\psql.exe" -d "$Target" -P pager=off -c "SELECT (SELECT count(*) FROM public.app_users) AS app_users, (SELECT count(*) FROM public.auth_sessions) AS auth_sessions, (SELECT count(*) FROM public.products) AS products, (SELECT count(*) FROM public.transactions) AS transactions, (SELECT count(*) FROM public.inventory) AS inventory, (SELECT count(*) FROM public.profiles) AS profiles;"

Write-Host "DONE. Dump: $DumpFile"
Write-Host "Expected leftover errors: auth.users FKs + role authenticated (safe to ignore)."
Write-Host "If tables are still missing: .\migrate-supabase-db-to-rds.ps1 -RestoreOnly -Clean"

