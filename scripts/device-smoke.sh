#!/usr/bin/env bash
#
# Copyright (c) 2026 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file in the project root for details.
#
# Device smoke run (KTD16): build, install, launch on a booted device/emulator,
# push a demo project, run journey steps, save screenshots + logcat, and fail on
# SELinux denials or ReactNativeJS errors.
#
# Usage: scripts/device-smoke.sh [--no-build]
# Journey steps: scripts/device-smoke.d/*.sh are sourced in order. They get $OUT
# and the helpers `tap X Y` (1080x2400 px, scaled to the device), `shot NAME`,
# `type TEXT`, `adb` (honours ANDROID_SERIAL).
# Does not start the emulator: boot AVD $AVD first (emulator -avd brcode34).

set -euo pipefail

export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
AVD="${AVD:-brcode34}"
APP="${APP:-com.brcode.app}"
export PATH="$ANDROID_HOME/platform-tools:$PATH"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/build/device-smoke/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$OUT"
APK="$ROOT/android/app/build/outputs/apk/full/debug/app-full-debug.apk"

log() { echo "[smoke] $*"; }
die() { echo "[smoke] FAIL: $*" >&2; exit 1; }

BUILD=1
for arg in "$@"; do
  case "$arg" in
    --no-build) BUILD=0 ;;
    *) die "unknown argument: $arg" ;;
  esac
done

if [ "$BUILD" = 1 ]; then
  log "assembleFullDebug"
  (cd "$ROOT/android" && ./gradlew :app:assembleFullDebug) > "$OUT/gradle.log" 2>&1 \
    || die "assembleFullDebug failed, see $OUT/gradle.log"
fi
[ -f "$APK" ] || die "no APK at $APK (run without --no-build)"

# Booted device ------------------------------------------------------------
adb devices | awk 'NR>1 && $2=="device"' | grep -q . \
  || die "no device attached; start the emulator first: emulator -avd $AVD"
for _ in $(seq 1 60); do
  [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break
  sleep 1
done
[ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] \
  || die "device attached but not booted after 60s"
log "device: $(adb shell getprop ro.product.model | tr -d '\r') (AVD wanted: $AVD)"

log "install"
adb install -r "$APK" > "$OUT/install.log" 2>&1 || die "install failed, see $OUT/install.log"

# Metro --------------------------------------------------------------------
# Always a fresh Metro: without watchman a running one can keep serving a stale bundle.
pkill -f 'react-native start' 2> /dev/null || true
for _ in $(seq 1 10); do curl -fs http://localhost:8081/status > /dev/null || break; sleep 1; done
log "starting Metro (log: $OUT/metro.log)"
# exec + full redirection so Metro holds none of this script's fds (callers may pipe us).
(cd "$ROOT" && exec nohup npx react-native start --reset-cache < /dev/null > "$OUT/metro.log" 2>&1) &
disown
for _ in $(seq 1 60); do
  curl -fs http://localhost:8081/status | grep -q running && break
  sleep 1
done
curl -fs http://localhost:8081/status | grep -q running || die "Metro did not come up on 8081"
adb reverse tcp:8081 tcp:8081 > /dev/null

# Demo project -------------------------------------------------------------
DEMO="$OUT/demo"
mkdir -p "$DEMO/src"
cat > "$DEMO/src/index.ts" <<'TS'
interface User {
  name: string;
  age: number;
}

function greet(user: User): string {
  return `Hello, ${user.name} (${user.age})`;
}

console.log(greet({name: "Ana", age: 30}));
TS
cat > "$DEMO/main.py" <<'PY'
def main():
    print("hello from python")


if __name__ == "__main__":
    main()
PY
cat > "$DEMO/package.json" <<'JSON'
{
  "name": "demo",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "start": "node src/index.ts"
  }
}
JSON
printf '# demo\n\nBRcode device smoke project.\n' > "$DEMO/README.md"
adb shell rm -rf /sdcard/Download/demo
adb push "$DEMO" /sdcard/Download/demo > /dev/null

