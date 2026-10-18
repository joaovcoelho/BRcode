# shellcheck shell=bash
#
# Copyright (c) 2025 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# Device check: opened from the palette it must list what this device still needs, then close.
# Runs first so later steps start from a closed card. The AVD has battery optimization on,
# so "Battery restrictions are on" must be listed; a Pixel image has no Autostart item.

dc_dump() { adb shell uiautomator dump /sdcard/brcode-ui.xml > /dev/null; adb shell cat /sdcard/brcode-ui.xml; }
dc_tap() {
  local at
  at=$(dc_dump | python3 -c '
import re, sys
m = re.search(sys.argv[1] + r"[^>]*bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]\"", sys.stdin.read())
print((int(m[1]) + int(m[3])) // 2, (int(m[2]) + int(m[4])) // 2) if m else print("")
' "$1")
  [ -n "$at" ] || die "no UI node: $1"
  # shellcheck disable=SC2086
  adb shell input tap $at
  sleep 2
}
# The card may already be open from launch (blocking issues on a fresh AVD).
if ! dc_dump | grep -q 'text="Device Check"'; then
  dc_tap 'content-desc="Command palette"'
  adb shell input text 'Device%sCheck'
  sleep 1
  # The result row, not the query field (which also reads "Device Check"). The first tap can
  # land on the dismissing keyboard, so tap again if the card is not up yet.
  row='text="Device Check" resource-id="[^"]*" class="android.widget.TextView"'
  dc_tap "$row"
  dc_dump | grep -q 'Close Device Check' || dc_tap "$row"
fi
dc_dump > "$OUT/device-check.xml"
grep -q 'text="Device Check"' "$OUT/device-check.xml" || die "Device Check did not open"
# The AVD keeps battery optimization on, so this blocking row must be there; the child-process
# note is always listed on API 31+ and would pass even with the checks broken.
grep -q 'Battery restrictions are on' "$OUT/device-check.xml" \
  || die "Device Check did not report the battery restriction"
shot device-check
dc_tap 'content-desc="Close Device Check"'
dc_dump | grep -q 'text="Device Check"' && die "Device Check did not close"
log "device check: listed this device's needs and closed"
