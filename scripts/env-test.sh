#!/bin/sh
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
mkdir "$fixture/scripts"
cp "$root/scripts/env.sh" "$fixture/scripts/env.sh"
printf '%s\n' 'MIRRO_ENV=development' 'MIRRO_TEST_SECRET=' 'MIRRO_TEST_TOKEN=' 'MIRRO_TEST_PASSWORD=' 'MIRRO_ACCESS_TOKEN_KEY=' > "$fixture/.env.example"

"$fixture/scripts/env.sh"
for name in MIRRO_TEST_SECRET MIRRO_TEST_TOKEN MIRRO_TEST_PASSWORD; do
  value=$(sed -n "s/^$name=//p" "$fixture/.env")
  [ "$(printf '%s' "$value" | openssl base64 -d -A | wc -c | tr -d ' ')" = 32 ]
done
sed -n 's/^MIRRO_ACCESS_TOKEN_KEY=//p' "$fixture/.env" | openssl base64 -d -A | openssl pkey -noout

cp "$fixture/.env" "$fixture/expected"
"$fixture/scripts/env.sh"
cmp "$fixture/expected" "$fixture/.env"
[ "$(find "$fixture/.env" -perm 600 | wc -l | tr -d ' ')" = 1 ]

rm "$fixture/.env"
ln -s "$fixture/missing" "$fixture/.env"
"$fixture/scripts/env.sh"
[ -L "$fixture/.env" ]
[ ! -e "$fixture/missing" ]
echo 'env: generated secrets and PEM, preserved existing files and symlinks'
