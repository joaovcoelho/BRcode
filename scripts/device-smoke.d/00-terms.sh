# shellcheck shell=bash
#
# Copyright (c) 2025 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# First launch shows the Terms of Use (TermsGate). Accept it so the journeys below reach the
# editor; once accepted, the version is stored and the gate stays away until TERMS.md changes.

terms_dump() { adb shell uiautomator dump /sdcard/brcode-ui.xml > /dev/null; adb shell cat /sdcard/brcode-ui.xml; }
if terms_dump | grep -q 'text="BRcode Terms of Use"'; then
  shot terms
  at=$(terms_dump | python3 -c '
import re, sys
m = re.search(r"content-desc=\"Accept the terms\"[^>]*bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]\"", sys.stdin.read())
print((int(m[1]) + int(m[3])) // 2, (int(m[2]) + int(m[4])) // 2) if m else print("")
')
  [ -n "$at" ] || die "Terms shown but no Accept button"
  # shellcheck disable=SC2086
  adb shell input tap $at
  sleep 3
  terms_dump | grep -q 'text="BRcode Terms of Use"' && die "Accept did not dismiss the terms"
  log "terms: shown on first launch and accepted"
else
  log "terms: already accepted for this version"
fi
