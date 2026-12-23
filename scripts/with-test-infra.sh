#!/usr/bin/env bash
# Runs a command with one Postgres and one Valkey that every integration test process shares.
# The tests read MIRRO_TEST_POSTGRES_URL and MIRRO_TEST_VALKEY_URL, give each test its own
# database (a clone of a migrated template) and keep their Valkey keys apart.
# Without this script, each test suite starts its own containers.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ $# -gt 0 ]] || { echo "usage: $0 command [args...]" >&2; exit 2; }

# Compose pins the images by digest, so tests and local stacks run the same ones.
image() { sed -n "s|^ *image: *\\($1[^ ]*\\).*|\\1|p" deploy/compose/compose.yaml | head -n 1; }
postgres_image=$(image postgres:)
valkey_image=$(image valkey/valkey:)
[[ -n $postgres_image && -n $valkey_image ]] || { echo "postgres or valkey image missing in deploy/compose/compose.yaml" >&2; exit 1; }

containers=()
cleanup() {
  if ((${#containers[@]})); then docker rm -f "${containers[@]}" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT

# Test data is disposable, so Postgres skips the durability work.
postgres=$(docker run -d --rm -p 127.0.0.1::5432 -e POSTGRES_PASSWORD=postgres "$postgres_image" \
  -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c max_connections=300)
containers+=("$postgres")
# Each Go test process takes one numbered database, and go test runs up to GOMAXPROCS processes.
valkey=$(docker run -d --rm -p 127.0.0.1::6379 "$valkey_image" valkey-server --databases 128)
containers+=("$valkey")

wait_for() {
  local name=$1
  shift
  for _ in $(seq 1 300); do
    "$@" >/dev/null 2>&1 && return 0
    sleep 0.1
  done
  echo "$name did not become ready" >&2
  return 1
}
# The first Postgres server only listens on its socket while the image initializes, so ask over TCP.
wait_for postgres docker exec "$postgres" pg_isready -h 127.0.0.1 -U postgres &
postgres_ready=$!
wait_for valkey docker exec "$valkey" valkey-cli ping &
valkey_ready=$!
wait "$postgres_ready"
wait "$valkey_ready"

port() {
  local mapping
  mapping=$(docker port "$1" "$2" | head -n 1)
  echo "${mapping##*:}"
}
export MIRRO_TEST_POSTGRES_URL="postgres://postgres:postgres@127.0.0.1:$(port "$postgres" 5432/tcp)/postgres?sslmode=disable"
export MIRRO_TEST_VALKEY_URL="redis://127.0.0.1:$(port "$valkey" 6379/tcp)"
"$@"
