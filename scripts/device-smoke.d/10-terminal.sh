# shellcheck shell=bash
#
# Copyright (c) 2025 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# U2 terminal journey, sourced by scripts/device-smoke.sh. Needs the app's last
# workspace grant (the shell starts in its posixRoot). Opens the terminal panel,
# runs echo / exit 3 through the real PTY and asserts the rendered text, read
# back from the UI tree (resource-id term-native).

ui_dump() { ADB_TIMEOUT=30 adb shell uiautomator dump /sdcard/brcode-ui.xml > /dev/null; ADB_TIMEOUT=30 adb shell cat /sdcard/brcode-ui.xml; }
# Center of the first node matching an attribute fragment, in device pixels.
ui_center() {
  ui_dump | python3 -c '
import re, sys
m = re.search(sys.argv[1] + r"[^>]*bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]\"", sys.stdin.read())
print((int(m[1]) + int(m[3])) // 2, (int(m[2]) + int(m[4])) // 2) if m else print("")
' "$1"
}
# The native terminal (BRTerminalView, resource-id term-native) publishes its transcript tail as
# content-desc in debug builds.
term_text() {
  ui_dump | python3 -c '
import html, re, sys
# uiautomator single-quotes an attribute that holds a double quote.
m = re.search(r"<node [^>]*resource-id=\"term-native\"[^>]*?content-desc=(?:\"([^\"]*)\"|\x27([^\x27]*)\x27)", sys.stdin.read())
print(html.unescape(m[1] if m[1] is not None else m[2]) if m else "")
'
}
term_wait() {
  for _ in $(seq 1 20); do
    term_text > "$OUT/terminal.txt"
    grep -q -- "$1" "$OUT/terminal.txt" && return 0
    sleep 1
  done
  cat "$OUT/terminal.txt" >&2
  die "terminal never showed: $1"
}
# Keys go to the focused TerminalView. The first tap focuses it and opens the soft keyboard; give
# the IME time to bind before typing, or its first key event is lost.
term_run() {
  if ! ui_dump | grep -q 'resource-id="term-native"[^>]*focused="true"'; then
    # shellcheck disable=SC2046
    adb shell input tap $(ui_center 'resource-id="term-native"')
    sleep 3
  fi
  # Spaces become %s for `input text`; single quotes are escaped for the device shell.
  adb shell "input text '$(printf '%s' "$1" | sed "s/ /%s/g; s/'/'\\\\''/g")'"
  sleep 0.5
  adb shell input keyevent 66
}

adb shell pm grant "$APP" android.permission.POST_NOTIFICATIONS 2> /dev/null || true
# shellcheck disable=SC2046
adb shell input tap $(ui_center 'content-desc="Terminal"')
term_wait ' \$'
shot terminal-open
term_run 'echo smoke-$((6*7))'
term_wait '^smoke-42$'
adb shell dumpsys activity services "$APP" | grep -q 'SessionService' || die "SessionService not running with a live PTY"
term_run 'exit 3'
term_wait '\[exit 3\]'
shot terminal-exit
log "terminal: echo, SessionService and exit 3 ok"
