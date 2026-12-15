# Compare public table row counts: Supabase vs RDS
# Usage: .\compare-table-counts.ps1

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

function Ensure-SslMode([string]$Url) {
  if ($Url -match "sslmode=") { return $Url }
  if ($Url.Contains("?")) { return "$Url&sslmode=require" }
  return "$Url`?sslmode=require"
}

$Source = $env:SUPABASE_DB_URL
if (-not $Source) { $Source = $env:SUPABASE_DATABASE_URL }
$Target = $env:DATABASE_URL
if (-not $Source) { throw "SUPABASE_DB_URL missing" }
if (-not $Target) { throw "DATABASE_URL missing" }
$Source = Ensure-SslMode $Source
$Target = Ensure-SslMode $Target

$DumpDir = Join-Path $Root "aws\tmp"
New-Item -ItemType Directory -Force -Path $DumpDir | Out-Null

# Disable RLS on RDS so counts are not hidden by auth.uid() policies
Write-Host "Disabling RLS on RDS (for accurate counts)..."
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
$rlsFile = Join-Path $DumpDir "rds-disable-rls.sql"
[System.IO.File]::WriteAllText($rlsFile, $rlsSql)
& "$PgBin\psql.exe" -d "$Target" -v ON_ERROR_STOP=1 -f $rlsFile | Out-Null

$countSql = @'
SELECT c.relname AS table_name, c.reltuples::bigint AS est
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY 1;
'@

# Exact counts via dynamic SQL (reltuples is estimate only)
$exactSql = @'
SELECT table_name,
       (xpath('/row/cnt/text()', xml_count))[1]::text::bigint AS row_count
FROM (
  SELECT table_name,
         query_to_xml(format('SELECT count(*) AS cnt FROM public.%I', table_name), false, true, '') AS xml_count
  FROM information_schema.tables
  WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
) t
ORDER BY table_name;
'@

$exactFile = Join-Path $DumpDir "exact-counts.sql"
[System.IO.File]::WriteAllText($exactFile, $exactSql)

Write-Host "Counting Supabase..."
$srcOut = & "$PgBin\psql.exe" -d "$Source" -P pager=off -v ON_ERROR_STOP=1 -t -A -F "`t" -f $exactFile
if ($LASTEXITCODE -ne 0) { throw "Supabase count failed" }

Write-Host "Counting RDS..."
$tgtOut = & "$PgBin\psql.exe" -d "$Target" -P pager=off -v ON_ERROR_STOP=1 -t -A -F "`t" -f $exactFile
if ($LASTEXITCODE -ne 0) { throw "RDS count failed" }

$src = @{}
foreach ($line in $srcOut) {
  if (-not $line) { continue }
  $p = $line -split "`t"
  if ($p.Count -ge 2) { $src[$p[0]] = [int64]$p[1] }
}
$tgt = @{}
foreach ($line in $tgtOut) {
  if (-not $line) { continue }
  $p = $line -split "`t"
  if ($p.Count -ge 2) { $tgt[$p[0]] = [int64]$p[1] }
}

$all = @($src.Keys + $tgt.Keys) | Sort-Object -Unique
$rows = foreach ($name in $all) {
  $s = if ($src.ContainsKey($name)) { $src[$name] } else { $null }
  $t = if ($tgt.ContainsKey($name)) { $tgt[$name] } else { $null }
  $status = if ($null -eq $s) { "RDS_ONLY" }
    elseif ($null -eq $t) { "SUPABASE_ONLY" }
    elseif ($s -eq $t) { "OK" }
    else { "MISMATCH" }
  [pscustomobject]@{
    table          = $name
    supabase       = $s
    rds            = $t
    status         = $status
  }
}

$csv = Join-Path $DumpDir "table-count-compare.csv"
$rows | Export-Csv -Path $csv -NoTypeInformation

Write-Host ""
Write-Host ("{0,-42} {1,10} {2,10} {3}" -f "table", "supabase", "rds", "status")
Write-Host ("-" * 78)
foreach ($r in $rows) {
  $sc = if ($null -eq $r.supabase) { "-" } else { $r.supabase }
  $rc = if ($null -eq $r.rds) { "-" } else { $r.rds }
  Write-Host ("{0,-42} {1,10} {2,10} {3}" -f $r.table, $sc, $rc, $r.status)
}

$ok = @($rows | Where-Object status -eq "OK").Count
$bad = @($rows | Where-Object status -ne "OK")
Write-Host ""
Write-Host "OK=$ok  issues=$($bad.Count)  tables=$($rows.Count)"
Write-Host "CSV: $csv"
if ($bad.Count -gt 0) {
  Write-Host ""
  Write-Host "Issues:"
  $bad | Format-Table -AutoSize | Out-String | Write-Host
}
