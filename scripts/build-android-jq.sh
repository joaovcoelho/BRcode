#!/bin/bash
# Builds jq (MIT) from the unmodified upstream source tarball, statically linked against musl
# (MIT, stock source) and its bundled oniguruma (BSD-2-Clause); no glibc. Output:
# build/android-jq/out/{arm64-v8a,x86_64}/libjq.so (the name Android execs it by from nativeLibraryDir);
# scripts/fetch-android-git.js uses it, or the pinned release asset android-jq-<version>.
# jq publishes no detached signature for the tarball (only a sigstore attestation), so the pinned
# sha256 below is the check; it equals the GitHub asset digest and the release sha256sum.txt.
#
# Runs on macOS or Linux with the Android NDK (clang + lld only). Set ANDROID_NDK_HOME or pass it
# as $1; otherwise the newest NDK under ANDROID_HOME/ndk is used.
set -euo pipefail

JQ=1.8.2
JQ_SHA256=71b8d6e8f5fe81f6c6d0d110e3892251f6ce76ed095abd315e26e6e1193af3af
# Fixed value, not the release date: only needs to be constant so no build time is embedded.
export SOURCE_DATE_EPOCH=1700000000
MUSL=1.2.6
MUSL_SHA256=d585fd3b613c66151fc3249e8ed44f77020cb5e6c1e635a616d3f9f82460512a

repo="$(cd "$(dirname "$0")/.." && pwd)"
ndk="${1:-${ANDROID_NDK_HOME:-}}"
if [ -z "$ndk" ]; then
  sdk="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
  ndk="$(ls -d "$sdk"/ndk/* 2>/dev/null | sort -V | tail -1 || true)"
fi
[ -n "$ndk" ] && [ -d "$ndk" ] || { echo "NDK not found; set ANDROID_NDK_HOME"; exit 1; }
tc="$ndk/toolchains/llvm/prebuilt/$(uname -s | tr '[:upper:]' '[:lower:]')-x86_64"
cache="${BUILD_ROOT:-$repo/build/android-jq}"
mkdir -p "$cache"

fetch() { # fetch <url> <sha256>: downloads once, checks the pinned digest, prints the path
  local file="$cache/${1##*/}" got
  [ -f "$file" ] || curl -fsSL --retry 5 --retry-all-errors -o "$file" "$1"
  got="$(shasum -a 256 "$file" | cut -d' ' -f1)"
  [ "$got" = "$2" ] || { rm -f "$file"; echo "${1##*/} sha256 $got != pinned $2" >&2; exit 1; }
  echo "$file"
}

musl_tar="$(fetch "https://musl.libc.org/releases/musl-$MUSL.tar.gz" "$MUSL_SHA256")"
jq_tar="$(fetch "https://github.com/jqlang/jq/releases/download/jq-$JQ/jq-$JQ.tar.gz" "$JQ_SHA256")"

jobs="$(getconf _NPROCESSORS_ONLN)"

build() { # build <abi> <musl/clang arch> <ndk builtins arch>
  local abi="$1" arch="$2" src="$cache/build-$1" builtins lib cc
  rm -rf "$src"
  mkdir -p "$src/musl" "$src/jq" "$src/sysroot"
  tar -xzf "$musl_tar" -C "$src/musl" --strip-components=1
  tar -xzf "$jq_tar" -C "$src/jq" --strip-components=1

  builtins="$(ls "$tc"/lib/clang/*/lib/linux/libclang_rt.builtins-$3-android.a | tail -1)"
  maps="-ffile-prefix-map=$src=. -fdebug-prefix-map=$src=. -ffile-prefix-map=$tc=ndk"
  cc="$tc/bin/clang --target=$arch-linux-musl -fuse-ld=lld $maps"

  (
    cd "$src/musl"
    CC="$cc" AR="$tc/bin/llvm-ar" RANLIB="$tc/bin/llvm-ranlib" LIBCC="$builtins" CFLAGS="$maps" LDFLAGS="-Wl,--build-id=none" \
      ./configure --target=$arch-linux-musl --disable-shared --enable-static --prefix=/usr > configure.log
    make -s -j"$jobs" > make.log 2>&1 || { tail -20 make.log; exit 1; }
    make -s install DESTDIR="$src/sysroot" > /dev/null
  )

  lib="$src/sysroot/usr/lib" # no gcc crtbegin/crtend: musl runs init_array itself
  # jq embeds its configure arguments, so CC and the tools are bare names found on PATH.
  mkdir -p "$src/bin"
  cat > "$src/bin/musl-cc" <<WRAP
#!/bin/sh
case " \$* " in
  *" -c "*|*" -E "*|*" -S "*) exec $cc --sysroot=$src/sysroot -static "\$@" ;;
  *) exec $cc --sysroot=$src/sysroot -static -nostartfiles -nodefaultlibs $lib/crt1.o $lib/crti.o "\$@" -lc $builtins $lib/crtn.o ;;
esac
WRAP
  chmod +x "$src/bin/musl-cc"
  (
    cd "$src/jq"
    export PATH="$src/bin:$tc/bin:$PATH"
    ./configure --host=$arch-linux-musl --disable-shared --enable-static --enable-all-static \
      --disable-docs --disable-maintainer-mode --with-oniguruma=builtin \
      CC=musl-cc AR=llvm-ar RANLIB=llvm-ranlib STRIP=llvm-strip CFLAGS="-O2" \
      LDFLAGS="-Wl,-z,max-page-size=16384 -Wl,--build-id=none" > configure.log
    make -s -j"$jobs" LDFLAGS="-all-static -Wl,-z,max-page-size=16384 -Wl,--build-id=none" > make.log 2>&1 || { tail -20 make.log; exit 1; }
  )

  mkdir -p "$cache/out/$abi"
  "$tc/bin/llvm-strip" -o "$cache/out/$abi/libjq.so" "$src/jq/jq"
  echo "$abi: jq $JQ $(wc -c < "$cache/out/$abi/libjq.so") bytes, sha256 $(shasum -a 256 "$cache/out/$abi/libjq.so" | cut -d' ' -f1)"
}

build arm64-v8a aarch64 aarch64
build x86_64 x86_64 x86_64
