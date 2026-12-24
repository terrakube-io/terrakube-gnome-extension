#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
gjs -m tests/api.js
gjs -m tests/model.js
gjs -m tests/client.js
bash scripts/build.sh
zip=dist/terrakube-watch@terrakube.io.shell-extension.zip
if unzip -Z1 "$zip" | grep -E '\.py(c|o)?$'; then
    echo "Unexpected non-native runtime in extension" >&2
    exit 1
fi
unzip -p "$zip" LICENSE | cmp - LICENSE
unzip -p "$zip" terrakube.svg | cmp - src/terrakube.svg
unzip -p "$zip" stylesheet.css | cmp - src/stylesheet.css
for module in menu api native worker client model extension prefs; do
    unzip -p "$zip" "$module.js" >/dev/null
done
(cd dist && sha256sum -c SHA256SUMS)
