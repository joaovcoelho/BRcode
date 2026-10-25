#!/usr/bin/env bash
# Copyright (c) 2025 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# Cross-compiles Node.js for Android from the official nodejs.org source with
# Node's own android-configure. Output: build/android-node/out/<abi>/libnode.so (+ .sha256).
# Node is MIT; its source is the pinned nodejs.org tarball below. Node calls Android
# "not a supported platform" (BUILDING.md), so the device smoke is the real test.
#
# Usage: scripts/build-android-node.sh [abi...]   (default: arm64-v8a)
# Env:   ANDROID_NDK_HOME (default ~/Library/Android/sdk/ndk/27.1.12297006), JOBS
#        NODE_GNUPGHOME   a keyring from github.com/nodejs/release-keys; when set, the
#                         signed SHASUMS256.txt must verify and list the pinned sha256.
set -euo pipefail

NODE_VERSION=24.21.0
NODE_SHA256=a6f54defb6fd7c84f41dba13d61e78e9b4e0961712cf61f29715c05f5ced94fc
NODE_DIST="https://nodejs.org/dist/v${NODE_VERSION}"
API=31 # minSdk

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$ROOT/build/android-node"
NDK="${ANDROID_NDK_HOME:-$HOME/Library/Android/sdk/ndk/27.1.12297006}"
case "$(uname -s)" in
  Darwin) HOST_TAG=darwin-x86_64 ;;
  Linux) HOST_TAG=linux-x86_64 ;;
  *) echo "unsupported host $(uname -s)" >&2; exit 1 ;;
esac
TC="$NDK/toolchains/llvm/prebuilt/$HOST_TAG/bin"
[ -x "$TC/clang" ] || { echo "NDK toolchain not found at $TC" >&2; exit 1; }
JOBS="${JOBS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)}" # ~1 GB RAM per job

sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }

mkdir -p "$WORK/dl"
TARBALL="$WORK/dl/node-v${NODE_VERSION}.tar.xz"
if [ ! -f "$TARBALL" ]; then
  curl -fL --retry 3 -o "$TARBALL.part" "$NODE_DIST/node-v${NODE_VERSION}.tar.xz"
  mv "$TARBALL.part" "$TARBALL"
fi
[ "$(sha256 "$TARBALL")" = "$NODE_SHA256" ] || { echo "sha256 mismatch for $TARBALL" >&2; rm -f "$TARBALL"; exit 1; }
if [ -n "${NODE_GNUPGHOME:-}" ]; then
  curl -fsSL -o "$WORK/dl/SHASUMS256.txt" "$NODE_DIST/SHASUMS256.txt"
  curl -fsSL -o "$WORK/dl/SHASUMS256.txt.sig" "$NODE_DIST/SHASUMS256.txt.sig"
  GNUPGHOME="$NODE_GNUPGHOME" gpg --verify "$WORK/dl/SHASUMS256.txt.sig" "$WORK/dl/SHASUMS256.txt"
  grep -q "^${NODE_SHA256}  node-v${NODE_VERSION}.tar.xz\$" "$WORK/dl/SHASUMS256.txt" \
    || { echo "pinned sha256 is not in the signed SHASUMS256.txt" >&2; exit 1; }
fi

# libc++ linked statically: a NEEDED libc++_shared.so would bind to React Native's copy
# (fetch-android-node.js rejects it). 16 KB pages: Android 15+ 16 KB devices need it.
export LDFLAGS="-static-libstdc++ -Wl,-z,max-page-size=16384"
# android-configure sets only CC/CXX (the NDK), and gyp falls back to them for the
# host tools (torque, mksnapshot, icutools), which must run on the build machine.
export CC_host=cc CXX_host=c++ LINK_host=c++ AR_host=ar

build_abi() {
  local abi="$1" arch
  case "$abi" in
    arm64-v8a) arch=arm64 ;;
    x86_64) arch=x86_64 ;;
    *) echo "unknown abi $abi" >&2; exit 1 ;;
  esac
  local src="$WORK/src-$abi" out="$WORK/out/$abi"
  mkdir -p "$out"
  # REUSE=1 keeps an earlier tree and its objects (iteration only; releases build clean).
  if [ "${REUSE:-}" != 1 ] || [ ! -f "$src/configure" ]; then
    rm -rf "$src" && mkdir -p "$src"
    tar -xJf "$TARBALL" -C "$src" --strip-components=1
  fi
  (cd "$src" && configure_node "$arch" && build_node)
  "$TC/llvm-strip" --strip-all -o "$out/libnode.so" "$src/out/Release/node"
  (cd "$out" && echo "$(sha256 libnode.so)  libnode.so" > libnode.so.sha256)
  echo "$abi: $(cat "$out/libnode.so.sha256")"
}

configure_node() {
  # Node's android-patches/trap-handler.h.patch forces V8's trap handler off; its context no
  # longer matches v24, so the same change is made by pattern. Without it the host mksnapshot
  # (arm64 simulator on x64) enables the simulator trap handler and fails to link
  # (v8_internal_simulator_ProbeMemory).
  local hdr=./deps/v8/src/trap-handler/trap-handler.h
  sed -i.orig -e 's/^#define V8_TRAP_HANDLER_SUPPORTED true$/#define V8_TRAP_HANDLER_SUPPORTED false/' \
    -e '/^#define V8_TRAP_HANDLER_VIA_SIMULATOR$/d' "$hdr"
  ! grep -q -E "^#define V8_TRAP_HANDLER_(SUPPORTED true|VIA_SIMULATOR)$" "$hdr" \
    || { echo "trap-handler.h still enables the trap handler" >&2; exit 1; }
  # Chromium zlib's Android path calls android_getCpuFeatures() from the NDK's deprecated
  # cpufeatures library, which zlib.gyp never links (openssl-cli and node fail to link).
  # Its Linux path reads the same CRC32/PMULL bits with getauxval(AT_HWCAP), which bionic has.
  sed -i.orig "s/'ARMV8_OS_ANDROID'/'ARMV8_OS_LINUX'/" deps/zlib/zlib.gyp
  ! grep -q "ARMV8_OS_ANDROID" deps/zlib/zlib.gyp || { echo "zlib.gyp still selects ARMV8_OS_ANDROID" >&2; exit 1; }
  ./android-configure "$NDK" "$API" "$1"
}

# Only the node target (the default "all" also builds tests and tools we never ship).
build_node() {
  make -C out BUILDTYPE=Release -j"$JOBS" node
}

[ $# -gt 0 ] || set -- arm64-v8a # x86_64 still builds when named
for abi in "$@"; do build_abi "$abi"; done
