#!/usr/bin/env bash
# Copyright (c) 2026 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# Cross-compiles the OpenSSH portable client (BSD-style licences, no GPL) for Android
# (arm64-v8a only) with the NDK: ssh, ssh-keygen, ssh-agent, ssh-add, scp and sftp; no sshd.
# Output: build/android-openssh/out/arm64-v8a/lib*_exec.so (+ .sha256).
# The source is the upstream portable release tarball plus scripts/openssh-android.patch
# (BRcode's own); libcrypto is the static OpenSSL of the curl build (lib-android-openssl.sh);
# zlib is Android's libz.so.
#
# Runs on macOS or Linux (perl, make, patch, curl, node or gpg).
# Usage: scripts/build-android-openssh.sh
# Env:   ANDROID_NDK_HOME (default ~/Library/Android/sdk/ndk/27.1.12297006), JOBS
set -euo pipefail

OPENSSH_VERSION=10.7p2
OPENSSH_SHA256=16f91007ae0b9730bafaa2d5f2ecf085e03e815d2c4283c325b4bfbb20d12460
# Damien Miller's release key; the fingerprint is printed on https://www.openssh.com/portable.html.
OPENSSH_SIGNER_FPR=7168B983815A5EEF59A4ADFD2A3F414E736060BA
OPENSSH_URL=https://cdn.openbsd.org/pub/OpenBSD/OpenSSH/portable/openssh-${OPENSSH_VERSION}.tar.gz
OPENSSH_KEY_URL=https://cdn.openbsd.org/pub/OpenBSD/OpenSSH/RELEASE_KEY.asc
# Fixed, only so that no build time is embedded.
export SOURCE_DATE_EPOCH=1700000000

API=31 # as the curl build: the OpenSSL pins and API level are shared
ABI=arm64-v8a
# name of the program -> jniLib; "_exec" keeps lib*.so from shadowing a real library.
PROGRAMS="ssh:ssh ssh-keygen:ssh_keygen ssh-agent:ssh_agent ssh-add:ssh_add scp:scp sftp:sftp"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$ROOT/build/android-openssh"
export ANDROID_NDK_HOME="${ANDROID_NDK_HOME:-$HOME/Library/Android/sdk/ndk/27.1.12297006}"
case "$(uname -s)" in
  Darwin) HOST_TAG=darwin-x86_64 ;; # x86_64 only; Apple Silicon runs it under Rosetta
  Linux) HOST_TAG=linux-x86_64 ;;
  *) echo "unsupported host $(uname -s)" >&2; exit 1 ;;
esac
TC="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/$HOST_TAG/bin"
[ -x "$TC/clang" ] || { echo "NDK toolchain not found at $TC" >&2; exit 1; }
JOBS="${JOBS:-4}"

DL="$WORK/dl"
mkdir -p "$DL"
. "$ROOT/scripts/lib-android-openssl.sh"

fetch_openssl
OPENSSH_TAR="$DL/openssh-${OPENSSH_VERSION}.tar.gz"
fetch "$OPENSSH_URL" "$OPENSSH_TAR"
fetch "$OPENSSH_URL.asc" "$OPENSSH_TAR.asc"
check "$OPENSSH_TAR" "$OPENSSH_SHA256"
verify "$OPENSSH_TAR" "$OPENSSH_SIGNER_FPR" "$OPENSSH_KEY_URL" openssh

src="$WORK/src-$ABI"
ssl="$WORK/openssl-$ABI"
out="$WORK/out/$ABI"
rm -rf "$src" "$ssl" "$WORK/src-openssl" "$out"
mkdir -p "$src" "$WORK/src-openssl" "$out"

# Installed under DESTDIR with a neutral prefix, so no path of the build host is compiled in.
build_openssl "$WORK/src-openssl" /usr "$ssl" --openssldir=/system/etc/ssl

tar -xzf "$OPENSSH_TAR" -C "$src" --strip-components=1
patch -d "$src" -p1 -s < "$ROOT/scripts/openssh-android.patch"

# No PKCS#11 or FIDO helpers: they are separate programs that BRcode does not ship.
# Bionic's bzero is a header macro, so configure's link test misses it and the replacement
# function would not compile (ac_cv_func_bzero).
(cd "$src" && ./configure --host=aarch64-linux-android --prefix=/usr --sysconfdir=/etc/ssh \
  --with-ssl-dir="$ssl/usr" --without-openssl-header-check \
  --disable-pkcs11 --disable-security-key --disable-strip \
  CC="$TC/aarch64-linux-android${API}-clang" AR="$TC/llvm-ar" RANLIB="$TC/llvm-ranlib" \
  ac_cv_func_bzero=yes \
  CFLAGS="-O2 -fPIE -ffunction-sections -fdata-sections -ffile-prefix-map=$src=." \
  LDFLAGS="-pie -Wl,--gc-sections -Wl,-z,max-page-size=16384 -Wl,--build-id=none")

# The programs ssh and askpass are looked up in PATH, where the app's bin is first.
targets=()
for p in $PROGRAMS; do targets+=("${p%%:*}"); done
make -C "$src" -j"$JOBS" SSH_PROGRAM=ssh ASKPASS_PROGRAM=ssh-askpass "${targets[@]}"

for p in $PROGRAMS; do
  lib="lib${p#*:}_exec.so"
  "$TC/llvm-strip" --strip-all -o "$out/$lib" "$src/${p%%:*}"
  (cd "$out" && echo "$(sha256 "$lib")  $lib" > "$lib.sha256")
  echo "$ABI: $(cat "$out/$lib.sha256") $(wc -c < "$out/$lib") bytes"
done
