#!/bin/bash
# Fails if a play-flavor APK carries any full-only loader artifact. The play build must never contain
# the native loader lib or its musl loader, or the FlavorSupport code that runs downloaded programs.
# Usage: scripts/check-play-clean.sh <path-to-play-apk>
set -euo pipefail
apk="${1:?usage: check-play-clean.sh <play-apk>}"
list=$(unzip -l "$apk")

fail=0
for lib in libbrexec.so ld-musl-aarch64.so.1 ld-musl-x86_64.so.1 libld-musl.so libpython3.13_musl.so python-musl/ alpine-boot/; do
  if echo "$list" | grep -q "$lib"; then
    echo "play APK must not contain $lib"
    fail=1
  fi
done

# Play must never install APKs: the manifest is binary in the APK, so check the dex for the installer too.
# FlavorSupport in play is the stub (HAS_LOADER=false); brexec/loader class names must be absent from the dex.
dex=$(mktemp -d)
trap 'rm -rf "$dex"' EXIT
unzip -o -q "$apk" 'classes*.dex' -d "$dex" || true
if grep -aqE 'libbrexec|brexecMain|BrexecLoader|UpdateInstaller|PackageInstaller|REQUEST_INSTALL_PACKAGES' "$dex"/*.dex 2>/dev/null; then
  echo "play APK dex references the loader"
  fail=1
fi

if [ "$fail" -ne 0 ]; then
  exit 1
fi
echo "play APK is clean: no loader artifacts"
