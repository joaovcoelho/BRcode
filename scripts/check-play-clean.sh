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

# Play must never install APKs: the manifest is binary in the APK, so aapt2 reads the permissions.
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
aapt2=$(ls "$sdk"/build-tools/*/aapt2 2>/dev/null | sort -V | tail -1)
[ -n "$aapt2" ] || { echo "aapt2 not found under $sdk/build-tools"; exit 1; }
if "$aapt2" dump permissions "$apk" | grep -q REQUEST_INSTALL_PACKAGES; then
  echo "play APK requests REQUEST_INSTALL_PACKAGES"
  fail=1
fi

# FlavorSupport in play is the stub (HAS_LOADER=false); loader and installer class names must be absent from the dex.
dex=$(mktemp -d)
trap 'rm -rf "$dex"' EXIT
unzip -o -q "$apk" 'classes*.dex' -d "$dex" || true
if grep -aqE 'libbrexec|brexecMain|BrexecLoader|UpdateInstaller|UpdateInstallReceiver' "$dex"/*.dex 2>/dev/null; then
  echo "play APK dex references the loader or the update installer"
  fail=1
fi

if [ "$fail" -ne 0 ]; then
  exit 1
fi
echo "play APK is clean: no loader artifacts"
