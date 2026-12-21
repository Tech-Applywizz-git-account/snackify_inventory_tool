#!/usr/bin/env bash
# Copy verified TOTP secrets Supabase auth.mfa_factors → RDS app_users.
#
# Loads backend/.env automatically (SUPABASE_DB_URL + DATABASE_URL).
# Or export those vars yourself before running.
#
# Usage (from repo root, Git Bash / WSL / Linux):
#   bash aws/scripts/copy-mfa-secrets.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ENV_FILE="${ROOT}/backend/.env"

if [[ -f "$ENV_FILE" ]]; then
  # shellcheck disable=SC1090
  set -a
  # Export KEY=VAL lines; ignore comments/blank. Strip CR for Windows .env files.
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    [[ -z "$line" || "$line" == \#* ]] && continue
    [[ "$line" != *=* ]] && continue
    key="${line%%=*}"
    val="${line#*=}"
    # Trim surrounding quotes
    val="${val%\"}"
    val="${val#\"}"
    val="${val%\'}"
    val="${val#\'}"
    export "$key=$val"
  done < "$ENV_FILE"
  set +a
fi

# Accept alternate name from migrate script
if [[ -z "${SUPABASE_DB_URL:-}" && -n "${SUPABASE_DATABASE_URL:-}" ]]; then
  export SUPABASE_DB_URL="$SUPABASE_DATABASE_URL"
fi

: "${SUPABASE_DB_URL:?Set SUPABASE_DB_URL in backend/.env (Supabase Postgres URI, not the https API URL)}"
: "${DATABASE_URL:?Set DATABASE_URL in backend/.env (RDS Postgres URI)}"

TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT

echo "[1/3] Exporting verified TOTP factors from Supabase (secrets not printed)..."
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -At -F $'\t' -c "
SELECT DISTINCT ON ((user_id::text))
  (user_id::text),
  secret,
  COALESCE(created_at::text, now()::text)
FROM auth.mfa_factors
WHERE factor_type = 'totp'
  AND status = 'verified'
  AND secret IS NOT NULL
  AND length(secret) > 0
ORDER BY (user_id::text), created_at DESC;
" > "$TMP"

rows=$(wc -l < "$TMP" | tr -d ' ')
echo "Exported $rows factor row(s)."

if [[ "$rows" -eq 0 ]]; then
  echo "No verified TOTP factors found on Supabase — nothing to import."
  exit 0
fi

echo "[2/3] Loading into RDS staging table..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<SQL
CREATE TABLE IF NOT EXISTS public._mfa_import (
  user_id uuid PRIMARY KEY,
  secret text NOT NULL,
  enrolled_at timestamptz
);
TRUNCATE public._mfa_import;
SQL

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "\\copy public._mfa_import (user_id, secret, enrolled_at) FROM STDIN WITH (FORMAT text)" < "$TMP"

echo "[3/3] Upserting into app_users..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "${ROOT}/aws/sql/006_copy_mfa_from_supabase.sql"

echo "Done. Optional cleanup: psql \"\$DATABASE_URL\" -c 'DROP TABLE IF EXISTS public._mfa_import;'"
