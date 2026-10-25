#!/usr/bin/env bash
# Copyright (c) 2025 João Vitor Coelho
# Licensed under the Business Source License 1.1 (BSL 1.1).
# See LICENSE file for details.
#
# Runs scripts/build-android-curl.sh in a linux/amd64 Ubuntu container (OrbStack or
# Docker; Rosetta on Apple Silicon), because the NDK's host toolchain here is Linux
# x86_64. Reuses the NDK zip cached in build/android-node/dl/ (downloads it there if
# missing). Output lands in build/android-curl/prefix-arm64-v8a/ as with a native run.
#
# Usage: scripts/build-android-curl-linux.sh   Env: JOBS (default 4)
set -euo pipefail

NDK_ZIP=android-ndk-r27b-linux.zip # = 27.1.12297006
NDK_SHA1=6fc476b2e57d7c01ac0c95817746b927035b9749 # dl.google.com/android/repository/repository2-3.xml
IMAGE=ubuntu:24.04

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$ROOT/build/android-node/dl"

docker run --rm --platform linux/amd64 -e JOBS="${JOBS:-4}" -v "$ROOT:/work" -w /work "$IMAGE" bash -euo pipefail -c '
  apt-get update -qq && apt-get install -y -qq build-essential curl unzip patch gnupg perl > /dev/null
  zip=/work/build/android-node/dl/'"$NDK_ZIP"'
  [ -f "$zip" ] || curl -fL --retry 3 -o "$zip" https://dl.google.com/android/repository/'"$NDK_ZIP"'
  echo "'"$NDK_SHA1"'  $zip" | sha1sum -c -
  unzip -q "$zip" -d /opt
  ANDROID_NDK_HOME=/opt/android-ndk-r27b scripts/build-android-curl.sh
'
