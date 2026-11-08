#!/bin/bash
# Builds the full flavor's exec layer into android/app/src/full/jniLibs/<abi>/ (nativeLibraryDir,
# where Android permits exec): libbrexec.so, the loader (a PIE executable despite the name), and
# libbrexec-preload.so, the LD_PRELOAD exec hooks. Runs the host check of the rewrite first.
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
c="$repo/android/app/src/full/c"

if command -v cc >/dev/null 2>&1; then
  check="$(mktemp -d)"
  cc -std=c11 -D_DEFAULT_SOURCE -D_GNU_SOURCE -Wall -Wextra -Werror -o "$check/rewrite-test" \
    "$c/brexec_rewrite.c" "$c/brexec_syscalls.c" "$c/brexec_rewrite_test.c"
  "$check/rewrite-test"
  rm -rf "$check"
fi

build() {
  local triple="$1" abi="$2"
  local out="$repo/android/app/src/full/jniLibs/$abi"
  mkdir -p "$out"
  "$tc/clang" --target="$triple$api" -std=c11 -O2 -fPIE -pie \
    -Wall -Wextra -Werror -fno-stack-protector \
    -o "$out/libbrexec.so" "$c/brexec.c" "$c/brexec_syscalls.c" "$c/brexec_trampoline.c"
  "$tc/clang" --target="$triple$api" -std=c11 -O2 -fPIC -shared \
    -Wall -Wextra -Werror -fvisibility=hidden \
    -o "$out/libbrexec-preload.so" "$c/brexec_preload.c" "$c/brexec_rewrite.c" -ldl
  "$tc/llvm-strip" "$out/libbrexec.so" "$out/libbrexec-preload.so"
  echo "$abi: $("$tc/llvm-readelf" -h "$out/libbrexec.so" | awk '/Type:/{print $2}') $(wc -c < "$out/libbrexec.so") bytes," \
    "preload $(wc -c < "$out/libbrexec-preload.so") bytes"
}

build aarch64-linux-android arm64-v8a
build x86_64-linux-android x86_64
echo "libbrexec.so and libbrexec-preload.so built for arm64-v8a and x86_64"
