#!/usr/bin/env bash
# Copyright (c) 2025 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# Cross-compiles GNU bash 5.3 plus the official upstream patches 001-020 for
# Android (arm64-v8a only) with the NDK. Output: build/android-bash/out/arm64-v8a/
# libbash.so (+ .sha256). bash is GPL-3.0-or-later. The source is the unmodified
# ftp.gnu.org tarball with the official patches only (no third-party patches);
# every file is checked against a pinned sha256 and Chet Ramey's GPG signature.
#
# Runs inside Linux (the NDK toolchain used here is linux-x86_64); on macOS use
# scripts/build-android-bash-linux.sh.
# Usage: scripts/build-android-bash.sh
# Env:   ANDROID_NDK_HOME (required), JOBS (default 4)
set -euo pipefail

BASH_VERSION_PIN=5.3
BASH_SHA256=0d5cd86965f869a26cf64f4b71be7b96f90a3ba8b3d74e27e8e9d9d5550f31ba
BASH_PATCHLEVEL=020
BASH_SIGNER_FPR=7C0135FB088AAF6C66C650B9BB5869F064EA74AB # Chet Ramey, from gnu-keyring.gpg
BASH_BASE_URL=https://ftp.gnu.org/gnu/bash
KEYRING_URL=https://ftp.gnu.org/gnu/gnu-keyring.gpg
# sha256 of bash53-001 ... bash53-020, in apply order.
PATCH_SHA256=(
  1f608434364af86b9b45c8b0ea3fb3b165fb830d27697e6cdfc7ac17dee3287f
  e385548a00130765ec7938a56fbdca52447ab41fabc95a25f19ade527e282001
  f245d9c7dc3f5a20d84b53d249334747940936f09dc97e1dcb89fc3ab37d60ed
  9591d245045529f32f0812f94180b9d9ce9023f5a765c039b852e5dfc99747d0
  cca1ef52dbbf433bc98e33269b64b2c814028efe2538be1e2c9a377da90bc99d
  29119addefed8eff91ae37fd51822c31780ee30d4a28376e96002706c995ff10
  c0976bbfffa1453c7cfdd62058f206a318568ff2d690f5d4fa048793fa3eb299
  097cd723cbfb8907674ac32214063a3fd85282657ec5b4e544d2c0f719653fb4
  eee30fe78a4b0cb2fe20e010e00308899cfc613e0774ebb3c8557a1552f24f8c
  cf76f1cce2ea300c18bff9f002d21f280cc931acd17c28518110b93fe6e72569
  0298df8f5ea2a31d3be43ed7d269c5b3c7c342dd5b570bea7f64d66dcbbe7531
  d71379b39bebaedaf123414414e77fb458a0a43b9ad3116594c6df7ca6754573
  042f9cda967e24bf4211944697441e93d06ff42b4b998629a98a1b249279f200
  bd4360b401d38507e358783dcad8536a99c6789f0d3a5bd0cfb8c4a34144696c
  55b79ceee2fc27f6767eed697e939a7eb2fe2a28c01556bd75f18d581014f46e
  9ea29b266b7d24cb34d0ff3f1c4631e4d527bfe2d1ef15d17cdb924bf31ef767
  443b927b45c1558ca72052410f8b8f6e5152b617ed707061a2781d4375b0d1c3
  ae715d76c50341d7d7095e9a8d2eeed1ca9546152c2ac7289206f90cf30ac697
  a25c581e4d0057dea3833918438a930e2e86ee4c6dc17fe15267b7f04cbc4e3d
  df217ed3a9122aa2286d9b67bbe348661b6a9db262b580c29150dae55d532896
)
[ "${#PATCH_SHA256[@]}" -eq "$((10#$BASH_PATCHLEVEL))" ] || { echo "patch hash count != patchlevel" >&2; exit 1; }

API=31 # the app minSdk; Bionic gained getgrent/setgrent/endgrent at 26
ABI=arm64-v8a

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$ROOT/build/android-bash"
: "${ANDROID_NDK_HOME:?set ANDROID_NDK_HOME to the NDK root}"
TC="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/linux-x86_64/bin"
[ -x "$TC/clang" ] || { echo "NDK toolchain not found at $TC" >&2; exit 1; }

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

