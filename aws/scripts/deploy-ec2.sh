#!/usr/bin/env bash
# Runs on EC2 during GitHub Actions deploy (or manually).
# Pulls origin/main, updates backend deps if lockfile changed, swaps prebuilt
# frontend/dist atomically, restarts snackify-api, reloads nginx, and verifies /health.
set -euo pipefail

REPO_DIR="${REPO_DIR:-/home/ubuntu/snackify_inventory_tool}"
DIST_ARCHIVE="${1:-/tmp/snackify-dist.tgz}"
NODE_BIN_DIR="/home/ubuntu/.nvm/versions/node/v22.24.0/bin"
export PATH="${NODE_BIN_DIR}:${PATH}"

cd "$REPO_DIR"
PREV_SHA="$(git rev-parse HEAD 2>/dev/null || echo '')"

echo "[deploy] Fetching and resetting to origin/main..."
GIT_TERMINAL_PROMPT=0 git fetch origin main
git checkout -f -B main origin/main
git reset --hard origin/main
chmod +x "${REPO_DIR}/aws/scripts/"*.sh || true
NEW_SHA="$(git rev-parse HEAD)"

if [[ -z "$PREV_SHA" || ! -d backend/node_modules ]] || git diff --name-only "$PREV_SHA" "$NEW_SHA" -- backend/package.json backend/package-lock.json | grep -q .; then
  echo "[deploy] Installing backend production dependencies..."
  (cd backend && npm ci --omit=dev)
fi

if [[ -f "$DIST_ARCHIVE" ]]; then
  echo "[deploy] Deploying prebuilt frontend/dist..."
  rm -rf "${REPO_DIR}/frontend/dist.new"
  mkdir -p "${REPO_DIR}/frontend/dist.new"
  tar -C "${REPO_DIR}/frontend/dist.new" --strip-components=1 -xzf "$DIST_ARCHIVE"
  rm -f "$DIST_ARCHIVE"
  rm -rf "${REPO_DIR}/frontend/dist.old"
  if [[ -d "${REPO_DIR}/frontend/dist" ]]; then
    mv "${REPO_DIR}/frontend/dist" "${REPO_DIR}/frontend/dist.old"
  fi
  mv "${REPO_DIR}/frontend/dist.new" "${REPO_DIR}/frontend/dist"
  rm -rf "${REPO_DIR}/frontend/dist.old"
fi

echo "[deploy] Syncing systemd service & reloading services..."
if [[ -f "${REPO_DIR}/aws/systemd/snackify-api.service" ]]; then
  if ! cmp -s "${REPO_DIR}/aws/systemd/snackify-api.service" /etc/systemd/system/snackify-api.service; then
    sudo cp "${REPO_DIR}/aws/systemd/snackify-api.service" /etc/systemd/system/snackify-api.service
    sudo systemctl daemon-reload
  fi
fi

sudo systemctl restart snackify-api

echo "[deploy] Applying no-cache rules for HTML and the service worker..."
sudo env "PATH=${PATH}" node "${REPO_DIR}/aws/scripts/apply-nginx-cache.mjs"
sudo nginx -t
sudo systemctl reload nginx

echo "[deploy] Waiting for API /health..."
for i in 1 2 3 4 5 6; do
  if curl -fsS http://127.0.0.1:3000/health; then
    echo ""
    echo "[deploy] Success at commit ${NEW_SHA}"
    exit 0
  fi
  sleep 2
done

echo "[deploy] ERROR: API health check failed" >&2
sudo journalctl -u snackify-api -n 30 --no-pager >&2 || true
exit 1
