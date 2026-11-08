#!/usr/bin/env bash
# Serves a fake release feed on 127.0.0.1:8099 and points a debug build at it.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
port=8099
apk="BRcode-v0.81-FULL-arm64-v8a.apk"

head -c 1024 /dev/zero > "$tmp/$apk"
shasum -a 256 "$tmp/$apk" | sed "s#$tmp/##" > "$tmp/$apk.sha256"
sed "s#https://github.com/joaovcoelho/BRcode/releases/download/v0.81-FULL#http://127.0.0.1:$port#g" \
  "$root/src/host/__tests__/fixtures/releases.json" > "$tmp/releases.json"

adb reverse "tcp:$port" "tcp:$port"
echo "http://127.0.0.1:$port/releases.json" | adb shell run-as com.brcode.app sh -c 'cat > files/update-feed-url'

echo "Serving $tmp on 127.0.0.1:$port. Press Ctrl+C to stop."
echo "Next: restart the debug app (automatic card), or Settings > Check for updates (manual)."
echo "The placeholder APK is not a real app: Update ends at Android's installer or a CHECKSUM/SIGNATURE message."
python3 -m http.server "$port" --bind 127.0.0.1 --directory "$tmp"
