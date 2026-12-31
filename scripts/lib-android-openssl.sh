#!/usr/bin/env bash
# Copyright (c) 2025 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# Sourced by scripts/build-android-{curl,openssh}.sh: pinned downloads, release signature
# checks and the static OpenSSL both link. The caller sets ROOT, DL, TC, API and JOBS.

OPENSSL_VERSION=3.5.9
OPENSSL_SHA256=603f5602e2eef00d77fbd429d34dcd5822bb301757a1bc9cdb24c670f1eb859a
# Primary key of the OpenSSL release-signing certificate (signatures come from its
# subkey C46ED3F2CBEFDA1FDAADA44264ED7B1DCCE71CB2). Listed in
# https://openssl-library.org/source/ and doc/fingerprints.txt in openssl/openssl.
OPENSSL_SIGNER_FPR=B146647E45A7B33947AB226B2A2C87D161692D40
OPENSSL_SUBKEY_FPR=C46ED3F2CBEFDA1FDAADA44264ED7B1DCCE71CB2
OPENSSL_URL=https://github.com/openssl/openssl/releases/download/openssl-${OPENSSL_VERSION}/openssl-${OPENSSL_VERSION}.tar.gz
OPENSSL_KEY_URL=https://openssl-library.org/source/pubkeys.asc

sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }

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

# verify <file> <fpr> <key-url> <name> [signing-fpr]: <file>.asc must be signed by the pinned key.
# gpgv with a keyring holding only <fpr>; without gpg (stock macOS), scripts/pgp-verify.js, which
# checks against the key that made the signature (<signing-fpr> when that is a subkey of <fpr>).
verify() {
  local file="$1" fpr="$2" name="$4" kbx="$DL/$4-signer.kbx"
  fetch "$3" "$DL/$name-keys.asc"
  if ! command -v gpgv >/dev/null; then
    node "$ROOT/scripts/pgp-verify.js" "$DL/$name-keys.asc" "$file.asc" "$file" "${5:-$fpr}" \
      || { echo "bad or missing signature for $file" >&2; exit 1; }
    return 0
  fi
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

fetch_openssl() { # sets OPENSSL_TAR, downloaded and checked
  OPENSSL_TAR="$DL/openssl-${OPENSSL_VERSION}.tar.gz"
  fetch "$OPENSSL_URL" "$OPENSSL_TAR"
  fetch "$OPENSSL_URL.asc" "$OPENSSL_TAR.asc"
  check "$OPENSSL_TAR" "$OPENSSL_SHA256"
  verify "$OPENSSL_TAR" "$OPENSSL_SIGNER_FPR" "$OPENSSL_KEY_URL" openssl "$OPENSSL_SUBKEY_FPR"
}

# build_openssl <srcdir> <prefix> [destdir] [configure options...]
# OpenSSL's Android target finds clang through PATH and ANDROID_NDK_ROOT.
build_openssl() {
  local src="$1" prefix="$2" destdir="${3:-}"
  shift 2
  [ $# -eq 0 ] || shift
  tar -xzf "$OPENSSL_TAR" -C "$src" --strip-components=1
  (
    export ANDROID_NDK_ROOT="$ANDROID_NDK_HOME" PATH="$TC:$PATH"
    cd "$src"
    ./Configure android-arm64 -D__ANDROID_API__="$API" no-shared no-tests no-docs \
      --prefix="$prefix" --libdir=lib "$@"
    make -j"$JOBS"
    make install_sw DESTDIR="$destdir"
  )
}
