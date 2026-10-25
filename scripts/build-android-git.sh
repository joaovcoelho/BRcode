#!/usr/bin/env bash
# Copyright (c) 2025 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# Cross-compiles a local-only git (no curl/openssl/perl/python) for Android
# with the NDK. Output: build/android-git/out/<abi>/libgit.so (+ .sha256).
# git itself is GPLv2; its source is the pinned kernel.org tarball below.
#
# With CURL_PREFIX set (the prefix from scripts/build-android-curl.sh, arm64-v8a
# only) git links static libcurl + OpenSSL for HTTPS remotes and also writes
# out/<abi>/libgit-remote-http.so (the one git-remote-http binary; git runs it under
# the names git-remote-http and git-remote-https). Smart HTTP needs no expat.
#
# Usage: scripts/build-android-git.sh [abi...]   (default: arm64-v8a x86_64)
# Env:   ANDROID_NDK_HOME (default ~/Library/Android/sdk/ndk/27.1.12297006)
#        CURL_PREFIX (optional, absolute path to build/android-curl/prefix-arm64-v8a)
set -euo pipefail

GIT_VERSION=2.56.0
GIT_SHA256=26c56c296b38c0695b26fa95f475f1d01704d2d38e73465ca30b0b2f5dc789d3
GIT_URL="https://mirrors.edge.kernel.org/pub/software/scm/git/git-${GIT_VERSION}.tar.xz"
API=24
if [ -n "${CURL_PREFIX:-}" ]; then
  API=31 # the curl/OpenSSL build's API level
  [ -f "$CURL_PREFIX/lib/libcurl.a" ] || { echo "no libcurl.a in CURL_PREFIX=$CURL_PREFIX" >&2; exit 1; }
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$ROOT/build/android-git"
NDK="${ANDROID_NDK_HOME:-$HOME/Library/Android/sdk/ndk/27.1.12297006}"
case "$(uname -s)" in
  Darwin) HOST_TAG=darwin-x86_64 ;; # x86_64 only; Apple Silicon runs it under Rosetta
  Linux) HOST_TAG=linux-x86_64 ;;
  *) echo "unsupported host $(uname -s)" >&2; exit 1 ;;
esac
TC="$NDK/toolchains/llvm/prebuilt/$HOST_TAG/bin"
[ -x "$TC/clang" ] || { echo "NDK toolchain not found at $TC" >&2; exit 1; }
JOBS="$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)"

sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }

mkdir -p "$WORK/dl"
TARBALL="$WORK/dl/git-${GIT_VERSION}.tar.xz"
if [ ! -f "$TARBALL" ]; then
  curl -fL --retry 3 -o "$TARBALL.part" "$GIT_URL"
  mv "$TARBALL.part" "$TARBALL"
fi
[ "$(sha256 "$TARBALL")" = "$GIT_SHA256" ] || { echo "sha256 mismatch for $TARBALL" >&2; rm -f "$TARBALL"; exit 1; }

build_abi() {
  local abi="$1" triple
  case "$abi" in
    arm64-v8a) triple=aarch64-linux-android ;;
    x86_64) triple=x86_64-linux-android ;;
    *) echo "unknown abi $abi" >&2; exit 1 ;;
  esac
  local src="$WORK/src-$abi" out="$WORK/out/$abi"
  rm -rf "$src" && mkdir -p "$src" "$out"
  tar -xJf "$TARBALL" -C "$src" --strip-components=1
  # Bionic has no thread cancellation, so git's fork-time cancel toggles are no-ops.
  printf '%s\n' '#define PTHREAD_CANCEL_DISABLE 1' '#define pthread_setcancelstate(s, o) 0' \
    > "$src/android-compat.h"

  local targets=(git) http_flags=(NO_CURL=1 NO_OPENSSL=1)
  if [ -n "${CURL_PREFIX:-}" ]; then
    [ "$abi" = arm64-v8a ] || { echo "CURL_PREFIX is arm64-v8a only, got $abi" >&2; exit 1; }
    targets=(git git-remote-http)
    http_flags=(CURLDIR="$CURL_PREFIX" OPENSSLDIR="$CURL_PREFIX"
      CURL_LDFLAGS="-L$CURL_PREFIX/lib -lcurl -lssl -lcrypto -lz")
  fi

  # SHELL_PATH also drives make's own SHELL and the header generators, so the
  # build keeps the host /bin/sh and only the compiled-in default is swapped.
  # Bionic at API 24 lacks getrandom (28), sync_file_range (26), iconv (28),
  # pw_gecos and a separate libpthread; the knobs below route around them.
  make -C "$src" -j"$JOBS" "${targets[@]}" \
    uname_S=Linux uname_O=Android uname_M="${triple%%-*}" uname_R=4.14 uname_V=android \
    CC="$TC/${triple}${API}-clang" AR="$TC/llvm-ar" STRIP="$TC/llvm-strip" \
    CFLAGS="-O2 -fPIE -include $src/android-compat.h -ffile-prefix-map=$src=." \
    LDFLAGS="-pie -Wl,-z,max-page-size=16384 -Wl,--build-id=none" \
    prefix=/usr SHELL_PATH_CQ_SQ='"/system/bin/sh"' \
    "${http_flags[@]}" NO_RUST=1 NO_EXPAT=1 NO_PERL=1 NO_PYTHON=1 NO_TCLTK=1 \
    NO_GETTEXT=1 NO_ICONV=1 NO_GECOS_IN_PWENT=1 \
    CSPRNG_METHOD=arc4random HAVE_SYNC_FILE_RANGE= PTHREAD_LIBS=

  "$TC/llvm-strip" --strip-all -o "$out/libgit.so" "$src/git"
  if [ -n "${CURL_PREFIX:-}" ]; then
    "$TC/llvm-strip" --strip-all -o "$out/libgit-remote-http.so" "$src/git-remote-http"
    (cd "$out" && echo "$(sha256 libgit-remote-http.so)  libgit-remote-http.so" > libgit-remote-http.so.sha256)
  fi
  (cd "$out" && echo "$(sha256 libgit.so)  libgit.so" > libgit.so.sha256)
  echo "$abi: $(cat "$out/libgit.so.sha256")"
}

[ $# -gt 0 ] || set -- arm64-v8a x86_64
for abi in "$@"; do build_abi "$abi"; done
