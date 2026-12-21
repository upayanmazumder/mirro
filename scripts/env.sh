#!/bin/sh
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
example="$root/.env.example"
target="$root/.env"

if [ -e "$target" ] || [ -L "$target" ]; then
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
    MIRRO_ACCESS_TOKEN_KEY=)
      key=$(openssl genpkey -algorithm ed25519)
      value=$(printf '%s\n' "$key" | base64 | tr -d '\n')
      printf '%s%s\n' "$line" "$value" ;;
    *_SECRET= | *_TOKEN= | *_PASSWORD=)
      value=$(openssl rand -base64 32)
      printf '%s%s\n' "$line" "$value" ;;
    *)
      printf '%s\n' "$line" ;;
  esac
done < "$example" > "$tmp"

ln "$tmp" "$target"
echo "Created .env."
