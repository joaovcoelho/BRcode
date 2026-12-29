#!/usr/bin/env bash
#
# Copyright (c) 2026 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file in the project root for details.
#
# Quick device smoke, no model: ANDROID_SERIAL=<serial> scripts/device-smoke-quick.sh [--apk <apk>] [--fresh]
# --apk installs the APK; --fresh uninstalls the app first. Debug builds need Metro running on 8081 (never started here).
# First run (terms, workspace picker, Device Check) is handled. The marketplace check needs network.
# Prints `PASS|FAIL <name> <s>` per check and `SUMMARY pass=N fail=M seconds=T`; exit 1 on any FAIL.
# On a FAIL it saves a screenshot, the layout and 300 logcat lines to build/smoke/<timestamp>/.

set -euo pipefail

APP="${APP:-com.brcode.app}"
SER="${ANDROID_SERIAL:?set ANDROID_SERIAL to the emulator serial}"
ADB_BIN="${ANDROID_HOME:-$HOME/Library/Android/sdk}/platform-tools/adb"
EXT_SRC="${EXT_SRC:-$(cd "$(dirname "$0")/.." && pwd)/build/test-extensions/brcode-annotation}"
EXT_REL="files/extensions/brcode.brcode-annotation-0.2.1"
PW=smokepw1234
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APK=""
FRESH=0
while [ $# -gt 0 ]; do
  case "$1" in
    --apk) APK="${2:?--apk needs a path}"; shift 2 ;;
    --fresh) FRESH=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

adb() { "$ADB_BIN" -s "$SER" "$@"; }
lay() { android layout --flat --device="$SER" 2> /dev/null || true; }
tap() { android input tap --device="$SER" --wait=10000 --match=first "$1" > /dev/null 2>&1; }
# Label lookups match accessibility labels or text exactly.
has_label() { grep -qF -e "\"content-desc\":\"$1\"" -e "\"text\":\"$1\"" <<< "$2"; }
wait_for_layout() { # <label> <timeout s>
  local end=$((SECONDS + $2))
  while [ "$SECONDS" -lt "$end" ]; do
    has_label "$1" "$(lay)" && return 0
    sleep 1
  done
  return 1
}
js_log() { adb logcat -d -s ReactNativeJS:I; }
wait_for_log() { # <regex> <timeout s>
  local end=$((SECONDS + $2))
  while [ "$SECONDS" -lt "$end" ]; do
    js_log | grep -qE -- "$1" && return 0
    sleep 1
  done
  return 1
}

PASSES=0
FAILS=0
EVIDENCE=""
save_evidence() {
  EVIDENCE="$ROOT/build/smoke/$(date +%Y%m%d-%H%M%S)"
  mkdir -p "$EVIDENCE"
  android screen capture --device="$SER" -o "$EVIDENCE/screen.png" > /dev/null 2>&1 || true
  lay > "$EVIDENCE/layout.json"
  adb logcat -d | tail -300 > "$EVIDENCE/logcat.txt"
  echo "evidence: $EVIDENCE"
}
check() { # <name> <function>
  local t=$SECONDS
  if "$2"; then
    PASSES=$((PASSES + 1)); echo "PASS $1 $((SECONDS - t))s"
  else
    FAILS=$((FAILS + 1)); echo "FAIL $1 $((SECONDS - t))s"
    [ -n "$EVIDENCE" ] || save_evidence
  fi
}
finish() {
  echo "SUMMARY pass=$PASSES fail=$FAILS seconds=$((SECONDS - START))"
  [ "$FAILS" = 0 ]
  exit
}

# setup ---------------------------------------------------------------------
setup() {
  if [ "$FRESH" = 1 ]; then adb uninstall "$APP" > /dev/null 2>&1 || true; fi
  if [ -n "$APK" ]; then android install --device="$SER" "$APK" > /dev/null 2>&1 || return 1; fi
  adb shell pm path "$APP" | grep -q package || { echo "  $APP is not installed (pass --apk)"; return 1; }
  # run-as works only for a debuggable build, which loads its JS from Metro.
  if adb shell "run-as $APP true" > /dev/null 2>&1; then
    curl -sf --max-time 5 localhost:8081/status | grep -q running || { echo '  debug build but Metro is not running on 8081'; return 1; }
    adb reverse tcp:8081 tcp:8081 > /dev/null
  fi
}

