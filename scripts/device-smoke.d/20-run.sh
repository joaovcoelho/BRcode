# shellcheck shell=bash
#
# Copyright (c) 2025 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# U3 Run journey, sourced after 10-terminal.sh (reuses ui_center / term_wait / term_text).
# Copies the demo project into the app's granted folder, opens demo/src/index.ts from
# the explorer, taps Run twice and asserts the greeting with no stale-session error.

tree=$(adb logcat -d -s ReactNativeJS:I | grep -o '"safTreeUri":"[^"]*"' | tail -1 | sed 's/.*tree\/primary%3A//; s/"$//')
[ -n "$tree" ] || die "no primary: workspace grant in logcat"
GRANT_DIR="/sdcard/$(python3 -c 'import sys, urllib.parse; print(urllib.parse.unquote(sys.argv[1]))' "$tree")"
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
term_wait 'Hello, Ana (30)'
# A second Run replaces the first session; the killed one must not leak an error line.
sleep 8
tap_ui 'resource-id="run-active"'
sleep 8
term_text > "$OUT/run.txt"
[ "$(grep -c 'Hello, Ana (30)' "$OUT/run.txt")" -ge 2 ] || { cat "$OUT/run.txt" >&2; die "second Run printed no greeting"; }
# Only the pushed SAF copy may run: a stale POSIX copy from an earlier edit would print more.
grep -qv -e 'Hello, Ana (30)' -e ' \$' -e '^\[exit' -e '^smoke-42$' -e '^$' "$OUT/run.txt" \
  && { cat "$OUT/run.txt" >&2; die "Run printed output the pushed index.ts does not produce"; }
grep -q '\[error' "$OUT/run.txt" && { cat "$OUT/run.txt" >&2; die "stale session error after a second Run"; }
shot run-index-ts
log "run: demo/src/index.ts printed the greeting twice"
