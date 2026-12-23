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

. "$root/scripts/env.gen.sh"

umask 077
tmp=$(mktemp "$root/.env.XXXXXX")
ready="$tmp.ready"
trap 'rm -f "$tmp" "$ready"' EXIT
postgres_password=""

while IFS= read -r line || [ -n "$line" ]; do
  name=${line%%=*}
  value=${line#*=}
  if [ "$line" != "$name" ] && [ -z "$value" ]; then
    case "$(mirro_env_generator "$name")" in
      ed25519_b64)
        key=$(openssl genpkey -algorithm ed25519)
        value=$(printf '%s\n' "$key" | base64 | tr -d '\n') ;;
      p256_b64)
        key=$(openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256)
        value=$(printf '%s\n' "$key" | base64 | tr -d '\n') ;;
      random32)
        value=$(openssl rand -base64 32) ;;
    esac
    line="$name=$value"
  fi
  if [ "$name" = POSTGRES_PASSWORD ]; then postgres_password=$value; fi
  printf '%s\n' "$line"
done < "$example" > "$tmp"

encoded_password=$(printf '%s' "$postgres_password" | sed 's/+/%2B/g; s@/@%2F@g; s/=/%3D/g')
while IFS= read -r line || [ -n "$line" ]; do
  if [ "$line" = MIRRO_DATABASE_URL= ]; then
    line="MIRRO_DATABASE_URL=postgres://mirro:$encoded_password@postgres:5432/mirro?sslmode=disable"
  fi
  printf '%s\n' "$line"
done < "$tmp" > "$ready"

ln "$ready" "$target"
echo "Created .env."
