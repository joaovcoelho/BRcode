# shellcheck shell=bash
#
# Copyright (c) 2026 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# U6 vendor extension host, sourced after 50-scm.sh (reuses GRANT_DIR, tap_ui, ui_center, ui_wait).
# Installs the brcode-noop fixture into filesDir/extensions with run-as, restricts then trusts the
# folder from the palette (restricted mode skips it, trusted mode activates it), runs
# "BRcode Noop: Hello" from the palette and reads the extension's console line in logcat, then
# again after 60 s in the background. Records cold and warm time to ready in $OUT/eh-times.txt.

FIXTURE="$ROOT/src/host/__tests__/fixtures/brcode-noop"
EXT_REL="files/extensions/brcode.brcode-noop-0.0.1"

js_log() { adb logcat -d -s ReactNativeJS:I; }
log_count() { js_log | grep -c -- "$1" || true; }
# Wait until PATTERN appears more often than BEFORE (an earlier count).
log_wait_more() {
  for _ in $(seq 1 30); do
    [ "$(log_count "$1")" -gt "$2" ] && return 0
    sleep 1
  done
  js_log | grep '\[eh\]' | tail -40 > "$OUT/eh-log.txt"
  die "logcat never showed: $1 (see $OUT/eh-log.txt)"
}
palette_run() {
  local sel="text=\"$2\" resource-id=\"[^\"]*\" class=\"android.widget.TextView\""
  tap_ui 'content-desc="Command palette"'
  ui_wait 'text="Command Palette"'
  adb shell input text "$1"
  sleep 1
  ui_wait "$sel"
  tap_ui "$sel"
  # The first tap can land on the keyboard while it animates; the row is still there then.
  [ -z "$(ui_center "$sel")" ] || tap_ui "$sel"
}

# 50-scm.sh leaves the Source Control sidebar open over the title bar.
[ -z "$(ui_center 'content-desc="Close sidebar"')" ] || tap_ui 'content-desc="Close sidebar"'

adb shell "run-as $APP sh -c 'rm -rf $EXT_REL && mkdir -p $EXT_REL'"
for f in package.json extension.js; do
  adb shell "run-as $APP sh -c 'cat > $EXT_REL/$f'" < "$FIXTURE/$f"
done

n=$(log_count 'restricted mode: not activating .*brcode.brcode-noop')
# No "R...r" queries: typed before the field has focus, two R keys are React Native's dev reload.
palette_run estrict 'Workspaces: Restrict This Folder'
log_wait_more 'restricted mode: not activating .*brcode.brcode-noop' "$n"

n=$(log_count '\[eh\] activated brcode.brcode-noop')
palette_run Trust 'Workspaces: Trust This Folder'
log_wait_more '\[eh\] activated brcode.brcode-noop' "$n"
shot eh-trusted
js_log | grep -q 'brcode-noop activated platform=linux os=linux real=android' \
  || die "the host did not see the KTD18 platform preload"
adb shell dumpsys activity services "$APP" | grep -q 'SessionService' || die "SessionService not running with the sidecar"

n=$(log_count 'brcode-noop: hello')
palette_run Noop 'BRcode Noop: Hello'
log_wait_more 'brcode-noop: hello' "$n"
shot eh-command

# Backgrounded for 60 s with no terminal open, the sidecar must still answer.
adb shell input keyevent 3
sleep 60
adb shell am start -n "$APP/.MainActivity" > /dev/null
sleep 3
n=$(log_count 'brcode-noop: hello')
palette_run Noop 'BRcode Noop: Hello'
log_wait_more 'brcode-noop: hello' "$n"

adb shell "[ ! -e '$GRANT_DIR/.brcode/ext' ]" || die ".brcode/ext appeared in the SAF folder"

js_log | grep -o '\[eh\] ready in .*' > "$OUT/eh-times.txt"
log "eh: restricted, trusted, fixture command from the palette twice (60 s background); ready times:"
sed 's/^/[smoke]   /' "$OUT/eh-times.txt"
