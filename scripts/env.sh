#!/bin/sh
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
example="$root/.env.example"
target="$root/.env"

if [ -e "$target" ]; then
  echo ".env exists. Delete it to create a new one."
  exit 0
fi

command -v openssl >/dev/null 2>&1 || {
  echo "openssl is missing. Install it, then run make env again." >&2
  exit 1
}

umask 077
tmp=$(mktemp "$root/.env.XXXXXX")
trap 'rm -f "$tmp"' EXIT

while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in
    *_SECRET= | *_TOKEN= | *_PASSWORD=)
      printf '%s%s\n' "$line" "$(openssl rand -base64 32)" ;;
    *)
      printf '%s\n' "$line" ;;
  esac
done < "$example" > "$tmp"

mv "$tmp" "$target"
trap - EXIT
echo "Created .env."
