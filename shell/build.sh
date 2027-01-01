#!/usr/bin/env bash
# Build the device shell's Haskell half with GHC's JavaScript
# backend and copy the result into the web shell, where
# index.html loads it as /core/all.js. See README.md in this
# directory for the full explanation and prerequisites.
set -euo pipefail
cd "$(dirname "$0")"

# A stale dist-newstyle cache can pin the wrong compiler
# interrogation; this program is small, so always start clean.
rm -rf dist-newstyle

# cabal does not derive the cross compiler's ghc-pkg from the
# compiler name in this setup (see cabal.project), so resolve
# the ghcup shim to the real binary and pass it explicitly.
HC_PKG="$(readlink -f "$(command -v javascript-unknown-ghcjs-ghc-pkg)")"

cabal build exe:fc1500-shell --with-hc-pkg="$HC_PKG"

JSEXE="$(find dist-newstyle -name 'fc1500-shell.jsexe' -type d | head -n 1)"
if [ -z "$JSEXE" ]; then
  echo "fc1500-shell.jsexe not found under dist-newstyle" >&2
  exit 1
fi

mkdir -p ../web/public/core
cp "$JSEXE/all.js" ../web/public/core/all.js
echo "copied $JSEXE/all.js -> web/public/core/all.js"
