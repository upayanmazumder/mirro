#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../services/api"
packages=$(go list -json ./internal/... | jq -r 'select(.ImportPath | test("/(apigen|internalapigen|syncpb|db|testkit)(/|$)") | not) | select(any(.GoFiles[]?; endswith(".gen.go") | not)) | .ImportPath' | paste -sd, -)
go test -race -shuffle=on -count=1 -coverpkg="$packages" -coverprofile=coverage.out ./...
awk 'NR > 1 && /\/internal\// && !/\/(apigen|internalapigen|syncpb|db|testkit)\// && !/\.gen\.go:/ {
  statements[$1] = $2
  hits[$1] += $3
}
END {
  for (block in statements) {
    total += statements[block]
    if (hits[block] > 0) covered += statements[block]
  }
  if (total == 0) { print "No handwritten internal coverage found"; exit 1 }
  printf "Internal coverage: %.2f%%\n", 100 * covered / total
  if (covered / total < 0.8) exit 1
}' coverage.out