# first run -----------------------------------------------------------------
# Each known screen is handled only when it is shown. System picker labels differ by Android version, so
# every tap is chosen from a short list and the one that matched is printed.
tap_alt() {
  local sel
  for sel in "$@"; do
    if tap "$sel"; then echo "  first_run: tapped $sel"; return 0; fi
  done
  return 1
}
first_run() {
  adb shell pm grant "$APP" android.permission.POST_NOTIFICATIONS 2> /dev/null || true
  adb logcat -G 16M > /dev/null
  adb logcat -c
  adb shell am force-stop "$APP"
  adb shell am start -n "$APP/.MainActivity" > /dev/null
  local end=$((SECONDS + 150)) l
  while [ "$SECONDS" -lt "$end" ]; do
    l=$(lay)
    if has_label 'BRcode Terms of Use' "$l"; then
      tap_alt 'desc=Accept the terms' 'text=Accept'
    elif grep -qF 'Allow BRcode to access files in' <<< "$l"; then
      tap_alt 'id=android:id/button1' 'text=Allow' 'text=ALLOW'
    elif grep -qF 'com.google.android.documentsui' <<< "$l"; then
      if grep -qiE "Can.t use this folder" <<< "$l"; then
        tap_alt 'text=Documents'
      else
        tap_alt 'text=USE THIS FOLDER' 'text=Use this folder'
      fi
    elif has_label 'Start a workspace' "$l"; then
      tap_alt 'desc=Open folder' 'text=Open folder' 'desc=Start a workspace'
    elif has_label 'Close Device Check' "$l"; then
      tap_alt 'desc=Close Device Check' 'text=Done'
    elif has_label 'Later' "$l"; then
      tap_alt 'text=Later'
    elif has_label 'Command palette' "$l"; then
      return 0
    fi
    sleep 1.5
  done
  return 1
}

# 1 launch ------------------------------------------------------------------
crash_free() {
  local t
  t=$(adb logcat -d)
  ! grep -qE 'FATAL EXCEPTION' <<< "$t" && ! grep -qE ' E ReactNativeJS' <<< "$t"
}
launched() { wait_for_layout 'Command palette' 60 && crash_free; }

# 2 loader ------------------------------------------------------------------
has_loader() { [ "$(unzip -l "$APK" | grep -c 'lib/arm64-v8a/libbrexec')" = 2 ]; }

# 4 extension ---------------------------------------------------------------
palette_run() { # <query, spaces as %s> <row label>
  has_label 'Close sidebar' "$(lay)" && tap 'desc=Close sidebar'
  tap 'desc=Command palette' || return 1
  sleep 1.5
  adb shell input text "$1"
  tap "desc=$2"
}
push_ext() {
  local tmp
  tmp=$(mktemp -d)
  cp -R "$EXT_SRC/." "$tmp/"
  rm -f "$tmp/test.js"
  python3 - "$tmp" <<'PY'
import json, re, sys
d = sys.argv[1]
pkg = json.load(open(d + '/package.json'))
pkg['contributes']['commands'].append({'command': 'brcodeAnnotation.smokeSetting', 'title': 'Annotation: Smoke setting'})
pkg['contributes']['configuration'] = {'properties': {'brcode.smoke': {'type': 'string', 'default': ''}}}
json.dump(pkg, open(d + '/package.json', 'w'))
js = open(d + '/extension.js').read()
# No password prompt at startup: the check opens it from the palette so it also runs on a used device.
js = re.sub(r"  if \(\(await context\.secrets\.get\('password'\)\) === undefined\) \{\n    await setPassword\(context\);\n  \}\n", '', js, count=1)
js = js.replace("  log('password set');", "  log('password set');\n  console.log('smoke: password set');", 1)
js = js.replace("    registerNotesView(context)\n  );", "    vscode.commands.registerCommand('brcodeAnnotation.smokeSetting', () => vscode.workspace.getConfiguration('brcode').update('smoke', 'ok', vscode.ConfigurationTarget.Global)),\n    registerNotesView(context)\n  );", 1)
assert 'smokeSetting' in js and 'smoke: password set' in js and 'await setPassword' not in js.split('async function setPassword')[0]
open(d + '/extension.js', 'w').write(js)
PY
  adb shell "run-as $APP sh -c 'rm -rf $EXT_REL files/eh/User/settings.json && mkdir -p $EXT_REL'"
  local f
  (cd "$tmp" && find . -type f | sed 's#^\./##') | while read -r f; do
    adb shell "run-as $APP sh -c 'mkdir -p \"$EXT_REL/$(dirname "$f")\" && cat > \"$EXT_REL/$f\"'" < "$tmp/$f"
  done
}
ext_activates() {
  push_ext || return 1
  palette_run Trust 'Workspaces: Trust This Folder' || return 1
  wait_for_log '\[eh\] activated brcode.brcode-annotation' 30 && return 0
  # Already trusted: the trust command restarts nothing, so restart the host to load the new folder.
  tap 'desc=Extensions' && tap 'desc=Restart Extension Host' || return 1
  wait_for_log '\[eh\] activated brcode.brcode-annotation' 30
}

