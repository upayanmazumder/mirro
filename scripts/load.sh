#!/usr/bin/env bash
set -euo pipefail

# Runs the load scenarios against a running Compose stack.
# Pass arguments to run one custom load generator invocation.
if [ "$#" -gt 0 ]; then
  exec cargo run --release --locked -p mirro-loadgen -- "$@"
fi

API_URL="${API_URL:-http://localhost:8080}"
SYNC_URL="${SYNC_URL:-ws://localhost:8090,ws://localhost:8091}"
COMPOSE=(docker compose --env-file .env -f deploy/compose/compose.yaml)

run() {
  cargo run --release --locked -p mirro-loadgen -- "$@"
}

run --label S1 --api-url "$API_URL" --sync-url "$SYNC_URL" \
  --boards 1 --editors-per-board 50 --rate 5 --duration 120

run --label S2 --api-url "$API_URL" --sync-url "$SYNC_URL" \
  --boards 200 --editors-per-board 5 --rate 1 --duration 60

out="$(mktemp)"
cleanup() {
  rm -f "$out"
  "${COMPOSE[@]}" up -d --wait sync-a >/dev/null 2>&1 || true
}
trap cleanup EXIT

run --label S3 --api-url "$API_URL" --sync-url "$SYNC_URL" \
  --boards 1 --editors-per-board 50 --rate 5 --duration 120 > "$out" &
pid=$!
sleep 60
container="$("${COMPOSE[@]}" ps -q sync-a)"
if [ -n "$container" ]; then
  docker kill "$container" >/dev/null
fi
wait "$pid"
cat "$out"
