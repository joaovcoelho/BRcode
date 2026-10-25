#!/bin/bash
# Builds the musl dynamic loader (musl's libc.so is also its ld.so) for the full flavor into
# android/app/src/full/jniLibs/arm64-v8a/libld-musl.so. Gradle places it in nativeLibraryDir, where
# Android permits exec; filesDir/bin/ld-musl-aarch64.so.1 links to it and is the PT_INTERP of the
# bundled musl Python (scripts/fetch-android-python-musl.js).
#
# One change to upstream musl: Android has no /etc/resolv.conf, so DNS reads the app-owned copy that
# FlavorSupport.kt writes. musl finds its library path file next to the loader (filesDir/etc), so that
# needs no change.
#
# Also builds zlib against it into build/android-musl/out/<abi>/libz.so.1: musllinux wheels may link
# the system libz.so.1 (Pillow does), and fetch-android-python-musl.js ships it with the runtime.
#
# Needs the Android NDK (clang + lld only; musl brings its own headers). Set ANDROID_NDK_HOME or pass
# it as $1; otherwise the newest NDK under ANDROID_HOME/ndk is used.
set -euo pipefail

MUSL=1.2.6
MUSL_SHA256=d585fd3b613c66151fc3249e8ed44f77020cb5e6c1e635a616d3f9f82460512a
ZLIB=1.3.2
ZLIB_SHA256=bb329a0a2cd0274d05519d61c667c062e06990d72e125ee2dfa8de64f0119d16
# ponytail: the package path is fixed; a secondary Android user (/data/user/10) gets no DNS until
# the path is read from the environment.
RESOLV=/data/data/com.brcode.app/files/etc/resolv.conf

repo="$(cd "$(dirname "$0")/.." && pwd)"
ndk="${1:-${ANDROID_NDK_HOME:-}}"
if [ -z "$ndk" ]; then
  sdk="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
  ndk="$(ls -d "$sdk"/ndk/* 2>/dev/null | sort -V | tail -1 || true)"
fi
[ -n "$ndk" ] && [ -d "$ndk" ] || { echo "NDK not found; set ANDROID_NDK_HOME"; exit 1; }
host="$(uname -s | tr '[:upper:]' '[:lower:]')-x86_64"
tc="$ndk/toolchains/llvm/prebuilt/$host"
cache="$repo/build/android-musl"
mkdir -p "$cache"

# fetch <url> <sha256>: downloads into the cache once, then checks the pinned digest.
fetch() {
  local file="$cache/${1##*/}"
  if [ ! -f "$file" ] || [ "$(shasum -a 256 "$file" | cut -d' ' -f1)" != "$2" ]; then
    curl -fsSL -o "$file" "$1"
  fi
  local got
  got="$(shasum -a 256 "$file" | cut -d' ' -f1)"
  [ "$got" = "$2" ] || { rm -f "$file"; echo "${1##*/} sha256 $got != pinned $2" >&2; exit 1; }
  echo "$file"
}

musl_tar="$(fetch "https://musl.libc.org/releases/musl-$MUSL.tar.gz" "$MUSL_SHA256")"
zlib_tar="$(fetch "https://github.com/madler/zlib/releases/download/v$ZLIB/zlib-$ZLIB.tar.gz" "$ZLIB_SHA256")"