# 3 host ready --------------------------------------------------------------
host_ready() { wait_for_log '\[eh\] ready in' 60; }

# 5 quick input -------------------------------------------------------------
answer_input() { # <prompt text shown on the card>
  local end=$((SECONDS + 20)) l
  while [ "$SECONDS" -lt "$end" ]; do
    l=$(lay)
    if grep -qF "$1" <<< "$l" && has_label 'Input' "$l"; then
      tap 'desc=Input' && sleep 1 && adb shell input text "$PW" && tap 'desc=OK'
      return 0
    fi
    has_label 'Respond to BRcode Annotation' "$l" && tap 'desc=Respond to BRcode Annotation'
    sleep 1
  done
  return 1
}
quick_input() {
  palette_run Set%spassword 'Annotation: Set password' || return 1
  answer_input 'Choose a password that locks your notes' || return 1
  answer_input 'Type the same password again' || return 1
  wait_for_log 'smoke: password set' 20 || return 1
  ! adb logcat -d | grep -qF "$PW"
}

# 6 markdown ----------------------------------------------------------------
markdown_renders() {
  local id end l
  tap 'desc=Extensions' || return 1
  tap 'desc=Marketplace tab' || return 1
  # The tab can show the network consent, a result list, or the last opened extension.
  end=$((SECONDS + 40))
  id=""
  while [ -z "$id" ] && [ "$SECONDS" -lt "$end" ]; do
    l=$(lay)
    if has_label 'Allow marketplace network access' "$l"; then tap 'desc=Allow marketplace network access'
    elif has_label 'Back to results' "$l"; then tap 'desc=Back to results'
    else id=$(grep -o '"content-desc":"Open [^ "]*\.[^"]*"' <<< "$l" | head -1 | cut -d'"' -f4 || true)
    fi
    sleep 1
  done
  [ -n "$id" ] || return 1
  tap "desc=$id" || return 1
  wait_for_layout 'Back to results' 20 || return 1
  sleep 4
  ! has_label 'Markdown renderer unavailable; showing the raw text.' "$(lay)" || return 1
  # The README WebView is wider than a stub: any WebView taller than 100 px counts.
  android layout --full --flat --device="$SER" | python3 -c '
import json, re, sys
def walk(n):
    if isinstance(n, list):
        for x in n: yield from walk(x)
    elif isinstance(n, dict):
        yield n
        yield from walk(n.get("content", []))
for n in walk(json.load(sys.stdin)):
    m = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", n.get("bounds", ""))
    if "WebView" in n.get("class", "") and m and int(m[4]) - int(m[2]) > 100: sys.exit(0)
sys.exit(1)'
}

# 7 terminal ----------------------------------------------------------------
terminal_echo() {
  local l
  l=$(lay)
  if has_label 'Close sidebar' "$l"; then tap 'desc=Close sidebar'; l=$(lay); fi
  grep -qF 'term-native' <<< "$l" || tap 'desc=Terminal' || return 1
  wait_for_layout 'Close panel' 20 || return 1
  sleep 2
  tap 'id=term-native' || return 1
  # The first key is lost while the keyboard binds.
  sleep 3
  adb shell "input text 'echo%sSMOKE_\$((40+2))'"
  adb shell input keyevent 66
  local end=$((SECONDS + 20))
  while [ "$SECONDS" -lt "$end" ]; do
    lay | grep -qF 'SMOKE_42' && return 0
    sleep 1
  done
  return 1
}

# 8 settings ----------------------------------------------------------------
setting_written() {
  palette_run Smoke%ssetting 'Annotation: Smoke setting' || return 1
  local end=$((SECONDS + 15))
  while [ "$SECONDS" -lt "$end" ]; do
    adb shell "run-as $APP cat files/eh/User/settings.json" 2> /dev/null | grep -qE '"brcode.smoke": *"ok"' && return 0
    sleep 1
  done
  return 1
}

