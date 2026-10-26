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

OPENSSL_VERSION=3.5.9
OPENSSL_SHA256=603f5602e2eef00d77fbd429d34dcd5822bb301757a1bc9cdb24c670f1eb859a
# Primary key of the OpenSSL release-signing certificate (signatures come from its
# subkey C46ED3F2CBEFDA1FDAADA44264ED7B1DCCE71CB2). Listed in
# https://openssl-library.org/source/ and doc/fingerprints.txt in openssl/openssl.
OPENSSL_SIGNER_FPR=B146647E45A7B33947AB226B2A2C87D161692D40
OPENSSL_URL=https://github.com/openssl/openssl/releases/download/openssl-${OPENSSL_VERSION}/openssl-${OPENSSL_VERSION}.tar.gz
OPENSSL_KEY_URL=https://openssl-library.org/source/pubkeys.asc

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

sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }

DL="$WORK/dl"
mkdir -p "$DL"

fetch() { # fetch <url> <dest>: skip when present
  [ -f "$2" ] && return 0
  curl -fL --retry 3 -o "$2.part" "$1"
  mv "$2.part" "$2"
}

check() { # check <file> <sha256>: fail and delete on mismatch
  [ "$(sha256 "$1")" = "$2" ] || { echo "sha256 mismatch for $1" >&2; rm -f "$1"; exit 1; }
}

GNUPGHOME="$(mktemp -d)"
export GNUPGHOME
trap 'rm -rf "$GNUPGHOME"' EXIT

verify() { # verify <file> <fpr> <key-url> <name>: gpgv with a keyring holding only <fpr>
  local file="$1" fpr="$2" name="$4" kbx="$DL/$4-signer.kbx"
  fetch "$3" "$DL/$name-keys.asc"
  rm -f "$kbx" "$kbx~" "$DL/$name-all.kbx" "$DL/$name-all.kbx~" "$DL/$name-signer.asc"
  gpg --batch --no-default-keyring --keyring "$DL/$name-all.kbx" --import "$DL/$name-keys.asc" 2>/dev/null
  gpg --batch --no-default-keyring --keyring "$DL/$name-all.kbx" --export "$fpr" > "$DL/$name-signer.asc"
  [ -s "$DL/$name-signer.asc" ] || { echo "signer key $fpr not in $3" >&2; exit 1; }
  gpg --batch --no-default-keyring --keyring "$kbx" --import "$DL/$name-signer.asc" 2>/dev/null
  # needs a VALIDSIG from the pinned key (primary fpr is the last field)
  gpgv --keyring "$kbx" --status-fd 1 "$file.asc" "$file" 2>/dev/null \
    | grep -qE "^\[GNUPG:\] VALIDSIG ($fpr |.* $fpr\$)" \
    || { echo "bad or missing signature for $file" >&2; exit 1; }
}

OPENSSL_TAR="$DL/openssl-${OPENSSL_VERSION}.tar.gz"
fetch "$OPENSSL_URL" "$OPENSSL_TAR"
fetch "$OPENSSL_URL.asc" "$OPENSSL_TAR.asc"
check "$OPENSSL_TAR" "$OPENSSL_SHA256"
verify "$OPENSSL_TAR" "$OPENSSL_SIGNER_FPR" "$OPENSSL_KEY_URL" openssl

CURL_TAR="$DL/curl-${CURL_VERSION}.tar.xz"
fetch "$CURL_URL" "$CURL_TAR"
fetch "$CURL_URL.asc" "$CURL_TAR.asc"
check "$CURL_TAR" "$CURL_SHA256"
verify "$CURL_TAR" "$CURL_SIGNER_FPR" "$CURL_KEY_URL" curl

PREFIX="$WORK/prefix-$ABI"
rm -rf "$WORK/src-openssl" "$WORK/src-curl" "$PREFIX"
mkdir -p "$WORK/src-openssl" "$WORK/src-curl" "$PREFIX"
tar -xzf "$OPENSSL_TAR" -C "$WORK/src-openssl" --strip-components=1
tar -xJf "$CURL_TAR" -C "$WORK/src-curl" --strip-components=1

# OpenSSL: its Android target finds clang through PATH and ANDROID_NDK_ROOT.
(
  export ANDROID_NDK_ROOT="$ANDROID_NDK_HOME" PATH="$TC:$PATH"
  cd "$WORK/src-openssl"
  ./Configure android-arm64 -D__ANDROID_API__=$API no-shared no-tests no-docs \
    --prefix="$PREFIX" --libdir=lib
  make -j"$JOBS"
  make install_sw
)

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
