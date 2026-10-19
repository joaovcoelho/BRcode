# shellcheck shell=bash
#
# Copyright (c) 2026 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# U7 language features, sourced after 60-eh.sh (reuses GRANT_DIR, tap_ui, ui_center, ui_wait,
# palette_run, js_log, log_count, log_wait_more). Installs brcode-lang-fixture, restarts the
# extension host, opens a fresh notes-*.txt and types "abc." so the '.' trigger asks the fixture's
# plaintext provider (its console line names the text it saw), then reads the fixture's warning
# in Problems and its "hi" in Output.

LANG_FIXTURE="$ROOT/src/host/__tests__/fixtures/brcode-lang-fixture"
LANG_REL="files/extensions/brcode.brcode-lang-fixture-0.0.1"

adb shell "run-as $APP sh -c 'rm -rf $LANG_REL && mkdir -p $LANG_REL'"
for f in package.json extension.js; do
  adb shell "run-as $APP sh -c 'cat > $LANG_REL/$f'" < "$LANG_FIXTURE/$f"
done
n=$(log_count '\[eh\] activated brcode.brcode-lang-fixture')
palette_run estart 'Developer: Restart Extension Host' # no double R (60-eh.sh)
log_wait_more '\[eh\] activated brcode.brcode-lang-fixture' "$n"

# A new name per run: the typed text stays a hot-exit buffer, which must not meet a fresh file.
NOTES="notes-$(basename "$OUT").txt"
printf '' > "$OUT/$NOTES"
adb push "$OUT/$NOTES" "$GRANT_DIR/demo/$NOTES" > /dev/null
[ -z "$(ui_center 'content-desc="Close panel"')" ] || tap_ui 'content-desc="Close panel"'
[ -z "$(ui_center 'content-desc="Close sidebar"')" ] || tap_ui 'content-desc="Close sidebar"'
tap_ui 'content-desc="Files"'
tap_ui 'content-desc="Refresh Explorer"'
tap_ui 'content-desc="Collapse Folders"'
tap_ui 'text="demo"'
tap_ui "text=\"$NOTES\""
sleep 2
n=$(log_count 'brcode-lang: completion .*|abc\.')
adb shell input text 'abc.'
log_wait_more 'brcode-lang: completion .*|abc\.' "$n"
sleep 3 # the suggest widget renders the host round trip (about 0.6 s) late
shot lang-completion
# The widget lives in the WebView, outside the accessibility tree: read it over CDP
# (debug builds expose webview_devtools_remote_<pid>).
cdp_eval() {
  adb forward tcp:9333 "localabstract:webview_devtools_remote_$(adb shell pidof "$APP" | tr -d '\r')" > /dev/null
  node -e '
(async () => {
  const [page] = await (await fetch("http://localhost:9333/json")).json();
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  ws.onopen = () => ws.send(JSON.stringify({id: 1, method: "Runtime.evaluate", params: {returnByValue: true, expression: process.argv[1]}}));
  ws.onmessage = e => { console.log(JSON.parse(e.data).result.result.value); process.exit(0); };
})();' "$1"
  adb forward --remove tcp:9333 > /dev/null
}
ROWS=$(cdp_eval '[...document.querySelectorAll(".suggest-widget .monaco-list-row")].map(r => r.textContent).join("\n")')
printf '%s\n' "$ROWS" | grep -q '|abc\.' || die "the suggest widget did not list the fixture item (rows: $ROWS)"
MARKS='monaco.editor.getModelMarkers({}).map(m => m.startLineNumber + ":" + m.message).join(",")'
[ -z "$(cdp_eval "$MARKS")" ] || die "a.txt markers leaked into $NOTES: $(cdp_eval "$MARKS")"
adb shell input keyevent 111 # Escape closes the suggest widget

# The panel tab row is not in the accessibility tree; the palette opens each tab.
palette_run Problems 'Problems'
ui_wait 'content-desc="warning line 3 unexpected token"'
shot lang-problems
palette_run Output 'Show Output'
ui_wait 'text="hi[^"]*" resource-id="panel-output-text"'
shot lang-output
# The fixture's warning is for <workspace>/a.txt: open it and see it in the editor too.
printf 'one\ntwo\nthree\n' > "$OUT/a.txt"
adb push "$OUT/a.txt" "$GRANT_DIR/a.txt" > /dev/null
[ -z "$(ui_center 'content-desc="Close panel"')" ] || tap_ui 'content-desc="Close panel"'
tap_ui 'content-desc="Files"'
tap_ui 'content-desc="Refresh Explorer"'
tap_ui 'content-desc="Collapse Folders"'
tap_ui 'text="a.txt"'
sleep 2
[ "$(cdp_eval "$MARKS")" = '3:unexpected token' ] || die "a.txt editor markers: $(cdp_eval "$MARKS")"
shot lang-squiggle
adb shell rm -f "$GRANT_DIR/a.txt"
log "lang: completion saw the '.' and listed its item, fixture warning in Problems, 'hi' in Output, its marker only in a.txt"
# Leave filesDir/extensions as 60-eh.sh expects it on the next run.
adb shell "run-as $APP sh -c 'rm -rf $LANG_REL'"
