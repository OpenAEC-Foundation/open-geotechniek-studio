#!/usr/bin/env bash
# Starts the unpacked AppImage as the shared Linux environment (OpenAEC Linux) does: a small Wayland
# compositor, software rendering, no FUSE, no tray, keyring or notification service.
# Usage: test-linux-environment.sh <AppImage> <output folder>
set -euo pipefail
image=$(realpath "$1"); out=$(realpath -m "$2"); root=$(cd "$(dirname "$0")/../.." && pwd)
mkdir -p "$out"
work=$(mktemp -d); cd "$work"
cp "$image" app.AppImage; chmod +x app.AppImage
./app.AppImage --appimage-extract >/dev/null
export XDG_RUNTIME_DIR="$work/run" HOME="$work/home" XDG_CONFIG_HOME="$work/config" XDG_DATA_HOME="$work/data"
mkdir -p "$XDG_RUNTIME_DIR" "$HOME" "$XDG_CONFIG_HOME" "$XDG_DATA_HOME" "$work/openaec"; chmod 700 "$XDG_RUNTIME_DIR"
unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS
export WLR_BACKENDS=headless WLR_RENDERER=pixman WLR_LIBINPUT_NO_DEVICES=1 LIBGL_ALWAYS_SOFTWARE=1 GALLIUM_DRIVER=llvmpipe
app=''; compositor=''
cleanup() { [ -z "$app" ] || kill -KILL -- "-$app" 2>/dev/null || true; [ -z "$compositor" ] || kill "$compositor" 2>/dev/null || true; }
trap cleanup EXIT

printf 'env > "%s"\n' "$work/session" > "$work/session.sh"
labwc -s "sh $work/session.sh" >"$out/labwc.log" 2>&1 & compositor=$!
for _ in $(seq 50); do [ -s "$work/session" ] && break; sleep 0.2; done
WAYLAND_DISPLAY=$(sed -n 's/^WAYLAND_DISPLAY=//p' "$work/session"); DISPLAY=$(sed -n 's/^DISPLAY=//p' "$work/session")
export WAYLAND_DISPLAY DISPLAY

secret=$(python3 -c 'import secrets; print(secrets.token_hex(16))'); port=4177
start() {
  OPENAEC_BEHEERD=1 OPENAEC_MAP="$work/openaec" OPENAEC_TAAL=nl OPENAEC_MCP_POORT=$port OPENAEC_MCP_GEHEIM=$secret \
    setsid "$work/squashfs-root/AppRun" "$@" >"$out/app.log" 2>&1 & app=$!
}
post() { curl -s -m 30 -o "$work/reply" -w '%{http_code}' -H "Authorization: Bearer $secret" -H 'Content-Type: application/json' "${@:3}" -d "$2" "http://127.0.0.1:$port/$1"; }
connect() {
  for _ in $(seq 90); do
    [ "$(post connect '{"name":"environment-test"}' || true)" = 200 ] && { session=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["session"])' "$work/reply"); return; }
    kill -0 "$app" 2>/dev/null || { echo "The app stopped:"; tail -30 "$out/app.log"; exit 1; }
    sleep 1
  done
  echo "The app did not become ready"; tail -30 "$out/app.log"; exit 1
}
call() { [ "$(post call "{\"session\":\"$session\",\"tool\":\"$1\",\"arguments\":$2}")" = 200 ] || { echo "Tool $1 failed"; cat "$work/reply"; exit 1; }; }

# At rest, without a file.
start; connect; sleep 5
memory=$(ps -o rss= -g "$app" | awk '{s+=$1} END {printf "%d", s/1024}')
echo "Memory of the Linux app without an open file: ${memory} MB." | tee "$out/memory.md"
kill -TERM -- "$(pgrep -g "$app" -f open-geo-studio | head -1)"
for _ in $(seq 60); do kill -0 "$app" 2>/dev/null || break; sleep 0.25; done
! kill -0 "$app" 2>/dev/null || { echo "The app does not stop on SIGTERM"; exit 1; }

# With a file as start argument.
cp "$root/apps/desktop/public/example.gef" "$work/openaec/example.gef"
start "$work/openaec/example.gef"; connect
[ "$(post connect '{"name":"page"}' -H 'Origin: https://example.com')" = 401 ] || { echo "A web page may not use the MCP server"; exit 1; }
for _ in $(seq 20); do call studio_get_state '{}'; grep -q CPT000000036564 "$work/reply" && break; sleep 1; done
grep -q CPT000000036564 "$work/reply" || { echo "The start file did not open"; cat "$work/reply"; exit 1; }
sleep 2
grim "$out/screenshot.png"
colours=$(python3 -c 'import sys; from PIL import Image; print(len(set(Image.open(sys.argv[1]).convert("RGB").getdata())))' "$out/screenshot.png")
[ "$colours" -gt 200 ] || { echo "The screen is empty ($colours colours)"; exit 1; }

# Signing out: a changed project goes to a recovery file.
call studio_new_project '{"title":"Herstelproef"}'
kill -TERM -- "$(pgrep -g "$app" -f open-geo-studio | head -1)"
for _ in $(seq 60); do kill -0 "$app" 2>/dev/null || break; sleep 0.25; done
! kill -0 "$app" 2>/dev/null || { echo "The app does not stop on SIGTERM"; exit 1; }
ls "$work/openaec/Herstel/"Herstelproef-*.ifcx
cmp "$root/apps/desktop/public/example.gef" "$work/openaec/example.gef"
echo "The unpacked AppImage starts under Wayland without a GPU, opens a file, answers MCP and saves on sign-out ($colours colours)"
