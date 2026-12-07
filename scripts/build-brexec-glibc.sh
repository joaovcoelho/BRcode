#!/bin/bash
# Builds libbrexec-glibc.so (exec hooks for glibc programs, loaded by ld-linux --preload) into
# android/app/src/full/jniLibs/arm64-v8a/. Cross-compiled with the NDK clang against a sysroot made from
# pinned Debian bookworm .debs (glibc 2.36), so it links only against symbols the runtime libc.so.6 has.
#
# Usage: build-brexec-glibc.sh [cache_dir] [ndk]. cache_dir keeps the downloaded .debs (default: $RUNNER_TEMP or ~/.cache).
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
cache="${1:-${RUNNER_TEMP:-$HOME/.cache}/brexec-glibc}"
ndk="${2:-${ANDROID_NDK_HOME:-}}"
if [ -z "$ndk" ]; then
  sdk="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
  ndk="$(ls -d "$sdk"/ndk/* 2>/dev/null | sort -V | tail -1 || true)"
fi
[ -n "$ndk" ] && [ -d "$ndk" ] || { echo "NDK not found; set ANDROID_NDK_HOME"; exit 1; }

host="$(uname -s | tr '[:upper:]' '[:lower:]')-x86_64"
tc="$ndk/toolchains/llvm/prebuilt/$host/bin"
c="$repo/android/app/src/full/c"
out="$repo/android/app/src/full/jniLibs/arm64-v8a"
base=https://deb.debian.org/debian
snapshot=https://snapshot.debian.org/archive/debian/20261207T000000Z

# name|pool path|sha256 (Debian bookworm Packages index, arm64)
debs=(
  "libc6|pool/main/g/glibc/libc6_2.36-9+deb12u14_arm64.deb|01f4330719fd4f65580e16ea5a0527f372fca750e8f588d26deaf09f2d3b1cf4"
  "libc6-dev|pool/main/g/glibc/libc6-dev_2.36-9+deb12u14_arm64.deb|8bc395bf2ee9939f1a6ae395f974cffdcf541d98f99adfe89ce7e4bef36d159e"
  "linux-libc-dev|pool/main/l/linux/linux-libc-dev_6.1.176-1_arm64.deb|eeca5ec13bed7206f8171fab9a48e84119dcc20cc79557f104628447a524ad10"
)

sha256() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | awk '{print $1}'; }

mkdir -p "$cache" "$out"
sysroot="$(mktemp -d)"
trap 'rm -rf "$sysroot"' EXIT
for entry in "${debs[@]}"; do
  IFS='|' read -r name path want <<<"$entry"
  deb="$cache/$(basename "$path")"
  # deb.debian.org drops a version once a newer point release replaces it; the snapshot keeps it.
  [ -f "$deb" ] && [ "$(sha256 "$deb")" = "$want" ] || curl -fsSL -o "$deb" "$base/$path" || curl -fsSL -o "$deb" "$snapshot/$path"
  got="$(sha256 "$deb")"
  echo "$name $got"
  [ "$got" = "$want" ] || { echo "sha256 mismatch for $name (want $want)"; exit 1; }
  work="$(mktemp -d)"
  (cd "$work" && ar x "$deb" && tar -xf data.tar.* -C "$sysroot")
  rm -rf "$work"
done

"$tc/clang" --target=aarch64-linux-gnu --sysroot="$sysroot" -nostdlib -fuse-ld=lld -std=gnu11 -O2 -fPIC -shared \
  -isystem "$sysroot/usr/include/aarch64-linux-gnu" -isystem "$sysroot/usr/include" \
  -Wall -Wextra -Werror -fvisibility=hidden -fno-stack-protector \
  -Wl,--no-undefined -Wl,-soname,libbrexec-glibc.so \
  -o "$out/libbrexec-glibc.so" "$c/brexec_glibc_preload.c" "$c/brexec_rewrite.c" \
  "$sysroot/lib/aarch64-linux-gnu/libc.so.6"
"$tc/llvm-strip" "$out/libbrexec-glibc.so"
echo "libbrexec-glibc.so built: $(wc -c < "$out/libbrexec-glibc.so") bytes"