# 10 drawer top strip -------------------------------------------------------
# Dead-touch guard: the first clickable row right under the drawer toolbar (y 189-294 px) must respond.
center_of() { # strip | view: "x y" of the first matching clickable node
  lay | python3 -c '
import json, re, sys
def walk(n):
    if isinstance(n, list):
        for x in n: yield from walk(x)
    elif isinstance(n, dict):
        yield n
        yield from walk(n.get("content", []))
rows = []
nodes = list(walk(json.load(sys.stdin)))
# The editor tab bar sits in the same y range under the drawer; rows start below the drawer toolbar.
toolbar_bottom = max([int(re.findall(r"\d+", n["bounds"])[3]) for n in nodes if n.get("content-desc") == "Refresh Explorer"] or [189])
for n in nodes:
    m = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", n.get("bounds", ""))
    if not m or "CLICKABLE" not in n.get("interactions", []): continue
    x0, y0, x1, y1 = map(int, m.groups())
    if sys.argv[1] == "strip" and y0 >= toolbar_bottom and (y0 + y1) // 2 <= 294 and x1 < 900: rows.append((y0, (x0 + x1) // 2, (y0 + y1) // 2))
    if sys.argv[1] == "view" and " \u00b7 " in n.get("content-desc", ""): rows.append((y0, (x0 + x1) // 2, (y0 + y1) // 2))
if not rows: sys.exit(1)
print(*sorted(rows)[0][1:])' "$1"
}
# The layout is one JSON line: split per node, drop the status bar (clock changes).
screen_sig() { lay | tr '{' '\n' | grep -v systemui | cksum; }
wait_screen_change() { # <signature before> <timeout s>
  local end=$((SECONDS + $2))
  while [ "$SECONDS" -lt "$end" ]; do
    [ "$(screen_sig)" != "$1" ] && return 0
    sleep 1
  done
  return 1
}
drawer_top_strip() {
  local l before at
  adb shell 'echo smoke > /sdcard/Documents/brcode-smoke-note.txt' || true
  l=$(lay)
  has_label 'Refresh Explorer' "$l" || { tap 'desc=Files' || return 1; wait_for_layout 'Refresh Explorer' 10 || return 1; }
  tap 'desc=Refresh Explorer' || return 1
  local end=$((SECONDS + 10))
  at=""
  while [ -z "$at" ] && [ "$SECONDS" -lt "$end" ]; do at=$(center_of strip || true); sleep 1; done
  [ -n "$at" ] || { echo '  no row in the drawer top strip'; return 1; }
  before=$(screen_sig)
  # shellcheck disable=SC2086
  adb shell input tap $at
  wait_screen_change "$before" 10 || { echo '  strip row did not respond'; return 1; }
  tap 'desc=Extension Views' || return 1
  wait_for_layout 'Extension Views' 10 || return 1
  at=$(center_of view) || { echo '  no extension view row'; return 1; }
  before=$(screen_sig)
  # shellcheck disable=SC2086
  adb shell input tap $at
  wait_screen_change "$before" 10 || { echo '  extension view row did not respond'; return 1; }
  if has_label 'Back to extension views' "$(lay)"; then
    tap 'desc=Back to extension views' && wait_for_layout 'Extension Views' 10 || return 1
  fi
}

# run -----------------------------------------------------------------------
START=$SECONDS
echo "device smoke on $SER"
check 'setup: install, Metro' setup
[ "$FAILS" = 0 ] || finish
check 'first_run: terms, workspace, Device Check' first_run
check '1 app launches, no FATAL EXCEPTION or ReactNativeJS error' launched
if [ -n "$APK" ]; then check '2 APK has the exec loader (libbrexec x2)' has_loader; else echo 'SKIP 2 APK has the exec loader (no --apk)'; fi
check '3 extension host ready' host_ready
check '4 test extension activates' ext_activates
check '5 quick input card shown, answer reaches the extension' quick_input
check '6 markdown README renders with height' markdown_renders
check '7 terminal runs echo SMOKE_$((40+2))' terminal_echo
check '8 command writes a setting to settings.json' setting_written
check '9 drawer top strip responds' drawer_top_strip
check '10 no crash during the run' crash_free
finish
