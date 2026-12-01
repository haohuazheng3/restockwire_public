#!/bin/bash
# /opt/restockwire-fast/update.sh on linode-2 and linode-3 (the fast lane, restockwire-fast.service, user rwfast).
# Run by hand after a change to what poller/fast.ts runs: check out main (or the commit given), install, restart.
# Installed by copying this file there (no provisioning script installs it).
set -euo pipefail
APP=/opt/restockwire-fast/app; OWNER=rwfast; UNIT=restockwire-fast
cd "$APP"
# These hosts run the main cluster's poller too, and systemd shares CPU per unit: nice cannot keep npm ci from slowing
# that poller (2026-11-22: a release halved its US checks for 90 s). The heavy steps get a unit of their own with the
# lowest weight, and run only when the dependencies changed.
background() {
  systemd-run --quiet --wait --pipe --collect -p CPUWeight=1 -p Nice=19 -p Environment=HOME=/root -p WorkingDirectory="$APP" "$@"
}
install() {
  HOME=/root git fetch -q origin main && git reset -q --hard "$1"
  # The mark lives in node_modules: npm ci deletes it first, so a failed install is never taken for a finished one.
  local deps mark="$APP/node_modules/.poller-deps"
  deps=$(echo $(git rev-parse HEAD:package.json HEAD:package-lock.json) $(/usr/local/bin/node -v))
  if [ "$(cat "$mark" 2>/dev/null || true)" != "$deps" ]; then
    background /usr/local/bin/npm ci --no-audit --no-fund --omit=dev --ignore-scripts >/dev/null
    background /usr/local/bin/npm install --no-save --no-audit --no-fund tsx >/dev/null
    echo "$deps" > "$mark"
  fi
  background /usr/bin/chown -R "$OWNER:$OWNER" "$APP"
  systemctl restart "$UNIT"
}
install "${1:-origin/main}"
echo "$UNIT on $(git rev-parse --short HEAD)"
