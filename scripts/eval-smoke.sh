#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${1:?usage: eval-smoke.sh BASE_URL}"
BASE_URL="${BASE_URL%/}"
WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

fail() {
  printf 'eval smoke failed: %s\n' "$1" >&2
  exit 1
}

status="$(curl -sS -o "$WORK_DIR/session.json" -w '%{http_code}' -X POST "$BASE_URL/api/eval/session")"
if [ "$status" != "201" ]; then
  printf 'eval smoke failed: session create returned %s: %s\n' "$status" "$(cat "$WORK_DIR/session.json")" >&2
  exit 1
fi

session_field() {
  jq -r --arg field "$1" '.[$field] // empty' "$WORK_DIR/session.json"
}
board_id="$(session_field board_id)"
owner_token="$(session_field owner_token)"
editor_token="$(session_field editor_token)"
commenter_token="$(session_field commenter_token)"
viewer_token="$(session_field viewer_token)"
for value in "$board_id" "$owner_token" "$editor_token" "$commenter_token" "$viewer_token"; do
  [ -n "$value" ] || fail "session response is missing a required field"
done
export BOARD_ID="$board_id" BASE_URL OWNER_TOKEN="$owner_token" EDITOR_TOKEN="$editor_token" WORK_DIR

create_object() {
  local index="$1" token status
  token="$OWNER_TOKEN"
  if [ $((index % 2)) -eq 0 ]; then
    token="$EDITOR_TOKEN"
  fi
  status="$(curl -sS -o "$WORK_DIR/create.$index.json" -w '%{http_code}' \
    -X POST "$BASE_URL/api/boards/$BOARD_ID/objects" \
    -H "Authorization: Bearer $token" \
    -H 'Content-Type: application/json' \
    --data "$(printf '{"type":"sticky","x":%d,"y":%d,"w":200,"h":120,"text":"note-%d"}' "$((index * 220))" "$index" "$index")")"
  if [ "$status" != "201" ]; then
    printf 'eval smoke failed: create %s returned %s: %s\n' "$index" "$status" "$(cat "$WORK_DIR/create.$index.json")" >&2
    exit 1
  fi
  jq -er '.id' "$WORK_DIR/create.$index.json" > "$WORK_DIR/id.$index"
}
export -f create_object

seq 1 50 | xargs -P 25 -I{} bash -c "create_object {}" || fail "concurrent create failed"

ids=()
for index in $(seq 1 50); do
  [ -s "$WORK_DIR/id.$index" ] || fail "create $index returned no id"
  ids+=("$(<"$WORK_DIR/id.$index")")
done
unique_count="$(printf '%s\n' "${ids[@]}" | sort -u | wc -l | tr -d ' ')"
[ "$unique_count" = "50" ] || fail "created $unique_count unique objects, expected 50"

for index in $(seq 1 10); do
  id="${ids[$((index - 1))]}"
  status="$(curl -sS -o "$WORK_DIR/patch.$index.json" -w '%{http_code}' \
    -X PATCH "$BASE_URL/api/boards/$BOARD_ID/objects/$id" \
    -H "Authorization: Bearer $OWNER_TOKEN" \
    -H 'Content-Type: application/json' \
    --data "{\"text\":\"patch-$index\"}")"
  if [ "$status" != "200" ]; then
    printf 'eval smoke failed: patch %s returned %s: %s\n' "$index" "$status" "$(cat "$WORK_DIR/patch.$index.json")" >&2
    exit 1
  fi
done

status="$(curl -sS -o "$WORK_DIR/viewer.json" -w '%{http_code}' \
  -X POST "$BASE_URL/api/boards/$BOARD_ID/objects" \
  -H "Authorization: Bearer $viewer_token" \
  -H 'Content-Type: application/json' \
  --data '{"type":"sticky","x":0,"y":0,"w":200,"h":120,"text":"viewer"}')"
[ "$status" = "403" ] || fail "viewer POST returned $status, expected 403"

status="$(curl -sS -o "$WORK_DIR/commenter.json" -w '%{http_code}' \
  -X PATCH "$BASE_URL/api/boards/$BOARD_ID/objects/${ids[0]}" \
  -H "Authorization: Bearer $commenter_token" \
  -H 'Content-Type: application/json' \
  --data '{"text":"commenter"}')"
[ "$status" = "403" ] || fail "commenter PATCH returned $status, expected 403"

status="$(curl -sS -o "$WORK_DIR/anonymous.json" -w '%{http_code}' \
  "$BASE_URL/api/boards/$BOARD_ID/objects")"
[ "$status" = "401" ] || fail "anonymous GET returned $status, expected 401"

status="$(curl -sS -o "$WORK_DIR/list.json" -w '%{http_code}' \
  -H "Authorization: Bearer $OWNER_TOKEN" \
  "$BASE_URL/api/boards/$BOARD_ID/objects")"
[ "$status" = "200" ] || fail "GET objects returned $status: $(cat "$WORK_DIR/list.json")"

count="$(jq '.objects | length' "$WORK_DIR/list.json")"
[ "$count" = "50" ] || fail "GET returned $count objects, expected 50"

for index in $(seq 1 50); do
  id="${ids[$((index - 1))]}"
  expected="note-$index"
  if [ "$index" -le 10 ]; then
    expected="patch-$index"
  fi
  actual="$(jq -r --arg id "$id" '[.objects[] | select(.id == $id) | .text] | if length == 1 then .[0] else "" end' "$WORK_DIR/list.json")"
  [ "$actual" = "$expected" ] || fail "object $id text is '$actual', expected '$expected'"
done

printf 'eval smoke: 50 created, 10 patched, viewer 403, commenter 403, anonymous 401, GET 50 OK\n'
