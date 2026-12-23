#!/bin/sh
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
mkdir "$fixture/scripts"
cp "$root/scripts/env.sh" "$root/scripts/env.gen.sh" "$fixture/scripts/"
printf '%s\n' 'MIRRO_ENV=development' 'MIRRO_REALTIME_TICKET_SECRET=' 'MIRRO_INTERNAL_TOKEN=' 'POSTGRES_PASSWORD=' 'MIRRO_CURSOR_KEY=' 'MIRRO_ACCESS_TOKEN_KEY=' 'MIRRO_ACCESS_TOKEN_PREVIOUS_PUBLIC_KEY=' 'MIRRO_VAPID_PRIVATE_KEY=' 'MIRRO_LLM_API_KEY=' 'MIRRO_DATABASE_URL=' > "$fixture/.env.example"

"$fixture/scripts/env.sh"
for name in MIRRO_REALTIME_TICKET_SECRET MIRRO_INTERNAL_TOKEN POSTGRES_PASSWORD MIRRO_CURSOR_KEY; do
  value=$(sed -n "s/^$name=//p" "$fixture/.env")
  [ "$(printf '%s' "$value" | openssl base64 -d -A | wc -c | tr -d ' ')" = 32 ]
done
sed -n 's/^MIRRO_ACCESS_TOKEN_KEY=//p' "$fixture/.env" | openssl base64 -d -A | openssl pkey -noout
sed -n 's/^MIRRO_VAPID_PRIVATE_KEY=//p' "$fixture/.env" | openssl base64 -d -A | openssl pkey -noout
grep -qx 'MIRRO_ACCESS_TOKEN_PREVIOUS_PUBLIC_KEY=' "$fixture/.env"
grep -qx 'MIRRO_LLM_API_KEY=' "$fixture/.env"
password=$(sed -n 's/^POSTGRES_PASSWORD=//p' "$fixture/.env" | sed 's/+/%2B/g; s@/@%2F@g; s/=/%3D/g')
grep -Fqx "MIRRO_DATABASE_URL=postgres://mirro:$password@postgres:5432/mirro?sslmode=disable" "$fixture/.env"

cp "$fixture/.env" "$fixture/expected"
"$fixture/scripts/env.sh"
cmp "$fixture/expected" "$fixture/.env"
[ "$(find "$fixture/.env" -perm 600 | wc -l | tr -d ' ')" = 1 ]

rm "$fixture/.env"
ln -s "$fixture/missing" "$fixture/.env"
"$fixture/scripts/env.sh"
[ -L "$fixture/.env" ]
[ ! -e "$fixture/missing" ]

rm "$fixture/.env"
printf '%s\n' 'POSTGRES_PASSWORD=+/=' 'MIRRO_DATABASE_URL=' > "$fixture/.env.example"
"$fixture/scripts/env.sh"
grep -Fqx 'MIRRO_DATABASE_URL=postgres://mirro:%2B%2F%3D@postgres:5432/mirro?sslmode=disable' "$fixture/.env"

rm "$fixture/.env"
printf '%s\n' 'POSTGRES_PASSWORD=' 'MIRRO_DATABASE_URL=postgres://custom/database' > "$fixture/.env.example"
"$fixture/scripts/env.sh"
grep -qx 'MIRRO_DATABASE_URL=postgres://custom/database' "$fixture/.env"

echo 'env: generated secrets and PEM, preserved existing files and symlinks'