TARBALL="$DL/bash-${BASH_VERSION_PIN}.tar.gz"
fetch "$BASH_BASE_URL/bash-${BASH_VERSION_PIN}.tar.gz" "$TARBALL"
fetch "$BASH_BASE_URL/bash-${BASH_VERSION_PIN}.tar.gz.sig" "$TARBALL.sig"
check "$TARBALL" "$BASH_SHA256"

PATCHES=()
for i in $(seq 1 "$((10#$BASH_PATCHLEVEL))"); do
  name="$(printf 'bash%s-%03d' "${BASH_VERSION_PIN//./}" "$i")"
  fetch "$BASH_BASE_URL/bash-${BASH_VERSION_PIN}-patches/$name" "$DL/$name"
  fetch "$BASH_BASE_URL/bash-${BASH_VERSION_PIN}-patches/$name.sig" "$DL/$name.sig"
  check "$DL/$name" "${PATCH_SHA256[$((i - 1))]}"
  PATCHES+=("$DL/$name")
done

# Trust only Chet Ramey's key: pull it out of the GNU keyring into its own keyring.
GNUPGHOME="$(mktemp -d)"
export GNUPGHOME
trap 'rm -rf "$GNUPGHOME"' EXIT
fetch "$KEYRING_URL" "$DL/gnu-keyring.gpg"
rm -f "$DL/signer.kbx" "$DL/signer.kbx~" "$DL/signer-only.kbx" "$DL/signer-only.kbx~" "$DL/signer.asc"
gpg --batch --no-default-keyring --keyring "$DL/signer.kbx" --import "$DL/gnu-keyring.gpg" 2>/dev/null
gpg --batch --no-default-keyring --keyring "$DL/signer.kbx" --export "$BASH_SIGNER_FPR" > "$DL/signer.asc"
[ -s "$DL/signer.asc" ] || { echo "signer key $BASH_SIGNER_FPR not in GNU keyring" >&2; exit 1; }
gpg --batch --no-default-keyring --keyring "$DL/signer-only.kbx" --import "$DL/signer.asc" 2>/dev/null

verify() { # verify <file>: needs a VALIDSIG from the pinned key (primary fpr is the last field)
  gpgv --keyring "$DL/signer-only.kbx" --status-fd 1 "$1.sig" "$1" 2>/dev/null \
    | grep -qE "^\[GNUPG:\] VALIDSIG ($BASH_SIGNER_FPR |.* $BASH_SIGNER_FPR\$)" \
    || { echo "bad or missing signature for $1" >&2; exit 1; }
}
verify "$TARBALL"
for p in "${PATCHES[@]}"; do verify "$p"; done

src="$WORK/src-$ABI"
out="$WORK/out/$ABI"
rm -rf "$src" && mkdir -p "$src" "$out"
tar -xzf "$TARBALL" -C "$src" --strip-components=1
(cd "$src" && for p in "${PATCHES[@]}"; do patch -p0 -s < "$p"; done)

# Bionic's faccessat rejects AT_EACCESS (EINVAL), which breaks test -r/-w/-x; without faccessat and
# eaccess, bash's sh_eaccess falls back to access(), which works (checked on the API 34 emulator).
# ponytail: the bash_cv_* values are cross-compile guesses for Bionic (configure
# cannot run test programs); the U20 device check confirms them. Fix any wrong one there.
(cd "$src" && ./configure --host=aarch64-linux-android --build="$(./support/config.guess)" \
  --without-bash-malloc --disable-nls \
  CC="$TC/aarch64-linux-android${API}-clang" AR="$TC/llvm-ar" RANLIB="$TC/llvm-ranlib" \
  CC_FOR_BUILD=gcc \
  CFLAGS="-O2 -fPIE -ffile-prefix-map=$src=." \
  LDFLAGS="-pie -Wl,-z,max-page-size=16384 -Wl,--build-id=none" \
  bash_cv_getcwd_malloc=yes bash_cv_job_control_missing=present \
  bash_cv_sys_named_pipes=present bash_cv_func_sigsetjmp=present \
  bash_cv_func_strcoll_broken=no bash_cv_must_reinstall_sighandlers=no \
  ac_cv_func_faccessat=no ac_cv_func_eaccess=no)

make -C "$src" -j"${JOBS:-4}"

"$TC/llvm-strip" --strip-all -o "$out/libbash.so" "$src/bash"
(cd "$out" && echo "$(sha256 libbash.so)  libbash.so" > libbash.so.sha256)
echo "$ABI: $(cat "$out/libbash.so.sha256")"
