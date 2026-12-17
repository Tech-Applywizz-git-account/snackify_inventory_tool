#!/usr/bin/env bash
# Trigger a local Snackify cron endpoint on EC2 using CRON_SECRET from backend/.env.
# Usage: bash aws/scripts/run-cron.sh <endpoint-slug>
set -euo pipefail

SLUG="${1:?Usage: run-cron.sh <endpoint-slug>}"
ROOT="/home/ubuntu/snackify_inventory_tool"
ENV_FILE="${ROOT}/backend/.env"

CRON_SECRET="$(grep -E '^CRON_SECRET=' "$ENV_FILE" | head -n1 | cut -d= -f2- | tr -d '\r' | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//")"
if [[ -z "$CRON_SECRET" ]]; then
  echo "[cron] CRON_SECRET missing in $ENV_FILE" >&2
  exit 1
fi

curl -fsS -X POST "http://127.0.0.1:3000/api/cron/${SLUG}" \
  -H "Content-Type: application/json" \
  -H "x-cron-secret: ${CRON_SECRET}" \
  -d '{}'
echo ""
