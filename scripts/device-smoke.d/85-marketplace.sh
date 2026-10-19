# shellcheck shell=bash
#
# Copyright (c) 2025 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# U8b marketplace, sourced after 80-ext.sh (reuses tap_ui, ui_center, ui_wait, js_log, log_count,
# log_wait_more). Every registry request logs "[mkt] GET <url>" (src/host/marketplace.ts).
#   1. Consent reset, relaunch: the Marketplace tab asks; "Stay offline" leaves Installed only,
#      and reopening the view makes no request. "Allow online search" brings the tab back and the
#      palette's "Marketplace: Stay Offline" removes it again, both with no relaunch.
#   2. Consent reset, relaunch: Allow, search "prettier", open esbenp.prettier-vscode (README,
#      Verified publisher), install it (sha256 checked by the host, code warning accepted), see it
#      in Installed, reopen the view (update check, no Update for the same version), uninstall.
# Only esbenp.prettier-vscode is installed; other search results are never opened or installed.

SETTINGS=files/user/user-settings.json
MKT_ID=esbenp.prettier-vscode
mkt_gets() { log_count '\[mkt\] GET'; }
# Remove brcode.network.marketplace from user settings while the app is stopped (the config
# cache is read at boot), then launch and wait for React to mount again.
reset_consent_relaunch() {
  adb shell am force-stop "$APP"
  adb exec-out run-as "$APP" cat "$SETTINGS" 2> /dev/null > "$OUT/user-settings.json" || true
  python3 -c '
import json, sys
p = sys.argv[1]
try:
    s = json.load(open(p))
except Exception:
    s = {}
s.get("brcode", {}).get("network", {}).pop("marketplace", None)
json.dump(s, open(p, "w"))
' "$OUT/user-settings.json"
  adb shell "run-as $APP sh -c 'mkdir -p files/user && cat > $SETTINGS'" < "$OUT/user-settings.json"
  local n
  n=$(log_count 'Running "BRcode"')
  adb shell am start -n "$APP/.MainActivity" > /dev/null
  log_wait_more 'Running "BRcode"' "$n"
  sleep 8
  [ -z "$(ui_center 'content-desc="Close Device Check"')" ] || tap_ui 'content-desc="Close Device Check"'
}
open_extensions() { # (re)mounts the view: another activity first, then Extensions
  [ -z "$(ui_center 'content-desc="Close panel"')" ] || tap_ui 'content-desc="Close panel"'
  tap_ui 'content-desc="Files"'
  tap_ui 'content-desc="Extensions"'
  ui_wait 'content-desc="Installed tab"'
}

adb shell "run-as $APP sh -c 'rm -rf files/extensions/$MKT_ID-* files/extensions/.download-*'"

# 1. Declined: no request.
reset_consent_relaunch
n0=$(mkt_gets)
open_extensions
tap_ui 'content-desc="Marketplace tab"'
ui_wait 'resource-id="marketplace-consent"'
shot u8b-consent
tap_ui 'content-desc="Stay offline"'
[ -z "$(ui_center 'content-desc="Marketplace tab"')" ] || die "declined consent still shows the Marketplace tab"
open_extensions
sleep 3
shot u8b-declined
[ "$(mkt_gets)" = "$n0" ] || die "declined consent made a registry request: $(js_log | grep '\[mkt\] GET' | tail -3)"
tap_ui 'content-desc="Allow online search"'
ui_wait 'resource-id="marketplace-search"'
shot u8b-allow-again
[ -z "$(ui_center 'content-desc="Close sidebar"')" ] || tap_ui 'content-desc="Close sidebar"'
palette_run Marketplace 'Marketplace: Stay Offline'
sleep 1
open_extensions
[ -z "$(ui_center 'content-desc="Marketplace tab"')" ] || die "Marketplace: Stay Offline did not remove the Marketplace tab"
ui_wait 'content-desc="Allow online search"'

# 2. Allowed: search, detail, install, reopen, uninstall.
reset_consent_relaunch
open_extensions
tap_ui 'content-desc="Marketplace tab"'
ui_wait 'resource-id="marketplace-consent"'
tap_ui 'content-desc="Allow marketplace network access"'
ui_wait 'resource-id="marketplace-search"'
tap_ui 'resource-id="marketplace-search"' # focus first: no double-R reload with the keyboard up
adb shell input text prettier
adb shell input keyevent 66
ui_wait "content-desc=\"Open $MKT_ID\""
js_log | grep -q '\[mkt\] GET https://open-vsx.org/api/-/search?query=prettier' || die "search did not hit open-vsx.org"
adb shell input keyevent 111 # hide the keyboard
shot u8b-search
tap_ui "content-desc=\"Open $MKT_ID\""
ui_wait 'text="Prettier Formatter for Visual Studio Code"'
ui_wait 'resource-id="verified-badge"'
[ -z "$(ui_center 'resource-id="unverified-warning"')" ] || die "a verified publisher shows the unverified line"
shot u8b-detail
n=$(log_count '\[eh\] ready in')
na=$(log_count "\[eh\] activated $MKT_ID")
tap_ui "content-desc=\"Install $MKT_ID\""
ui_wait 'text="Install Prettier - Code formatter\?"'
shot u8b-code-warning
tap_ui 'resource-id="android:id/button1"' # the alert's Install
ui_wait 'content-desc="Installed Prettier - Code formatter 12.4.0"'
js_log | grep -q "\[mkt\] GET https://open-vsx.org/api/esbenp/prettier-vscode/12.4.0/file/$MKT_ID-12.4.0.sha256" \
  || die "install did not fetch the published sha256"
tap_ui 'content-desc="Installed tab"'
ui_wait "resource-id=\"extension-$MKT_ID\""
shot u8b-installed
log_wait_more "\[eh\] activated $MKT_ID" "$na" # so uninstall below restarts the host (KTD27)
adb shell "run-as $APP sh -c 'ls -a files/extensions'" | grep -q '\.download-' && die "the download was left behind"

META='\[mkt\] GET https://open-vsx.org/api/esbenp/prettier-vscode[[:space:]]*$'
n1=$(log_count "$META")
open_extensions
log_wait_more "$META" "$n1"
sleep 3
[ -z "$(ui_center "content-desc=\"Update $MKT_ID to")" ] || die "the same version offered an update"
shot u8b-reopened

tap_ui "content-desc=\"Uninstall $MKT_ID\""
ui_wait 'content-desc="Uninstalled Prettier - Code formatter"'
log_wait_more '\[eh\] ready in' "$n"
shot u8b-uninstalled
adb shell "run-as $APP sh -c 'ls files/extensions'" | grep -qi prettier && die "uninstall left a dir"
log "marketplace: declined consent made no request; prettier searched, README + verified badge, sha256-checked install, no update for the same version, uninstalled"
