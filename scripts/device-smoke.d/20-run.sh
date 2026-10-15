# shellcheck shell=bash
#
# Copyright (c) 2025 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# U3 Run journey, sourced after 10-terminal.sh (reuses ui_center / term_wait / term_text).
# Copies the demo project into the app's granted folder, opens demo/src/index.ts from
# the explorer, taps Run twice and asserts the greeting with no stale-session error.
# Per-run nonces prove the pushed SAF bytes ran, not a POSIX copy left by an earlier run.

tree=$(adb logcat -d -s ReactNativeJS:I | grep -o '"safTreeUri":"[^"]*"' | tail -1 | sed 's/.*tree\/primary%3A//; s/"$//')
[ -n "$tree" ] || die "no primary: workspace grant in logcat"
GRANT_DIR="/sdcard/$(python3 -c 'import sys, urllib.parse; print(urllib.parse.unquote(sys.argv[1]))' "$tree")"
NONCE1="nonce-$(basename "$OUT")-1"
NONCE2="nonce-$(basename "$OUT")-2"
echo "console.log('$NONCE1');" >> "$OUT/demo/src/index.ts"
adb shell rm -rf "$GRANT_DIR/demo"
adb push "$OUT/demo" "$GRANT_DIR/demo" > /dev/null

tap_ui() {
  local at
  at=$(ui_center "$1")
  [ -n "$at" ] || die "no UI node: $1"
  # shellcheck disable=SC2086
  adb shell input tap $at
  sleep 2
}
tap_ui 'content-desc="Files"'
tap_ui 'content-desc="Refresh Explorer"'
tap_ui 'content-desc="Collapse Folders"'
tap_ui 'text="demo"'
tap_ui 'text="src"'
tap_ui 'text="index.ts"'
tap_ui 'resource-id="run-active"'
term_wait "^$NONCE1\$"
# An external edit (new bytes in the SAF folder, editor not dirty) must be what the next Run runs.
sed "s/$NONCE1/$NONCE2/" "$OUT/demo/src/index.ts" > "$OUT/index-edited.ts"
adb push "$OUT/index-edited.ts" "$GRANT_DIR/demo/src/index.ts" > /dev/null
# The second Run also replaces the first session; the killed one must not leak an error line.
tap_ui 'resource-id="run-active"'
term_wait "^$NONCE2\$"
term_text > "$OUT/run.txt"
grep -q '\[error' "$OUT/run.txt" && { cat "$OUT/run.txt" >&2; die "stale session error after a second Run"; }
shot run-index-ts
log "run: demo/src/index.ts ran the pushed bytes, then the externally edited ones"
