param(
  [Parameter(Mandatory = $true)][string]$InputFile,
  [Parameter(Mandatory = $true)][string]$OutputFile
)

Write-Host "Patching $InputFile → $OutputFile"

$text = Get-Content -Raw -Path $InputFile

# Identity: point FKs/triggers at app_users instead of auth.users
$text = $text -replace 'REFERENCES\s+auth\.users', 'REFERENCES public.app_users'
$text = $text -replace 'references\s+auth\.users', 'references public.app_users'
$text = $text -replace 'ON\s+auth\.users', 'ON public.app_users'
$text = $text -replace 'on\s+auth\.users', 'on public.app_users'
$text = $text -replace 'FROM\s+auth\.users', 'FROM public.app_users'
$text = $text -replace 'from\s+auth\.users', 'from public.app_users'
$text = $text -replace 'JOIN\s+auth\.users', 'JOIN public.app_users'
$text = $text -replace 'auth\.uid\(\)', 'NULL'
$text = $text -replace 'auth\.role\(\)', '''authenticated'''

# Drop Supabase scheduler / storage / realtime plumbing if present
$text = $text -replace '(?ms)^.*cron\.schedule.*$', '-- removed cron.schedule'
$text = $text -replace '(?ms)^.*net\.http_post.*$', '-- removed net.http_post'
$text = $text -replace '(?ms)^.*CREATE EXTENSION IF NOT EXISTS\s+"?supabase_vault"?.*$', '-- removed supabase_vault'
$text = $text -replace '(?ms)^.*CREATE EXTENSION IF NOT EXISTS\s+"?pg_net"?.*$', '-- removed pg_net'
$text = $text -replace '(?ms)^.*CREATE EXTENSION IF NOT EXISTS\s+"?pg_cron"?.*$', '-- removed pg_cron'

# Ensure pgcrypto exists for gen_random_uuid
$preamble = @"
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

"@

Set-Content -Path $OutputFile -Value ($preamble + $text) -Encoding UTF8
Write-Host "Done. Review $OutputFile before restore. Ensure aws/sql/001_bootstrap_app_users.sql is applied first or included."
