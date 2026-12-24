#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
if [ -z "${WATCH_TEST_ROOT:-}" ]; then
  root=$(mktemp -d)
  echo "Isolated desktop in $root"
  export HOME="$root" XDG_CONFIG_HOME="$root/config" XDG_DATA_HOME="$root/data" XDG_CACHE_HOME="$root/cache" XDG_RUNTIME_DIR="$root/run" WATCH_TEST_ROOT="$root" LIBGL_ALWAYS_SOFTWARE=1
  unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS
  mkdir -m700 "$XDG_RUNTIME_DIR"
  exec dbus-run-session -- bash tests/shell.sh
fi
id=terrakube-watch@terrakube.io
gnome-extensions install dist/"$id".shell-extension.zip
gsettings set org.gnome.shell enabled-extensions "['$id']"
gnome-shell --headless --wayland --no-x11 --virtual-monitor 1280x800 --sm-disable >"$HOME/shell.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for i in {1..20}; do
  if gnome-extensions info "$id" 2>/dev/null | grep -q 'State: ACTIVE'; then break; fi
  kill -0 "$pid" || break
  sleep .5
done
gnome-extensions info "$id"
gnome-extensions info "$id" | grep 'State: ACTIVE'
export WAYLAND_DISPLAY=wayland-0
export GSETTINGS_SCHEMA_DIR="$XDG_DATA_HOME/gnome-shell/extensions/$id/schemas"
cp src/client.js src/model.js "$HOME"
sed '/^import { ExtensionPreferences }/c class ExtensionPreferences {}' src/prefs.js >"$HOME/prefs.js"
cp tests/mock-catalog.js "$HOME/mock-catalog.js"
sed -i "s/{ invoke, selected, connection, message }/{ selected, connection, message }/" "$HOME/prefs.js"
echo "import { invoke } from './mock-catalog.js';" >> "$HOME/prefs.js"
cp tests/prefs.js "$HOME/check.js"
GSETTINGS_BACKEND=memory gjs -m "$HOME/check.js"
gjs -m tests/session.js
gnome-extensions disable "$id"
gnome-extensions enable "$id"
sleep 1
gnome-extensions info "$id" | grep 'State: ACTIVE'