build() {
  local arch="$1" abi="$2"
  local src="$cache/build-$arch" cc="$tc/bin/clang --target=$arch-linux-musl -fuse-ld=lld"
  rm -rf "$src"
  mkdir -p "$src/musl" "$src/zlib" "$src/sysroot"
  tar -xzf "$musl_tar" -C "$src/musl" --strip-components=1
  sed -i.orig "s#\"/etc/resolv.conf\"#\"$RESOLV\"#" "$src/musl/src/network/resolvconf.c"
  grep -q "$RESOLV" "$src/musl/src/network/resolvconf.c" || { echo "resolv.conf patch did not apply"; exit 1; }
  # Android's app seccomp filter kills a process (SIGSYS) on syscalls bionic never makes, e.g. the
  # NUMA calls OpenBLAS probes at load (numpy, scipy). Every process starts with a SIGSYS handler
  # that makes such a call fail with ENOSYS instead, which callers already handle.
  cat > "$src/musl/src/signal/brcode_seccomp.c" <<'EOF'
#define _GNU_SOURCE
#include <errno.h>
#include <signal.h>
#include <ucontext.h>
#include <features.h>

static void on_sigsys(int sig, siginfo_t *si, void *ctx)
{
	if (si->si_code != 1 /* SYS_SECCOMP */) {
		signal(SIGSYS, SIG_DFL);
		raise(SIGSYS);
		return;
	}
	/* The kernel skipped the syscall; its return value is x0. */
	((ucontext_t *)ctx)->uc_mcontext.regs[0] = -ENOSYS;
}

hidden void __brcode_seccomp_init(void)
{
	struct sigaction sa = { .sa_sigaction = on_sigsys, .sa_flags = SA_SIGINFO | SA_RESTART };
	sigaction(SIGSYS, &sa, 0);
}
EOF
  sed -i.orig -e 's#^static void dummy1(void \*p) {}#hidden void __brcode_seccomp_init(void);\n&#' \
    -e 's#^\t__init_ssp((void \*)aux\[AT_RANDOM\]);#&\n\t__brcode_seccomp_init();#' "$src/musl/src/env/__libc_start_main.c"
  [ "$(grep -c __brcode_seccomp_init "$src/musl/src/env/__libc_start_main.c")" = 2 ] || { echo "seccomp patch did not apply"; exit 1; }
  local builtins
  builtins="$(ls "$tc"/lib/clang/*/lib/linux/libclang_rt.builtins-$arch-android.a | tail -1)"
  (
    cd "$src/musl"
    CC="$cc" AR="$tc/bin/llvm-ar" RANLIB="$tc/bin/llvm-ranlib" LIBCC="$builtins" \
      ./configure --target="$arch-linux-musl" --disable-static --prefix=/ > configure.log
    make -s -j"$(getconf _NPROCESSORS_ONLN)" lib/libc.so > make.log 2>&1 || { tail -20 make.log; exit 1; }
    make -s install-headers DESTDIR="$src/sysroot" > /dev/null
  )
  local out="$repo/android/app/src/full/jniLibs/$abi"
  mkdir -p "$out"
  "$tc/bin/llvm-strip" -o "$out/libld-musl.so" "$src/musl/lib/libc.so"
  echo "$abi: libld-musl.so $(wc -c < "$out/libld-musl.so") bytes"

  # zlib's own Makefile needs a configured host toolchain; its library is just these C files.
  tar -xzf "$zlib_tar" -C "$src/zlib" --strip-components=1
  local zout="$cache/out/$abi"
  mkdir -p "$zout"
  # shellcheck disable=SC2086
  # The defines are what zlib's configure picks on Linux.
  $cc -O2 -fPIC -shared -nostdlib -nostdinc -isystem "$src/sysroot/include" \
    -DZ_HAVE_UNISTD_H -DHAVE_HIDDEN -D_LARGEFILE64_SOURCE=1 \
    -Wl,-soname,libz.so.1 -Wl,-z,max-page-size=16384 -o "$zout/libz.so.1" \
    "$src"/zlib/{adler32,crc32,deflate,infback,inffast,inflate,inftrees,trees,zutil,compress,uncompr,gzclose,gzlib,gzread,gzwrite}.c \
    -L"$src/musl/lib" -lc "$builtins"
  "$tc/bin/llvm-strip" "$zout/libz.so.1"
  echo "$abi: libz.so.1 $(wc -c < "$zout/libz.so.1") bytes"
}

# ponytail: arm64 only (every phone). The NDK's x86_64 compiler runtime lacks the x87 long double
# helpers musl links (__mulxc3); x86_64 emulators keep the bionic Python as `python`.
build aarch64 arm64-v8a
echo "musl $MUSL loader and zlib $ZLIB built for arm64-v8a"
