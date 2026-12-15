# Disable Supabase RLS on all public tables in RDS (after migrate).
# Usage: .\disable-rds-rls.ps1

$ErrorActionPreference = "Stop"
$PgBin = $null
foreach ($v in @("18", "17", "16")) {
  $candidate = "C:\Program Files\PostgreSQL\$v\bin"
  if (Test-Path (Join-Path $candidate "psql.exe")) { $PgBin = $candidate; break }
}
if (-not $PgBin) { throw "psql not found" }

$Root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Get-Content (Join-Path $Root "backend\.env") | ForEach-Object {
  $line = $_.Trim()
  if ($line -and -not $line.StartsWith("#") -and $line -match "^(.*?)=(.*)$") {
    Set-Item -Path "Env:$($matches[1].Trim())" -Value ($matches[2].Trim().Trim('"').Trim("'"))
  }
}
$Target = $env:DATABASE_URL
if (-not $Target) { throw "DATABASE_URL missing" }
if ($Target -notmatch "sslmode=") {
  $Target = $Target + $(if ($Target.Contains("?")) { "&" } else { "?" }) + "sslmode=require"
}

$sqlFile = Join-Path $Root "aws\tmp\rds-disable-rls.sql"
$sql = @'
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
SELECT
  (SELECT count(*) FROM public.app_users) AS app_users,
  (SELECT count(*) FROM public.auth_sessions) AS auth_sessions,
  (SELECT count(*) FROM public.products) AS products,
  (SELECT count(*) FROM public.transactions) AS transactions,
  (SELECT count(*) FROM public.inventory) AS inventory,
  (SELECT count(*) FROM public.profiles) AS profiles,
  (SELECT count(*) FROM public.bill_uploads) AS bill_uploads;
'@
[System.IO.File]::WriteAllText($sqlFile, $sql)
& "$PgBin\psql.exe" -d "$Target" -P pager=off -v ON_ERROR_STOP=1 -f $sqlFile
