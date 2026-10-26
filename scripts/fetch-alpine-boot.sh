#!/bin/bash
# Copyright (c) 2026 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# full flavor: the Alpine bootstrap for the terminal's `apk` (FlavorSupport.prepareAlpine), as
# android/app/src/full/assets/alpine-boot/alpine-boot-arm64-v8a.zip. The zip holds what runs apk once
# (sbin/apk, its libraries, Alpine's signing keys) plus the original packages, which the first `apk`
# call installs over it. The packages come from the BRcode release ALPINE_TAG (Alpine keeps only the
# newest revision online), each pinned by sha256; downloading it needs gh and GH_TOKEN.
set -euo pipefail

ALPINE_TAG=alpine-boot-3.23-1
STAMP=$ALPINE_TAG
PACKAGES=(
  "alpine-keys-2.6-r0.apk a4b23531e2f48375d515ba77d983ac39a83aca4222744a40475c7bd2f50e6d66"
  "apk-tools-3.0.8-r0.apk 19c7a0de80fe9c7ab9e21f93e157fe5df18d6bdb2bae055612fcd3cd9e68de06"
  "libapk-3.0.8-r0.apk 36f4160a3d9e885652435f78b80b80ba2b74abbfab116958808772128b8785d5"
  "libcrypto3-3.5.9-r0.apk 3b0bd7aaac36d49216f47d025f303dafb6da8d05bd258f71900d3b6156d36012"
  "libssl3-3.5.9-r0.apk cdb3762116994f767cd1da423fa8004bd36b2e3802e3a1343786a40f00a5030e"
  "zlib-1.3.2-r1.apk 82d52fa82a46c73aae8b9f95d7f31a196137f3ce4a000980cdbbfc05c245e7bf"
  "musl-1.2.5-r24.apk d7043c549029c98d438e9bc94213b006e5c88540eb58d1f5b0f0d1d56dbf9c98"
  "ca-certificates-bundle-20261020-r0.apk bdf6033710a251d8239f63236eacf40c84afdf8f7b25bb58d69a2c75202350e7"
)

repo="$(cd "$(dirname "$0")/.." && pwd)"
cache="$repo/build/alpine-boot"
out="$repo/android/app/src/full/assets/alpine-boot"
[ "$(cat "$out/stamp" 2>/dev/null)" = "$STAMP" ] && [ -f "$out/alpine-boot-arm64-v8a.zip" ] && exit 0
mkdir -p "$cache"

stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/var/cache/brcode-boot" "$stage/x"
for entry in "${PACKAGES[@]}"; do
  read -r name sha <<< "$entry"
  file="$cache/$name"
  if [ ! -f "$file" ] || [ "$(shasum -a 256 "$file" | cut -d' ' -f1)" != "$sha" ]; then
    gh release download "$ALPINE_TAG" -R joaovcoelho/BRcode -p "$name" -D "$cache" --clobber
  fi
  got="$(shasum -a 256 "$file" | cut -d' ' -f1)"
  [ "$got" = "$sha" ] || { rm -f "$file"; echo "$name sha256 $got != pinned $sha" >&2; exit 1; }
  cp "$file" "$stage/var/cache/brcode-boot/"
  tar -xzf "$file" -C "$stage/x" 2>/dev/null
done

mkdir -p "$stage/sbin" "$stage/usr/lib" "$stage/etc/apk/keys"
cp "$stage/x/sbin/apk" "$stage/sbin/"
cp "$stage/x/usr/lib/libapk.so.3.0.0" "$stage/x/usr/lib/libcrypto.so.3" "$stage/x/usr/lib/libssl.so.3" "$stage/usr/lib/"
cp "$stage/x/usr/lib/libz.so.1.3.2" "$stage/usr/lib/libz.so.1"
cp "$stage/x/etc/apk/keys/"*.pub "$stage/etc/apk/keys/"
printf 'https://dl-cdn.alpinelinux.org/alpine/v3.23/main\nhttps://dl-cdn.alpinelinux.org/alpine/v3.23/community\n' > "$stage/etc/apk/repositories"
rm -rf "$stage/x"

rm -rf "$out"
mkdir -p "$out"
(cd "$stage" && zip -qrX "$out/alpine-boot-arm64-v8a.zip" .)
echo "$STAMP" > "$out/stamp"
echo "alpine bootstrap $STAMP: $(wc -c < "$out/alpine-boot-arm64-v8a.zip") bytes"
