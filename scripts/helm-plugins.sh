#!/usr/bin/env bash
# Installs the pinned helm-unittest plugin. Needs `helm` on PATH.
set -euo pipefail

version=1.3.0
if ! helm plugin list 2>/dev/null | grep -qE "^unittest[[:space:]]+${version//./\\.}"; then
  helm plugin uninstall unittest >/dev/null 2>&1 || true
  helm plugin install https://github.com/helm-unittest/helm-unittest.git --version "v${version}" --verify=false
fi
