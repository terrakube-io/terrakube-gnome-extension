#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
uuid=terrakube-watch@terrakube.io
glib-compile-schemas --strict --dry-run src/schemas
mkdir -p dist
gnome-extensions pack -f --extra-source=../LICENSE --extra-source=terrakube.svg --extra-source=menu.js --extra-source=model.js --extra-source=client.js --extra-source=worker.js --extra-source=native.js --extra-source=api.js --out-dir=dist src
cd dist
unzip -t "$uuid.shell-extension.zip"
sha256sum "$uuid.shell-extension.zip" > SHA256SUMS