# Helpers for journey steps ------------------------------------------------
# Every adb call from here on is bounded (no coreutils timeout on macOS: perl alarm + exec). A frozen
# device, or a host that went to sleep mid-run, fails the run loudly instead of hanging it.
ADB_BIN=$(command -v adb)
adb() {
  local rc=0
  perl -e 'alarm shift; exec @ARGV' "${ADB_TIMEOUT:-120}" "$ADB_BIN" "$@" || rc=$?
  [ "$rc" != 142 ] || echo "[smoke] FAIL: adb timed out after ${ADB_TIMEOUT:-120}s: adb $*" >&2
  return "$rc"
}
read -r DEV_W DEV_H < <(adb shell wm size | tail -1 | sed 's/.*: //; s/x/ /' | tr -d '\r')
tap() { adb shell input tap $(($1 * DEV_W / 1080)) $(($2 * DEV_H / 2400)); sleep 1; }
shot() { adb exec-out screencap -p > "$OUT/$1.png"; log "shot $OUT/$1.png"; }
type() { adb shell input text "$(printf '%s' "$1" | sed 's/ /%s/g')"; sleep 0.5; }

# Launch -------------------------------------------------------------------
# The default 256 KB ring rotates mid-run; the scan below and the EH cold-start line need it all.
adb logcat -G 16M > /dev/null
adb logcat -c
adb shell am force-stop "$APP"
log "launch $APP"
adb shell am start -n "$APP/.MainActivity" > /dev/null
# A cold Metro bundle can take minutes; wait for React to mount instead of a fixed sleep.
for _ in $(seq 1 180); do
  adb logcat -d -s ReactNativeJS:I 2>/dev/null | grep -q 'Running "BRcode"' && break
  sleep 1
done
adb logcat -d -s ReactNativeJS:I | grep -q 'Running "BRcode"' || die "app did not mount within 180s"
sleep 5
shot launch

for step in "$ROOT"/scripts/device-smoke.d/*.sh; do
  [ -e "$step" ] || continue
  log "step $(basename "$step")"
  # shellcheck source=/dev/null
  source "$step"
done

# Scan ---------------------------------------------------------------------
adb logcat -d > "$OUT/logcat.txt"
# Match denials by the app's SELinux context (uid-scoped categories), not only the
# package name: denials for child processes (node, git, sh) do not always carry it.
APP_UID=$(adb shell cmd package list packages -U "$APP" | sed -n 's/.*uid:\([0-9]*\).*/\1/p' | tr -d '\r')
grep 'avc: denied' "$OUT/logcat.txt" | grep -E "$APP|untrusted_app.*:c$(( (APP_UID - 10000) % 256 ))," > "$OUT/avc.txt" || true
grep -E ' E ReactNativeJS' "$OUT/logcat.txt" > "$OUT/js-errors.txt" || true
grep -E "FATAL EXCEPTION|ANR in $APP|Process: $APP" "$OUT/logcat.txt" > "$OUT/crashes.txt" || true
[ -n "$(adb shell pidof "$APP" | tr -d '\r')" ] || echo "process $APP not running at end of smoke" >> "$OUT/crashes.txt"
AVC_N=$(wc -l < "$OUT/avc.txt" | tr -d ' ')
JS_N=$(wc -l < "$OUT/js-errors.txt" | tr -d ' ')
CRASH_N=$(wc -l < "$OUT/crashes.txt" | tr -d ' ')

{
  echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "avd: $AVD"
  echo "app: $APP"
  echo "avc_denied: $AVC_N"
  echo "reactnativejs_errors: $JS_N"
  echo "crashes: $CRASH_N"
  echo "logcat: $OUT/logcat.txt"
  echo "screenshots: $(cd "$OUT" && ls ./*.png | tr '\n' ' ')"
} > "$OUT/summary.txt"
cat "$OUT/summary.txt"

if [ "$AVC_N" != 0 ] || [ "$JS_N" != 0 ] || [ "$CRASH_N" != 0 ]; then
  cat "$OUT/avc.txt" "$OUT/js-errors.txt" "$OUT/crashes.txt" >&2
  die "$AVC_N avc denials, $JS_N ReactNativeJS errors, $CRASH_N crashes"
fi
log "PASS ($OUT)"
