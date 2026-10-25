#!/bin/bash
# Builds the BRcode loader libbrexec.so for the full flavor, one per ABI, into
# android/app/src/full/jniLibs/<abi>/. Named lib*.so so Gradle places it in nativeLibraryDir, where
# Android permits exec. It is a PIE executable (bionic), not a real shared library.
#
# Needs the Android NDK. Set ANDROID_NDK_HOME or pass it as $1; otherwise the newest NDK under
# ANDROID_HOME/ndk is used. API 31 to match the other bundled binaries.
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
ndk="${1:-${ANDROID_NDK_HOME:-}}"
if [ -z "$ndk" ]; then
  sdk="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
  ndk="$(ls -d "$sdk"/ndk/* 2>/dev/null | sort -V | tail -1 || true)"
fi
[ -n "$ndk" ] && [ -d "$ndk" ] || { echo "NDK not found; set ANDROID_NDK_HOME"; exit 1; }

host="$(uname -s | tr '[:upper:]' '[:lower:]')-x86_64"
tc="$ndk/toolchains/llvm/prebuilt/$host/bin"
api=31
src="$repo/android/app/src/full/c/brexec.c"

build() {
  local triple="$1" abi="$2"
  local out="$repo/android/app/src/full/jniLibs/$abi"
  mkdir -p "$out"
  "$tc/clang" --target="$triple$api" -std=c11 -O2 -fPIE -pie \
    -Wall -Wextra -Werror -fno-stack-protector \
    -o "$out/libbrexec.so" "$src"
  "$tc/llvm-strip" "$out/libbrexec.so"
  echo "$abi: $("$tc/llvm-readelf" -h "$out/libbrexec.so" | awk '/Type:/{print $2}') $(wc -c < "$out/libbrexec.so") bytes"
}

build aarch64-linux-android arm64-v8a
build x86_64-linux-android x86_64
echo "libbrexec.so built for arm64-v8a and x86_64"
