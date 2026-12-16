#!/usr/bin/env bash
# Copy active GoTrue refresh sessions Supabase auth.refresh_tokens → RDS auth_sessions.
# Plaintext refresh tokens are hashed with sha256 inside Postgres — never written to disk.
#
# Loads backend/.env automatically (SUPABASE_DB_URL + DATABASE_URL).
#
# Usage (from repo root, Git Bash / WSL / Linux):
#   bash aws/scripts/copy-sessions.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ENV_FILE="${ROOT}/backend/.env"

if [[ -f "$ENV_FILE" ]]; then
  set -a
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    [[ -z "$line" || "$line" == \#* ]] && continue
    [[ "$line" != *=* ]] && continue
    key="${line%%=*}"
    val="${line#*=}"
    val="${val%\"}"
    val="${val#\"}"
    val="${val%\'}"
    val="${val#\'}"
    export "$key=$val"
  done < "$ENV_FILE"
  set +a
fi

if [[ -z "${SUPABASE_DB_URL:-}" && -n "${SUPABASE_DATABASE_URL:-}" ]]; then
  export SUPABASE_DB_URL="$SUPABASE_DATABASE_URL"
fi

: "${SUPABASE_DB_URL:?Set SUPABASE_DB_URL in backend/.env (Supabase Postgres URI, not the https API URL)}"
: "${DATABASE_URL:?Set DATABASE_URL in backend/.env (RDS Postgres URI)}"

TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT

echo "[1/3] Exporting hashed active Supabase refresh sessions (tokens not printed or stored in plaintext)..."
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -At -F $'\t' <<'SQL' > "$TMP"
SELECT DISTINCT ON (token_sha256)
  (r.user_id::text) AS user_id,
  encode(sha256(r.token::bytea), 'hex') AS token_sha256,
  COALESCE(s.aal::text, 'aal1') AS aal,
  CASE WHEN coalesce(u.raw_app_meta_data->>'scope', '') = 'guest' THEN 'guest' ELSE '' END AS scope,
  COALESCE(s.not_after, r.updated_at + interval '30 days', now() + interval '30 days')::text AS expires_at,
  regexp_replace(COALESCE(s.user_agent, ''), E'[\\t\\r\\n\\\\]+', ' ', 'g') AS user_agent,
  COALESCE(r.created_at, now())::text AS created_at
FROM auth.refresh_tokens r
LEFT JOIN auth.sessions s ON s.id = r.session_id
LEFT JOIN auth.users u ON u.id::text = r.user_id::text
WHERE COALESCE(r.revoked, false) = false
  AND r.token IS NOT NULL
  AND length(r.token) > 0
  AND r.user_id IS NOT NULL
  AND (s.not_after IS NULL OR s.not_after > now())
ORDER BY token_sha256, r.updated_at DESC;
SQL

rows=$(wc -l < "$TMP" | tr -d ' ')
echo "Exported $rows active session row(s)."

if [[ "$rows" -eq 0 ]]; then
  echo "No active Supabase refresh sessions found — nothing to import."
  exit 0
fi

echo "[2/3] Loading into RDS staging table..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<SQL
CREATE TABLE IF NOT EXISTS public._session_import (
  user_id uuid NOT NULL,
  token_sha256 text PRIMARY KEY,
  aal text NOT NULL DEFAULT 'aal1',
  scope text,
  expires_at timestamptz NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);
TRUNCATE public._session_import;
SQL

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "\\copy public._session_import (user_id, token_sha256, aal, scope, expires_at, user_agent, created_at) FROM STDIN WITH (FORMAT text)" < "$TMP"

echo "[3/3] Upserting into auth_sessions..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "${ROOT}/aws/sql/007_copy_sessions_from_supabase.sql"

echo "Done. Optional cleanup: psql \"\$DATABASE_URL\" -c 'DROP TABLE IF EXISTS public._session_import;'"
