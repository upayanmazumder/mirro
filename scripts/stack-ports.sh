#!/bin/sh
# Gives this checkout's stack its own host ports, so several worktrees can run `make stack` at once.
# Usage: scripts/stack-ports.sh <slot 1-9>. Slot 0 restores the default ports.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
target="$root/.env"
slot=${1:-}

case "$slot" in
  [0-9]) ;;
  *)
    echo "Usage: scripts/stack-ports.sh <slot 0-9>" >&2
    exit 2 ;;
esac
[ -f "$target" ] || {
  echo ".env is missing. Run make env first." >&2
  exit 1
}

if [ "$slot" = 0 ]; then
  web=5173 api=8080 sync_a=8090 sync_b=8091 postgres=5432 valkey=6379
else
  web=$((5200 + slot)) api=$((8200 + slot))
  sync_a=$((9000 + slot * 2)) sync_b=$((9001 + slot * 2))
  postgres=$((5400 + slot)) valkey=$((6300 + slot))
fi

tmp=$(mktemp "$root/.env.XXXXXX")
trap 'rm -f "$tmp"' EXIT
# Drop the keys this script owns, then append the new set.
grep -vE '^(MIRRO_(WEB|API|SYNC_A|SYNC_B|POSTGRES|VALKEY)_PORT|MIRRO_PUBLIC_URL|MIRRO_API_PUBLIC_URL|MIRRO_SYNC_PUBLIC_URL|MIRRO_ALLOWED_ORIGINS)=' "$target" > "$tmp" || true
cat >> "$tmp" <<EOF
MIRRO_WEB_PORT=$web
MIRRO_API_PORT=$api
MIRRO_SYNC_A_PORT=$sync_a
MIRRO_SYNC_B_PORT=$sync_b
MIRRO_POSTGRES_PORT=$postgres
MIRRO_VALKEY_PORT=$valkey
MIRRO_PUBLIC_URL=http://localhost:$web
MIRRO_API_PUBLIC_URL=http://localhost:$web
MIRRO_SYNC_PUBLIC_URL=ws://localhost:$sync_a
MIRRO_ALLOWED_ORIGINS=http://localhost:$web
EOF
chmod 600 "$tmp"
mv "$tmp" "$target"
trap - EXIT
echo "Stack slot $slot: web http://localhost:$web, sync ws://localhost:$sync_a, postgres $postgres, valkey $valkey."
