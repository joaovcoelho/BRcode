#!/usr/bin/env bash
# Copyright (c) 2025 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# Cross-compiles static OpenSSL 3.5 LTS (Apache-2.0) and static libcurl (curl license)
# for Android (arm64-v8a only) with the NDK, so git can use HTTPS remotes
# (scripts/build-android-git.sh with CURL_PREFIX), and the curl command. Output: build/android-curl/
# prefix-arm64-v8a/{include,lib} and out/arm64-v8a/libcurl_exec.so. Sources are the unmodified
# upstream tarballs; each is checked against a pinned sha256 and a pinned release-signing fingerprint (gpgv).
# zlib comes from the NDK sysroot (-lz); nothing else is linked.
#
# Runs inside Linux (the NDK toolchain used here is linux-x86_64); on macOS use
# scripts/build-android-curl-linux.sh.
# Usage: scripts/build-android-curl.sh
# Env:   ANDROID_NDK_HOME (required), JOBS (default 4)
set -euo pipefail

CURL_VERSION=8.23.0
CURL_SHA256=8dadd7d2536a314f982ad05a651b713f426bf7d02cc2c76cffb9796f2218e6c5
# Daniel Stenberg's signing key, from https://daniel.haxx.se/mykey.asc; the same
# fingerprint is printed on https://curl.se/docs/verify.html.
CURL_SIGNER_FPR=27EDEAF22F3ABCEB50DB9A125CC908FDB71E12C2
CURL_URL=https://curl.se/download/curl-${CURL_VERSION}.tar.xz
CURL_KEY_URL=https://daniel.haxx.se/mykey.asc

API=31 # same as the bash build; git links against this prefix
ABI=arm64-v8a

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$ROOT/build/android-curl"
: "${ANDROID_NDK_HOME:?set ANDROID_NDK_HOME to the NDK root}"
TC="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/linux-x86_64/bin"
[ -x "$TC/clang" ] || { echo "NDK toolchain not found at $TC" >&2; exit 1; }
JOBS="${JOBS:-4}"

DL="$WORK/dl"
mkdir -p "$DL"

. "$ROOT/scripts/lib-android-openssl.sh"

fetch_openssl

CURL_TAR="$DL/curl-${CURL_VERSION}.tar.xz"
fetch "$CURL_URL" "$CURL_TAR"
fetch "$CURL_URL.asc" "$CURL_TAR.asc"
check "$CURL_TAR" "$CURL_SHA256"
verify "$CURL_TAR" "$CURL_SIGNER_FPR" "$CURL_KEY_URL" curl

PREFIX="$WORK/prefix-$ABI"
rm -rf "$WORK/src-openssl" "$WORK/src-curl" "$PREFIX"
mkdir -p "$WORK/src-openssl" "$WORK/src-curl" "$PREFIX"
tar -xJf "$CURL_TAR" -C "$WORK/src-curl" --strip-components=1

build_openssl "$WORK/src-openssl" "$PREFIX"

(cd "$WORK/src-curl" && ./configure --host=aarch64-linux-android \
  --with-openssl="$PREFIX" --disable-shared --enable-static \
  --without-libpsl --without-zstd --without-brotli --without-nghttp2 --without-libidn2 \
  --disable-ldap --disable-ldaps --disable-rtsp --disable-dict --disable-telnet \
  --disable-tftp --disable-pop3 --disable-imap --disable-smtp --disable-gopher \
  --disable-mqtt --disable-docs \
  --with-ca-path=/system/etc/security/cacerts --prefix="$PREFIX" \
  CC="$TC/aarch64-linux-android${API}-clang" AR="$TC/llvm-ar" RANLIB="$TC/llvm-ranlib" \
  CFLAGS="-O2 -fPIE" LDFLAGS="-Wl,-z,max-page-size=16384")
make -C "$WORK/src-curl" -j"$JOBS"
make -C "$WORK/src-curl" install

echo "installed in $PREFIX/lib:"
ls -l "$PREFIX/lib"/*.a

# The curl command, as a jniLib so Android lets it exec (W^X); "_exec" keeps it from shadowing a
# real libcurl.so on LD_LIBRARY_PATH.
mkdir -p "$WORK/out/arm64-v8a"
"$TC/llvm-strip" -o "$WORK/out/arm64-v8a/libcurl_exec.so" "$PREFIX/bin/curl"
ls -l "$WORK/out/arm64-v8a/libcurl_exec.so"
