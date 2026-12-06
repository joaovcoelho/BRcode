# shellcheck shell=bash
#
# Copyright (c) 2026 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# U8 extensions lifecycle, sourced after 70-lang.sh (reuses GRANT_DIR, tap_ui, ui_center, ui_wait,
# js_log, log_count, log_wait_more, cdp_eval). Both VSIX files are pushed to Downloads and installed
# from the Extensions view through the system document picker, with no extension host restart:
#   brcode.brcode-snippets (our fixture, zipped here; no verified vendor ships Python snippets):
#     its "ifmain" completes in a .py file and is gone once the extension is disabled;
#   esbenp.prettier-vscode 12.4.0 (Open VSX, verified publisher, sha256 checked against the one
#     Open VSX publishes and pinned here; has a `main`, so the install warning shows first):
#     activates after the delta (onStartupFinished already fired).

VSIX_CACHE="$ROOT/build/vsix"
mkdir -p "$VSIX_CACHE"
push_vsix() {
  adb push "$VSIX_CACHE/$1" "/sdcard/Download/$1" > /dev/null
  adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d "file:///sdcard/Download/$1" > /dev/null
}
SNIP=brcode.brcode-snippets-0.0.1.vsix
CODE=esbenp.prettier-vscode-12.4.0.vsix
CODE_SHA=fb730ea4306d09cdc0a3aaa9e9baae28058cc97a4fbfce8b056b377a0639a9fe
rm -rf "$OUT/snip-vsix" && mkdir -p "$OUT/snip-vsix/extension" && rm -f "$VSIX_CACHE/$SNIP"
cp -R "$ROOT/src/host/__tests__/fixtures/brcode-snippets-fixture/." "$OUT/snip-vsix/extension/"
(cd "$OUT/snip-vsix" && zip -qr "$VSIX_CACHE/$SNIP" extension)
if [ ! -f "$VSIX_CACHE/$CODE" ]; then
  curl -sfL -o "$VSIX_CACHE/$CODE" "https://open-vsx.org/api/esbenp/prettier-vscode/12.4.0/file/$CODE" || die "download $CODE"
fi
echo "$CODE_SHA  $VSIX_CACHE/$CODE" | shasum -a 256 -c - > /dev/null || { rm -f "$VSIX_CACHE/$CODE"; die "sha256 mismatch for $CODE"; }
push_vsix "$SNIP"
push_vsix "$CODE"
adb shell "run-as $APP sh -c 'rm -rf files/extensions/brcode.brcode-snippets-* files/extensions/esbenp.prettier-vscode-*'"

pick_vsix() {
  tap_ui 'resource-id="install-vsix"'
  ui_wait 'package="com.google.android.documentsui"'
  [ -n "$(ui_center "text=\"$1\"")" ] || {
    tap_ui 'content-desc="Show roots"'
    tap_ui 'text="Downloads"'
  }
  ui_wait "text=\"$1\""
  tap_ui "text=\"$1\""
}

[ -z "$(ui_center 'content-desc="Close panel"')" ] || tap_ui 'content-desc="Close panel"'
[ -z "$(ui_center 'content-desc="Close sidebar"')" ] || tap_ui 'content-desc="Close sidebar"'
tap_ui 'content-desc="Extensions"'
pick_vsix "$SNIP"
ui_wait 'content-desc="Installed BRcode Snippets 0.0.1"'
shot ext-snippets-installed

n=$(log_count '\[eh\] activated esbenp.prettier-vscode')
pick_vsix "$CODE"
ui_wait 'text="Install Prettier - Code formatter\?"'
shot ext-code-warning
tap_ui 'text="(?:Install|INSTALL)"'
ui_wait 'content-desc="Installed Prettier - Code formatter 12.4.0"'
shot ext-installed
js_log | grep -q '\[eh\] delta: +esbenp.prettier-vscode' || die "prettier was not added through \$deltaExtensions"
log_wait_more '\[eh\] activated esbenp.prettier-vscode' "$n"

PY="ext-$(basename "$OUT").py"
printf '' > "$OUT/$PY"
adb push "$OUT/$PY" "$GRANT_DIR/demo/$PY" > /dev/null
[ -z "$(ui_center 'content-desc="Close sidebar"')" ] || tap_ui 'content-desc="Close sidebar"'
tap_ui 'content-desc="Files"'
tap_ui 'content-desc="Refresh Explorer"'
tap_ui 'content-desc="Collapse Folders"'
tap_ui 'text="demo"'
tap_ui "text=\"$PY\""
sleep 2
ROWS_JS='[...document.querySelectorAll(".suggest-widget .monaco-list-row")].map(r => r.textContent).join("\n")'
suggest() { # text: set the buffer, put the cursor at its end and ask for completions
  cdp_eval "(() => { const e = monaco.editor.getEditors()[0]; e.getModel().setValue(\"$1\"); e.setPosition({lineNumber: 1, column: $((${#1} + 1))}); e.focus(); e.trigger(\"smoke\", \"editor.action.triggerSuggest\", {}); return \"ok\"; })()" > /dev/null
  sleep 4
}
suggest ifm
shot ext-snippet-completion
ROWS=$(cdp_eval "$ROWS_JS")
printf '%s\n' "$ROWS" | grep -q 'ifmain' || die "the fixture snippet did not complete (rows: $ROWS)"
adb shell input keyevent 111

# Disable the snippets extension (never activated: no restart) and its snippets are gone.
n=$(log_count '\[eh\] ready in')
tap_ui 'content-desc="Extensions"'
tap_ui 'content-desc="More actions for BRcode Snippets"'
tap_ui 'content-desc="Disable brcode.brcode-snippets"'
ui_wait 'content-desc="Disabled BRcode Snippets"'
[ "$(log_count '\[eh\] ready in')" = "$n" ] || die "disabling a never-activated extension restarted the host"
[ -z "$(ui_center 'content-desc="Close sidebar"')" ] || tap_ui 'content-desc="Close sidebar"'
suggest ifm
ROWS=$(cdp_eval "$ROWS_JS")
printf '%s\n' "$ROWS" | grep -q 'ifmain' && die "disabled snippets still complete (rows: $ROWS)"
adb shell input keyevent 111
tap_ui 'content-desc="Extensions"'
tap_ui 'content-desc="More actions for BRcode Snippets"'
tap_ui 'content-desc="Uninstall brcode.brcode-snippets"'
ui_wait 'content-desc="Uninstalled BRcode Snippets"'
# prettier activated: uninstall restarts the host (KTD27).
tap_ui 'content-desc="More actions for Prettier - Code formatter"'
tap_ui 'content-desc="Uninstall esbenp.prettier-vscode"'
ui_wait 'content-desc="Uninstalled Prettier - Code formatter"'
log_wait_more '\[eh\] ready in' "$n"
shot ext-uninstalled
adb shell "run-as $APP sh -c 'ls files/extensions'" | grep -qi 'brcode-snippets\|prettier' && die "uninstall left a dir"
adb shell rm -f "$GRANT_DIR/demo/$PY" "/sdcard/Download/$SNIP" "/sdcard/Download/$CODE"
log "ext: fixture snippets and Prettier installed from Downloads with no restart, snippet completion, prettier activated, disable without restart, uninstall"
